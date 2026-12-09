// src/audio.js —— 发射音效（P-15=B）：WebAudio 全程序化合成，零外部音频文件
//
// v57 重做（用户反馈"音效不好听，离真实太远"）。原实现是「锯齿 52Hz + 正弦 57.5Hz + 白噪过低通」，
// 那是一股稳定的电子嗡嗡声：有音高、无颗粒、无起伏。真实发射噪声的特征恰好相反——
//   ① 主体是**宽带噪声**而非振荡器音高；低频能量极强（胸腔压迫感）但几乎听不出音符；
//   ② 有明显的**粗糙起伏**：多股噪声互相拍频 + 缓慢幅度调制，听起来"翻滚"而不是"稳定"；
//   ③ 高频嘶声衰减极快（空气吸收），所以远处/高处只剩闷响，近处才有撕裂感；
//   ④ 有**空间反射**：塔架与地面把噪声叠成"拍击"，声压随距离变滞后、变空。
// 因此本版：棕噪（低频翻滚）+ 棕噪过带通（主体轰鸣）+ 粉噪（嘶声）三股，配双低次泛音、
// 三档 LFO 抖动与带通游走，经软削波 + 压缩器（模拟"声压顶到极限"的胶合感），
// 再叠程序化混响与随高度增长的延迟（距离感）。
//
// 纪律：这是**观感模拟**，不代表任何真实声压级或频谱（D-04：ASSUMPTION）。
// 听力安全：总峰值经压缩器限制在 ≈0.7，且默认静音，需用户显式开启。

let ctx = null, master = null, comp = null, shaper = null, voiceBus = null;
let gLo = null, gMid = null, gHi = null, gSubA = null, gSubB = null;
let lpLo = null, bpMid = null, lpMid = null;
let depthA = null, depthB = null, depthC = null, freqDepth = null;
let wetGain = null, distDelay = null, distFb = null, ambGain = null, purgeGain = null;
let BUF = {};                     // 噪声缓冲在 init 时一次生成并复用：事件音若临场合成 2.5s 立体声噪声，
                                  // 会带来几十毫秒 JS 抖动——正好落在点火那一帧，画面最不该卡的时候

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** 噪声缓冲：brown=积分白噪（低频能量强，听感"厚"），pink=Paul Kellet 近似（1/f，自然） */
function noiseBuffer(kind, seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);          // 双声道去相关，避免"单点声源"感
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    if (kind === 'brown') {
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.017 * w) / 1.017;                        // 泄漏积分 → 棕噪
        d[i] = last * 3.5;
      }
    } else {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    }
    let peak = 0;                                                 // 归一化：不同噪声源之间增益比例可控
    for (let i = 0; i < len; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
    if (peak > 0) for (let i = 0; i < len; i++) d[i] /= peak;
  }
  return buf;
}

/** 程序化脉冲响应：指数衰减噪声 + 前几个离散反射 → 钢塔与地面之间的"拍击"混响 */
function impulseResponse(seconds = 1.6, decay = 5.0) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    const taps = [0.011, 0.037, 0.079, 0.126].map((v) => Math.floor(v * ctx.sampleRate * (ch ? 1.07 : 1)));
    for (let i = 0; i < len; i++) {
      const t = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
    }
    taps.forEach((tp, k) => { if (tp < len) d[tp] += (k % 2 ? -0.5 : 0.6) / (k + 1); });
  }
  return buf;
}

const softClipCurve = (drive = 1.8, n = 2048) => {
  const c = new Float32Array(n), k = Math.tanh(drive);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * drive) / k; }
  return c;
};

/** 噪声源（循环）+ 可选声像；返回 { src, out } */
function noiseSource(buf, rate = 1, pan = 0) {
  const s = ctx.createBufferSource();
  s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
  if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; s.connect(p); return { src: s, out: p }; }
  return { src: s, out: s };
}

