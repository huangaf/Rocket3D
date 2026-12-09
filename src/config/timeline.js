// src/config/timeline.js —— 发射流程事件表（P-03=B；驱动方式见docs/cz10b-技术方案.md §6.1b）
// ⚠️ 数据纪律（D-05 / D-04）：下列秒数**全部是 ASSUMPTION**，仅用于动画节奏。
//    它们只驱动动画与镜头，**禁止进入任何界面文案**；卡口 R6 会拦截
//    `T+12s`、`飞行 42 秒后分离`、`约 30 秒` 这类"把动作写成真实时刻"的写法。

export const TIMELINE_PROVENANCE = 'ASSUMPTION';   // 供自检与审计读取

// v92：整段流程扩到 120s、倒计时从 T-10 起。秒数仍是 ASSUMPTION（P-05 未核定，禁止进文案），
// 分配原则：① 倒计时给足 10s，观众看清"要开始了"；② 相邻节点之间至少留 7~16s，让镜头、字幕、
// 尾焰/烟团各自走完；③ 只有"因果对"刻意贴紧——二级点火→级间分离 0.5s（热分离）、
// 二级关机→飞船分离 0.8s（先停车再放船），这两对是流程语义本身，不能拉开。
export const EVENTS = [
  { id: 'countdown',   t: 0.0,   label: '倒计时' },
  { id: 'ignite',      t: 10.0,  label: '点火',     fx: ['flame', 'glow', 'smoke'] },
  { id: 'armSwing',    t: 12.4,  label: '摆杆前抛' },
  { id: 'liftoff',     t: 14.0,  label: '离架' },
  { id: 'towerClear',  t: 21.5,  label: '出塔',     camera: 'follow' },
  { id: 'pitchOver',   t: 30.0,  label: '程序转弯',  camera: 'wide' },
  { id: 'boosterSep',  t: 46.0,  label: '助推器分离', camera: 'closeup', fx: ['sepPuff'] },
  { id: 'fairingSep',  t: 62.0,  label: '整流罩分离', camera: 'closeup', fx: ['sepPuff'] },
  { id: 'stageIgnite', t: 78.5,  label: '二级点火',   fx: ['stageBurn'] },
  { id: 'stageSep',    t: 79.0,  label: '级间分离',   camera: 'closeup', fx: ['sepPuff'] },
  // v91：星箭分离之前上面级必须先关机（末速修正结束 → 关机 → 解锁弹开）。
  { id: 'secCutOff',   t: 96.2,  label: '二级关机',   fx: ['stageBurnOff'] },
  { id: 'craftSep',    t: 97.0,  label: '飞船分离',   camera: 'closeup', fx: ['sepPuff'] },
  { id: 'fadeout',     t: 120.0, label: '爬升淡出',   camera: 'birdseye' },
];

/** 派生常量：main.js 用它替代原先硬编码的 COUNTDOWN / LIFTOFF_T，保证单一事实来源 */
const at = (id) => EVENTS.find((e) => e.id === id).t;
export const T = {
  COUNTDOWN: at('countdown'),
  IGNITE: at('ignite'),
  LIFTOFF: at('liftoff'),
  ARM_SWING: at('armSwing'),
  TOWER_CLEAR: at('towerClear'),
  BOOSTER_SEP: at('boosterSep'), FAIRING_SEP: at('fairingSep'),
  STAGE_IGNITE: at('stageIgnite'), STAGE_SEP: at('stageSep'),
  SEC_CUTOFF: at('secCutOff'), CRAFT_SEP: at('craftSep'),
  TOTAL: EVENTS[EVENTS.length - 1].t,
};

/**
 * 俯仰程序（弧度）：真实火箭出塔后才逐渐压俯仰（gravity turn），不是一起飞就斜。
 * 放在这里而不是 main.js，是为了让自检能直接校验"转弯是否真的发生、是否在分离前已经转过去"。
 */
export function pitchAt(t, liftoffT = T.LIFTOFF) {
  const u = t - liftoffT - 4.0;                       // v92：离架后先垂直爬升一段（塔更高、给足 4s）
  if (u <= 0) return 0;
  // 曲线定标记录（每次改流程时长都必须回来重算一遍，否则 u 整体变大，转弯会提前顶格）：
  // ① 0.0016·u^1.8 —— 出塔才 0.5°，肉眼完全看不出箭在转 ✗
  // ② 0.0045·u^1.6（86s 版）—— 转弯看得见，但压得太急：二十几秒躺到 40°、水平航程反超高度 ✗
  // ③ v92（120s 版）按三个锚点反解：出塔(u=3.5)≈2°、助推器分离(u=28)≈25°、约 61s 到顶 0.72 rad（≈41°）。
  //    由 (28/3.5)^m=12.3 解得 m≈1.207，回代 k≈0.0077；保证低空段"高度始终大于水平位移"。
  return Math.min(0.72, 0.0077 * Math.pow(u, 1.207));
}

/**
 * 上升高度与水平航程（单位：·D）。放在这里而不是 main.js，是为了让自检能在 node 里独立复算——
 * 每帧累加的写法（downrange += sinθ·v·dt）测不准也查不了，帧率一变结果就变。
 * 航程用固定步长积分：与俯仰曲线同一套事实来源，低空段"高度是否领先航程"才有可回归的判据。
 */
export const A_LIFT_D = 0.18;      // ·D/s²（示意）
export const V_MAX_D = 6.0;        // ·D/s （示意）
export function altitudeAt(t, liftoffT = T.LIFTOFF) {
  const u = Math.max(0, t - liftoffT);
  return Math.min(0.5 * A_LIFT_D * u * u + 0.02 * u, V_MAX_D * u);
}
export function downrangeAt(t, liftoffT = T.LIFTOFF) {
  const STEP = 0.2;
  let x = 0;
  for (let s = liftoffT; s < t; s += STEP) {
    const mid = s + STEP / 2, u = Math.max(0, mid - liftoffT);
    const v = Math.min(A_LIFT_D * u + 0.02, V_MAX_D);
    x += Math.sin(pitchAt(mid, liftoffT)) * v * STEP;
  }
  return x;
}

/** 当前处于哪个事件之后（含等号）——用于 HUD 节点标签与镜头脚本 */
export function eventAt(t) {
  let cur = EVENTS[0];
  for (const e of EVENTS) if (t >= e.t) cur = e; else break;
  return cur;
}

/** 首次跨过某事件时返回 true（一次性触发，墙上时钟驱动下低帧率也不丢事件） */
const fired = new Set();
export function crossed(id, t) {
  const e = EVENTS.find((x) => x.id === id);
  if (!e) return false;
  if (t >= e.t && !fired.has(id)) { fired.add(id); return true; }
  return false;
}
export function resetFired() { fired.clear(); }

/** 自检：事件数与时间单调性（不依赖渲染，可在 node 下直接跑） */
export function validateTimeline() {
  const monotonic = EVENTS.every((e, i) => i === 0 || e.t > EVENTS[i - 1].t);
  return { ok: EVENTS.length >= 8 && monotonic, count: EVENTS.length, monotonic };
}