export function initAudio() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;                                          // 无 WebAudio → 调用方回退静音
  try { ctx = new AC(); } catch (_) { ctx = null; return false; }
  if (!ctx) return false;

  // —— 输出链：shaper（软削波）→ compressor（限幅胶合）→ master ——
  master = ctx.createGain(); master.gain.value = 0;
  comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 6;
  comp.attack.value = 0.006; comp.release.value = 0.28;
  shaper = ctx.createWaveShaper(); shaper.curve = softClipCurve(1.8); shaper.oversample = '4x';
  shaper.connect(comp); comp.connect(master); master.connect(ctx.destination);

  // v97：读秒走**独立总线**。master 是"轰鸣总电平"，由 setRumble() 驱动——待机与倒计时阶段 ramp=0
  // 时 master.gain≈0，挂在它上面的声音会被整条抹掉（这正是"听不到倒计时"的根因：断言只数了
  // 播了几次，没量有没有接在一条开着的总线上）。人声不该跟着发动机音量走，所以单开一条直连输出。
  voiceBus = ctx.createGain(); voiceBus.gain.value = 0.9; voiceBus.connect(ctx.destination);

  // —— 空间：干路 + 混响湿路 + 随高度增长的距离延迟（带反馈）——
  const dry = ctx.createGain(); dry.gain.value = 1.0; dry.connect(shaper);
  wetGain = ctx.createGain(); wetGain.gain.value = 0.18;
  const conv = ctx.createConvolver(); conv.buffer = impulseResponse();
  distDelay = ctx.createDelay(1.2); distDelay.delayTime.value = 0.1;
  distFb = ctx.createGain(); distFb.gain.value = 0.26;
  const wetLp = ctx.createBiquadFilter(); wetLp.type = 'lowpass'; wetLp.frequency.value = 1400;
  dry.connect(conv); conv.connect(wetGain); wetGain.connect(shaper);
  dry.connect(distDelay); distDelay.connect(distFb); distFb.connect(distDelay);
  distDelay.connect(wetLp); wetLp.connect(shaper);

  const bus = ctx.createGain(); bus.gain.value = 1.0; bus.connect(dry);

  const brown = BUF.brown = noiseBuffer('brown', 4), pink = BUF.pink = noiseBuffer('pink', 3);

  // ① 低频翻滚：棕噪过低通 + 46Hz 抬升（胸腔感）
  const sLo = noiseSource(brown, 0.93, -0.18);
  lpLo = ctx.createBiquadFilter(); lpLo.type = 'lowpass'; lpLo.frequency.value = 86; lpLo.Q.value = 0.7;
  const liftLo = ctx.createBiquadFilter(); liftLo.type = 'lowshelf'; liftLo.frequency.value = 46; liftLo.gain.value = 7;
  gLo = ctx.createGain(); gLo.gain.value = 0.95;
  sLo.out.connect(lpLo); lpLo.connect(liftLo); liftLo.connect(gLo); gLo.connect(bus);

  // ② 主体轰鸣：另一股棕噪（不同速率 → 与①自然拍频）过带通，中心频率缓慢游走
  const sMid = noiseSource(brown, 1.07, 0.2);
  bpMid = ctx.createBiquadFilter(); bpMid.type = 'bandpass'; bpMid.frequency.value = 290; bpMid.Q.value = 0.45;
  lpMid = ctx.createBiquadFilter(); lpMid.type = 'lowpass'; lpMid.frequency.value = 1250; lpMid.Q.value = 0.7;
  gMid = ctx.createGain(); gMid.gain.value = 0.5;
  sMid.out.connect(bpMid); bpMid.connect(lpMid); lpMid.connect(gMid); gMid.connect(bus);

  // ③ 嘶声/撕裂：粉噪过高通，量很小（大了就是"电吹风"）
  const sHi = noiseSource(pink, 1.0, 0.0);
  const hpHi = ctx.createBiquadFilter(); hpHi.type = 'highpass'; hpHi.frequency.value = 1900; hpHi.Q.value = 0.5;
  const lpHi = ctx.createBiquadFilter(); lpHi.type = 'lowpass'; lpHi.frequency.value = 7200;
  gHi = ctx.createGain(); gHi.gain.value = 0.13;
  sHi.out.connect(hpHi); hpHi.connect(lpHi); lpHi.connect(gHi); gHi.connect(bus);

  // ④ 极低次泛音：两只失谐正弦，只提供"压胸口"的拍动，不做可辨音高
  const oA = ctx.createOscillator(); oA.type = 'sine'; oA.frequency.value = 27;
  const oB = ctx.createOscillator(); oB.type = 'sine'; oB.frequency.value = 41.3;
  gSubA = ctx.createGain(); gSubA.gain.value = 0.1;
  gSubB = ctx.createGain(); gSubB.gain.value = 0.045;
  oA.connect(gSubA); oB.connect(gSubB); gSubA.connect(bus); gSubB.connect(bus);

  // —— 幅度抖动（粗糙感来源）：慢 ±10%、中 ±5%、快 ±3%，深度受推力档位缩放 ——
  const lfo = (freq, type) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; return o; };
  const dA = lfo(0.7, 'sine'), dB = lfo(2.3, 'triangle'), dC = lfo(6.7, 'sine');
  depthA = ctx.createGain(); depthB = ctx.createGain(); depthC = ctx.createGain();
  depthA.gain.value = 0; depthB.gain.value = 0; depthC.gain.value = 0;
  dA.connect(depthA); dB.connect(depthB); dC.connect(depthC);
  depthA.connect(master.gain); depthB.connect(master.gain); depthC.connect(master.gain);
  // 带通游走：让轰鸣"活着"，不是一条恒定嗓门
  const fA = lfo(0.13, 'sine'), fB = lfo(0.37, 'triangle');
  freqDepth = ctx.createGain(); freqDepth.gain.value = 0;
  fA.connect(freqDepth); fB.connect(freqDepth); freqDepth.connect(bpMid.frequency);

  // —— 待机风声 / 倒计时吹除（开音效但未点火时的一点环境声，避免"死寂"）——
  const sAmb = noiseSource(pink, 0.62, -0.35);
  const ambLp = ctx.createBiquadFilter(); ambLp.type = 'lowpass'; ambLp.frequency.value = 520;
  ambGain = ctx.createGain(); ambGain.gain.value = 0;
  sAmb.out.connect(ambLp); ambLp.connect(ambGain); ambGain.connect(dry);

  purgeGain = ctx.createGain(); purgeGain.gain.value = 0;
  const sPurge = noiseSource(pink, 1.35, 0.25);
  const purgeBp = ctx.createBiquadFilter(); purgeBp.type = 'bandpass'; purgeBp.frequency.value = 3200; purgeBp.Q.value = 0.8;
  sPurge.out.connect(purgeBp); purgeBp.connect(purgeGain); purgeGain.connect(dry);

  [sLo, sMid, sHi, sAmb, sPurge].forEach((n) => n.src.start());
  [oA, oB, dA, dB, dC, fA, fB].forEach((o) => o.start());
  return true;
}

/** 待机环境声（风/远场）：开了音效但还没点火时给一点底噪 */
export function setAmbience(on) {
  if (!ctx || !ambGain) return;
  ambGain.gain.setTargetAtTime(on ? 0.05 : 0, ctx.currentTime, 0.9);
}

/**
 * level：推力档位 0–1；altNorm：归一化高度 0–1；purge：吹除嘶声 0–1（倒计时末段，可选）
 * 随高度：高频被空气吸收→几乎消失；中频减弱；低频基本留住 → "越远越闷"。
 */
export function setRumble(level, altNorm, purge = 0) {
  if (!ctx || !master) return;
  const t = ctx.currentTime, a = clamp01(altNorm), l = clamp01(level), p = clamp01(purge);
  master.gain.setTargetAtTime(l * (1 - 0.34 * a) * 0.78, t, 0.2);
  gLo.gain.setTargetAtTime(0.95 * (1 - 0.12 * a), t, 0.5);
  gMid.gain.setTargetAtTime(0.5 * (1 - 0.62 * a), t, 0.45);
  gHi.gain.setTargetAtTime(0.13 * Math.exp(-3.4 * a) + 0.02 * p, t, 0.4);
  lpLo.frequency.setTargetAtTime(86 - 30 * a, t, 0.8);
  bpMid.frequency.setTargetAtTime(290 - 150 * a, t, 0.8);
  depthA.gain.setTargetAtTime(0.1 * l, t, 0.4);
  depthB.gain.setTargetAtTime(0.05 * l, t, 0.4);
  depthC.gain.setTargetAtTime(0.03 * l, t, 0.4);
  freqDepth.gain.setTargetAtTime(70 + 60 * l, t, 0.5);
  // 距离感：越远湿声占比越高、延迟越长（直达声变弱，反射相对留住）
  wetGain.gain.setTargetAtTime(0.18 + 0.24 * a, t, 0.6);
  distDelay.delayTime.setTargetAtTime(0.1 + 0.5 * a, t, 0.6);
  if (purgeGain) purgeGain.gain.setTargetAtTime(0.05 * p, t, 0.3);
}

/** 点火瞬态：低频"砰" + 带通上扫的撕裂 + 一次地面反射回声 */
export function launchSurge() {
  if (!ctx || !master) return;
  const t = ctx.currentTime, brown = BUF.brown || noiseBuffer('brown', 2.5);
  for (const [dt, g, lp] of [[0, 1.0, 900], [0.19, 0.42, 380]]) {     // 第二发＝塔架/地面反射
    const s = ctx.createBufferSource(); s.buffer = brown; s.loop = true; s.playbackRate.value = 1.0 + dt;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.5;
    bp.frequency.setValueAtTime(70, t + dt);
    bp.frequency.exponentialRampToValueAtTime(520, t + dt + 1.3);
    const lpf = ctx.createBiquadFilter(); lpf.type = 'lowpass'; lpf.frequency.value = lp;
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t + dt);
    g1.gain.exponentialRampToValueAtTime(0.85 * g, t + dt + 0.06);
    g1.gain.exponentialRampToValueAtTime(0.2 * g, t + dt + 1.6);
    s.connect(bp); bp.connect(lpf); lpf.connect(g1); g1.connect(master);
    s.start(t + dt); s.stop(t + dt + 2.4);
  }
  const o = ctx.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(34, t); o.frequency.exponentialRampToValueAtTime(21, t + 1.4);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(0.5, t + 0.05);
  og.gain.exponentialRampToValueAtTime(0.02, t + 1.8);
  o.connect(og); og.connect(master); o.start(t); o.stop(t + 2.0);
}

/** 分离/关机类事件音：不同频段与包络，不看画面也能分辨是哪一次动作 */
export function eventSound(kind) {
  if (!ctx || !master) return;
  const t = ctx.currentTime, pink = BUF.pink || noiseBuffer('pink', 1);
  const preset = {
    booster: { f: 240, q: 0.7, g: 0.5, dur: 1.1, sub: 40 },   // 钝响（大质量侧甩）
    fairing: { f: 1500, q: 1.4, g: 0.3, dur: 0.5, sub: 0 },    // 脆响（薄壳弹开）
    stage:   { f: 700, q: 0.9, g: 0.55, dur: 1.3, sub: 32 },   // 脆响 + 低叹（二级点火）
  }[kind] || { f: 600, q: 1.0, g: 0.35, dur: 0.8, sub: 0 };
  const s = ctx.createBufferSource(); s.buffer = pink; s.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = preset.q;
  bp.frequency.setValueAtTime(preset.f, t);
  bp.frequency.exponentialRampToValueAtTime(Math.max(60, preset.f * 0.35), t + preset.dur);
  const g1 = ctx.createGain();
  g1.gain.setValueAtTime(0.0001, t);
  g1.gain.exponentialRampToValueAtTime(preset.g, t + 0.02);
  g1.gain.exponentialRampToValueAtTime(0.02, t + preset.dur);
  s.connect(bp); bp.connect(g1); g1.connect(master); s.start(t); s.stop(t + preset.dur + 0.1);
  if (preset.sub) {
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(preset.sub, t);
    o.frequency.exponentialRampToValueAtTime(preset.sub * 0.6, t + preset.dur);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(preset.g * 0.7, t + 0.03);
    og.gain.exponentialRampToValueAtTime(0.01, t + preset.dur);
    o.connect(og); og.connect(master); o.start(t); o.stop(t + preset.dur + 0.1);
  }
}

export function resumeAudio() { if (ctx && ctx.state === 'suspended') ctx.resume(); }
export function suspendAudio() { if (ctx && ctx.state === 'running') ctx.suspend(); }
export function audioReady() { return !!ctx; }

// —— v94/v95：倒计时读秒（T-10 → T-1），三级按可用性自动降级 ——
//  ① oMLX Qwen3-TTS（经本地 /tts 反代，见 tools/shot_server.py）：真中文人声，音色 serena。
//     密钥**不进浏览器**——前端只请求同源 /tts，由反代补 Authorization；读秒是硬实时（每秒要准点响），
//     所以提前把十条数字预取解码成 AudioBuffer，播放零延迟。
//  ② 系统 TTS（speechSynthesis）有中文音色 → 直接念"十、九、八…"。
//  ③ 都没有 → WebAudio 提示音：T-10~T-4 平调短哔，最后三秒升调加密（保住倒计时的听觉节奏）。
// 浏览器多半要求先有用户手势才允许出声，所以整条链只在「🔊 音效」开启后生效；节奏计数不受静音影响。
const CN_NUM = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const netBuf = {};                       // n → 已解码的 AudioBuffer（oMLX 人声）
let netState = 'init';                   // init / loading / ok / partial
let zhVoice = null, voiceProbed = false;

function probeZhVoice() {
  if (voiceProbed || typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const vs = window.speechSynthesis.getVoices() || [];
  zhVoice = vs.find((v) => /^zh([-_]|$)/i.test(v.lang || '')) || null;
  if (vs.length) voiceProbed = true;              // 拿到过清单才算探完：Chrome 首次调用常返回空数组
  return zhVoice;
}
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  // 语音列表是异步填充的，监听一次变更，免得"第一次倒计时没声音、第二次才有"。
  try { window.speechSynthesis.onvoiceschanged = probeZhVoice; } catch (e) { /* 老引擎不支持，忽略 */ }
}

/** 预取倒计时的十条人声（幂等）。音效开启后调一次；返回就绪条数，供自检取证。 */
export function primeVoice(list) {
  const want = list || [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
  if (netState === 'loading') return Promise.resolve(Object.keys(netBuf).length);
  // 没有 AudioContext（还没开音效）时先试着建一个：无人手势下 Chrome 只会给个 suspended 的 ctx，
  // 不会真的出声，但 decodeAudioData 照样能跑完——这样缓存能在点火之前就热好。
  if (!ctx && !initAudio()) { netState = 'partial'; return Promise.resolve(0); }
  netState = 'loading';
  return Promise.all(want.map((n) => ttsFetch(n)
    .then((buf) => ctx.decodeAudioData(buf))
    .then((b) => { netBuf[n] = b; })
    .catch(() => {})))                                  // 单条失败不拖累其余，缺的那秒自动落到 ②/③
    .then(() => { netState = Object.keys(netBuf).length >= want.length ? 'ok' : 'partial';
      return Object.keys(netBuf).length; });
}

/** TTS 端点候选：同源优先；页面若从没有反代的端口（如 GUI :3080）打开，回退到开发服务的 8920。 */
const TTS_URLS = ['/tts', 'http://127.0.0.1:8920/tts'];
let ttsBase = 0;                                     // 命中过的候选下标，之后固定走它
async function ttsFetch(n) {
  let lastErr = null;
  for (let i = 0; i < TTS_URLS.length; i++) {
    const idx = (ttsBase + i) % TTS_URLS.length;
    try {
      const r = await fetch(TTS_URLS[idx] + '?n=' + n);
      if (r.ok) { ttsBase = idx; return r.arrayBuffer(); }
      lastErr = new Error('http' + r.status);
    } catch (e) { lastErr = e; }                     // 连不上/被 CORS 拦：换下一个候选
  }
  throw lastErr || new Error('no tts endpoint');
}

/** 输出总线体检：ctx 状态 + 读秒总线电平 + 轰鸣总线电平（后者倒计时期间≈0，是静音事故的对照）。 */
export function voiceGains() {
  return { ctx: ctx ? ctx.state : 'none', voice: voiceBus ? +voiceBus.gain.value.toFixed(3) : 0,
    master: master ? +master.gain.value.toFixed(3) : -1 };
}

/** 开音效时试听一句"十"：让链路通不通当场可判断，顺带把 AudioContext 从手势里唤醒。 */
export function previewVoice() {
  if (!ctx) return 'none';
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return countdownVoice(10);
}

/** 当前播报引擎：omlx（网络人声）/ tts-zh（系统中文音色）/ beep（提示音）/ none */
export function voiceMode() {
  if (Object.keys(netBuf).length) return 'omlx';
  if (probeZhVoice()) return 'tts-zh';
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) return 'beep';
  return audioReady() ? 'beep' : 'none';
}

/** n = 10..1，每秒一次；最后三秒语速加快、音高上挑 */
export function countdownVoice(n) {
  const last3 = n <= 3;
  if (ctx && netBuf[n]) {                             // ① 已缓存的 oMLX 人声：零延迟
    const s = ctx.createBufferSource(); s.buffer = netBuf[n];
    const g = ctx.createGain(); g.gain.value = 1.0;
    s.connect(g); g.connect(voiceBus || master); s.start();   // 不经轰鸣总线，倒计时不受推力电平摆布
    return voiceBus ? 'omlx@voice' : 'omlx@master';   // @voice=独立总线（能出声）；@master=会被轰鸣电平静音
  }
  if (probeZhVoice()) {                               // ② 系统中文 TTS
    try {
      window.speechSynthesis.cancel();                // 低帧率或后台标签回前台会一次涌进好几秒，先清队列
      const u = new SpeechSynthesisUtterance(CN_NUM[n] || String(n));
      u.voice = zhVoice; u.lang = zhVoice.lang || 'zh-CN';
      u.rate = last3 ? 1.15 : 0.95; u.pitch = last3 ? 1.25 : 1.0; u.volume = 0.9;
      window.speechSynthesis.speak(u);
      return 'tts-zh@system';   // 系统 TTS 走系统输出，不占 WebAudio 总线
    } catch (e) { /* 说话引擎抽风，落到提示音 */ }
  }
  if (!audioReady()) return 'none';                  // ③ 提示音兜底
  const t = ctx.currentTime;
  const o = ctx.createOscillator(); o.type = 'square';
  o.frequency.setValueAtTime(last3 ? 1180 : 760, t);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(last3 ? 0.22 : 0.14, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0002, t + (last3 ? 0.16 : 0.1));
  o.connect(g); g.connect(voiceBus || master); o.start(t); o.stop(t + 0.24);
  return voiceBus ? 'beep@voice' : 'beep@master';
}
