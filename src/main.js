// src/main.js —— 装配 + 交互（F1–F4）+ 发射雏形（M7-lite，完整特效见实施步骤 M7）
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildScene } from './scene.js?v=118';
import { buildRocket } from './rocket.js?v=118';
import { buildLauncher } from './launcher.js?v=118';
import { D, H, Y_DECK, MAX_W, TOWER_H, BOOSTER_RING_R, SPEC } from './config/model-spec.js?v=118';
import { runSelftest, runShotList, mark, BUILD } from './diag.js?v=118';

const Q = new URLSearchParams(location.search);
const marksOn = !Q.has('nomarks');              // v101：用户已授权中国元素涂装，默认开启；?nomarks=1 回到占位色带（P-08 关闭位保留）
const quality = Q.get('quality') || 'auto';      // auto | high | low
const wantBuffer = Q.has('shot') || Q.has('selftest');   // 仅出图/自检时保留绘制缓冲（软件渲染下代价很大）

mark('boot#' + BUILD);
const canvas = document.getElementById('view');
let renderer;
try {                                                  // B6：现场设备无 WebGL/驱动异常时不能白屏
  renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', preserveDrawingBuffer: wantBuffer });
} catch (err) {
  document.getElementById('hint').textContent = '本机 WebGL 初始化失败：请启用硬件加速或更换浏览器后重试。';
  document.getElementById('hint').classList.remove('fade');
  throw err;
}
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, quality === 'low' ? 1 : 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = quality !== 'low';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;   // B7

const scene = new THREE.Scene();
const { sun } = buildScene(scene, { quality });

const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.2 * D, 3000 * D);   // B3：压缩深度区间，贴花/地面分层不再闪
const VIEWS = {                                       // 单位均为 D（占位尺度）；机位按 v57 塔架体量重排
  overview:    { pos: [28, 15.5, 32], tgt: [-1.6, 7.4, 0] },
  sideStd:     { pos: [31, 8.5, 0], tgt: [-1.4, 7.2, 0] },   // 正面：箭在前、蓝塔在后（img/12 的观感）
  towerNear:   { pos: [-19.5, 10.8, 16.5], tgt: [-4.4, 8.4, -0.4] },   // 侧向：蓝塔 + 脐带塔 + 箭（img/11 的观感）
  engineClose: { pos: [8.2, 3.4, 7.6], tgt: [0.4, 2.2, -0.4] },   // A11：抬高并退到无塔遮挡侧，画面留给发动机
  lookUp:      { pos: [-2.6, 2.0, 5.8], tgt: [-4.4, 13.6, -0.8] },   // 仰视：沿蓝塔立面向上，要的就是压迫感
  birdseye:    { pos: [17, 23, 21], tgt: [-2.0, 5.4, 0] },   // A11：斜俯而非正扣，保留地平线与场地参照
  marksUpper:  { pos: [6.4, 9.7, 2.6], tgt: [0, 9.32, 0] },   // v116：整流罩上的五星红旗（y≈9.1~9.6，参考图旗位）
  marksLower:  { pos: [6.2, 6.6, 2.4], tgt: [0, 6.35, 0] },   // v116：芯级「中国航天」竖排大字 + CASC 圆标
  marksStage:  { pos: [7.6, 4.25, 3.0], tgt: [0, 3.6, 0] },   // v107：一级段标识（助推器分离后露出），取证需配 ?seek=48
  armClose:    { pos: [-3.6, 8.4, 13.0], tgt: [-2.0, 7.2, 0] },   // v60：脐带摆杆特写。从 +Z 侧看，杆件与视线近垂直，
                                                       //   杆根的锚固横梁/枢纽座、爬梯护笼的焊点都能一眼看清（此前没有能证明"焊住了"的机位）
};

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.065;
controls.minDistance = 2.5 * D; controls.maxDistance = 60 * D;
// 允许"仰视"（目标高于相机 → polar > π/2），改用"相机不穿地"作为真实约束
// "塔顶仰视"预设需要 φ≈2.64 rad（相机低于目标），故上限取 π·0.85；
// 真正的硬约束是"相机不穿地"，由 clampGround() 每帧兜住（见 loop）
controls.minPolarAngle = 0.12; controls.maxPolarAngle = Math.PI * 0.85;
controls.rotateSpeed = 0.85; controls.zoomSpeed = 1.0;
controls.enablePan = true; controls.panSpeed = 0.6; controls.screenSpacePanning = false;
const clampGround = () => { if (camera.position.y < 0.15 * D) camera.position.y = 0.15 * D; };
controls.target.set(...VIEWS.overview.tgt.map((v) => v * D));
camera.position.set(...VIEWS.overview.pos.map((v) => v * D));

// —— 装配：发射架 + 火箭（在架初始态）——
const { group: padGroup, swingArms, anchors: padAnchors, bodyRatio: TOWER_BODY_RATIO, mainTopRatio: MAIN_TOP_RATIO } = buildLauncher();
scene.add(padGroup);
const { group: rocketGroup, boosters, fairingHalves, stageOne, payload, interstageY } = buildRocket({ marks: marksOn });
const rocketFairing = rocketGroup.getObjectByName('fairingGroup');
rocketGroup.position.y = Y_DECK; scene.add(rocketGroup);

// —— 特效：尾焰（全部喷口合并为 2 个 mesh）+ Points 烟雾池 ——
const fx = new THREE.Group(); scene.add(fx);
const NOZZLES = [];
// 羽流长度按台面到地面只有 ~1.1·D 来定：太长会扎进地里被地坪吃掉
const CORE_NOZZLES = [{ p: [0, 0, 0], r: 0.46 * D, len: 2.4 * D }];      // 芯级喷口：一级工作段全程存在
const BOOSTER_NOZZLES = [];                                                  // 助推器喷口：分离后必须熄灭
for (let i = 0; i < SPEC.boosterCount; i++) {
  const a = (45 + i * 90) * Math.PI / 180;
  BOOSTER_NOZZLES.push({ p: [Math.cos(a) * BOOSTER_RING_R, 0.06 * D, Math.sin(a) * BOOSTER_RING_R], r: 0.26 * D, len: 1.5 * D });
}

function coneSet(k, list) {               // k<1 → 内核；k=1 → 外焰。锥顶在喷口、开口朝下
  const geos = list.map((n) => {
    const r = n.r * (k < 1 ? 0.5 : 1), len = n.len * (k < 1 ? 0.72 : 1);
    const g = new THREE.ConeGeometry(r, len, k < 1 ? 16 : 20, 1, true);
    g.translate(n.p[0], n.p[1] - len / 2, n.p[2]); return g;
  });
  return new THREE.Mesh(mergeGeometries(geos), new THREE.MeshBasicMaterial({
    color: k < 1 ? 0xfff7e0 : 0xff9a3c, transparent: true, opacity: k < 1 ? 0.95 : 0.72,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  }));
}
// 尾焰必须挂在跟随箭体的 flameGroup 上（初始位于台面 Y_DECK）；烟雾留在塔底世界坐标
const flameGroup = new THREE.Group(); flameGroup.position.y = Y_DECK; fx.add(flameGroup);
const flameOuter = coneSet(1, CORE_NOZZLES), flameCore = coneSet(0.5, CORE_NOZZLES);
// 助推器火焰独立成组：此前与芯级合并成一个 mesh，助推器早已飞开、火还留在原位（v48 看图缺陷）
const bFlameOuter = coneSet(1, BOOSTER_NOZZLES), bFlameCore = coneSet(0.5, BOOSTER_NOZZLES);
flameGroup.add(flameOuter, flameCore, bFlameOuter, bFlameCore);
[flameOuter, flameCore, bFlameOuter, bFlameCore].forEach((m) => m.scale.set(0.85, 0.001, 0.85));
const flameLight = new THREE.PointLight(0xffb066, 0, 45 * D); flameLight.position.set(0, Y_DECK - 1.2 * D, 0); fx.add(flameLight);

// 贴地导流气浪：压扁的加色锥，暗示燃气沿台面/导流槽横向铺开（1 次 draw call）
// 贴地导流气浪：半径刻意小于台面半宽（≈2.8·D），只在台面上铺开，不在地坪上留"光斑"
const splash = new THREE.Mesh(new THREE.ConeGeometry(1.2 * D, 0.34 * D, 26, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xffb87a, transparent: true, opacity: 0.24, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
splash.rotation.x = Math.PI; splash.position.y = Y_DECK + 0.02 * D; fx.add(splash);

const N = quality === 'low' ? 260 : 700;
const smokePos = new Float32Array(N * 3), smokeCol = new Float32Array(N * 3);
const smokeLife = new Float32Array(N), smokeVel = new Float32Array(N * 3);
smokePos.fill(-999);
const smokeGeo = new THREE.BufferGeometry();
smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
smokeGeo.setAttribute('color', new THREE.BufferAttribute(smokeCol, 3));
const smoke = new THREE.Points(smokeGeo, new THREE.PointsMaterial({
  vertexColors: true, transparent: true, opacity: 0.62, size: 1.9 * D,
  sizeAttenuation: true, depthWrite: false, map: puffTexture(),
}));
smoke.frustumCulled = false; fx.add(smoke);

// —— 发射状态机（确定性：一切由 tSec 决定 → 可复现/慢放）——
import { T, EVENTS, eventAt, crossed, resetFired, pitchAt, altitudeAt, downrangeAt, A_LIFT_D, V_MAX_D } from './config/timeline.js?v=118';
import { CAPTIONS } from './config/captions.js?v=118';
import { PART_INFO } from './config/parts.js?v=118';
import { CARDS, FOOTNOTE } from './config/cards.js?v=118';
import { initAudio, setRumble, resumeAudio, suspendAudio, launchSurge, eventSound, setAmbience, countdownVoice, voiceMode, primeVoice, previewVoice, voiceGains } from './audio.js?v=118';   // 事件表驱动（docs/cz10b-技术方案.md §6.1b）；秒数=ASSUMPTION
const COUNTDOWN = T.IGNITE, IGNITE_RAMP = 1.2, LIFTOFF_T = T.LIFTOFF;
// v94：倒计时读秒。lastSpoken 保证同一秒只播一次（低帧率时一秒可能跑十几帧，也防跨秒抖动重复触发）；
// spoken 记录实际播报序列——静音时照样计数，只是不发声，这样"节奏对不对"能被自检判（CI 里没有喇叭）。
let lastSpoken = -1; const spoken = []; const spokenVia = [];   // via 记录每条实际接到哪条总线，用来抓“接在静音总线上”这类无声回归
// v87：V_MAX 3.6→6.0·D/s。抛物线段（推力建立期）完全不变，只抬高"速度封顶后线性爬升"的终局高度——
// 原来整趟飞完只到 ~300·D，"爬升淡出"看着像在雾里消失；现在终局约 500·D，高度感更站得住。
// 常量与 altitude/downrange 公式一并挪进 timeline.js：自检要在 node 里独立复算航程，
// 只活在帧循环里的量（downrange += sinθ·v·dt）既查不了也会随帧率漂移。
let downrange = 0;                        // 转弯之后的水平航程（·D，由 downrangeAt 给出）
let launching = false, tSec = 0, tStart = 0, prevT = 0, userOverride = false;
// P-13 无人值守：默认**不自动循环**。复位之后必须停住等人来操作——早先"空闲即重播"的字面实现
// 会让演示跑完 → 复位 → 又自燃，观众眼里就是停不下来的循环（见 D-22）。
// 展场需要无人值守轮播时显式开启：URL 加 ?loop=1，或点 HUD 的「🔁 循环」按钮。
let autoDemo = Q.has('loop') && !Q.has('nodemo'), lastInput = performance.now(),
    idleMs = Q.has('idle') ? Number(Q.get('idle')) * 1000 : 60000,
    frameErr = null;                                        // 帧内异常留痕：一次抛错曾让整个演示静默冻结
let camDist = 36 * D, camDistGoal = 36 * D;   // 跟随距离（按事件切换，平滑过渡；v57 塔架变大 → 起点略退）
const camDir = new THREE.Vector3(0.86, 0.45, 0.9); let camDirGoal = new THREE.Vector3(0.86, 0.45, 0.9);   // 跟随方位（事件切换 + 平滑）
const phaseEl = document.getElementById('phase'), cdEl = document.getElementById('countdown');
// v89：主标题原来写死"在架待发状态"，箭都离塔几百 D 了 HUD 还挂着"在架待发"✗ 跟着飞行状态切。
const titleEl = document.querySelector('h1');
const TITLE_PAD = '长征十号乙 CZ-10B · 在架待发状态', TITLE_FLY = '长征十号乙 CZ-10B · 发射升空（示意时序）';

const altitude = (t) => altitudeAt(t, LIFTOFF_T) * D;   // v87：公式挪进 timeline.js，自检可在 node 里独立复算
function ignite() { if (launching) return; launching = true; tSec = 0; prevT = 0; camDist = 36 * D; resetFired();
  tStart = performance.now(); userOverride = false;
  // B1：不锁 controls——飞行中用户仍可拖拽/缩放，手势即夺回视角
  if (soundOn) { setAmbience(false); launchSurge(); } }   // 点火瞬态：低频砰 + 撕裂上扫 + 一次地面回声
function reset() {
  launching = false; tSec = 0; rocketGroup.position.set(0, Y_DECK, 0); rocketGroup.rotation.z = 0; downrange = 0; fx.position.set(0, 0, 0); sepFairing.reset(); resetFired(); swingArms.forEach((pv) => { pv.rotation.z = 0; }); hideCaption(); if (progEl) progEl.classList.remove('active'); segEls.forEach((el) => { el.classList.remove('done'); el.firstChild.style.width = '0%'; });
  smokeLife.fill(0); smokePos.fill(-999);
  flameGroup.position.y = Y_DECK; splash.material.opacity = 0;
  if (soundOn) { setRumble(0, 0, 0); setAmbience(true); }   // 回到待机：轰鸣归零，留一点风声
  flameOuter.scale.setScalar(0.001); flameCore.scale.setScalar(0.001);
  bFlameOuter.scale.setScalar(0.001); bFlameCore.scale.setScalar(0.001); flameLight.intensity = 0;
  stageFlame.scale.setScalar(0.001); stageFlame.material.opacity = 0;   // v87：二级尾焰也要跟着复位，否则复位后箭上还挂着一把火
  smokeGeo.attributes.position.needsUpdate = true;
  controls.enabled = true; controls.maxDistance = 60 * D;
  camDist = camDistGoal = 34 * D;                                   // B4：清掉上次飞行残留的跟随距离/方位
  camDir.set(0.86, 0.45, 0.9); camDirGoal.copy(camDir);
  flyTo(VIEWS.overview);
  setPhase(''); cdEl.textContent = '';
  // v94：复位要把读秒状态和语音队列一起清掉，否则重播时上一轮没念完的"三、二、一"还会追着响。
  lastSpoken = -1; spoken.length = 0; spokenVia.length = 0;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) { try { window.speechSynthesis.cancel(); } catch (e) { /* 忽略 */ } }
  if (titleEl) titleEl.textContent = TITLE_PAD;   // v89：复位即回到在架态
  lastInput = performance.now();   // D-22：复位即"重新开始计时"。循环模式下也要等满一个完整空闲周期才可能再点；
                                   // 手动复位则因为 autoDemo 默认关闭而彻底停住，不会自己再来一发
}

// —— 脱落体系统（P-03=B / W2）：整流罩两半、四枚助推器、一级，脱离后统一按"示意弹道"运动 ——
// 说明：vx/vy/spin 均为观感参数（ASSUMPTION），不对应任何真实分离时刻或速度；界面只显示事件名。
const inertGroup = new THREE.Group(); inertGroup.name = 'inertGroup'; fx.add(inertGroup);
const sepParts = [];
// B2：脱落件可能是 Group（助推器由多个 mesh 组成），淡出/复位必须遍历到子材质
const sepMats = (o) => { const a = []; if (o.material) a.push(o.material); else o.traverse((c) => { if (c.material && a.indexOf(c.material) < 0) a.push(c.material); }); return a; };
const vNow = () => (altitude(tSec) - altitude(Math.max(0, tSec - 0.1))) / 0.1;      // 当前上升速度（示意）
const sepCtl = {
  spawn(obj, spec) {
    if (obj.userData.sep) return;
    spec.home = obj.parent; spec.homePos = obj.position.clone(); spec.homeQuat = obj.quaternion.clone();
    inertGroup.attach(obj);                                                    // attach 保留世界位姿
    sepMats(obj).forEach((mm) => { mm.transparent = true; });                  // B2：Group 也要能淡出（助推器/一级都是多 mesh）
    obj.userData.sep = spec; sepParts.push(obj);
  },
  advance(dt) {
    for (const o of sepParts) {
      const sp = o.userData.sep; if (!sp) continue;
      sp.vy -= (sp.grav || 0.28) * D * dt;                                    // 重力示意；分离件可各自给 grav（一级要更"飘"才读得出分离过程）
      // v62：这里原来写 `o.position.x += sp.vx * dt`，而级间分离的 spec 没有 vx → undefined*dt = NaN，
      // NaN 进矩阵后整个一级被渲染剔除：箭尾凭空缺一截、用户看到的就是"级间分离没有完成"。
      // 三个分量一律兜底，并且非有限值直接跳过（宁可不动，也不要把 NaN 写进场景图）。
      if (!Number.isFinite(o.position.x) || !Number.isFinite(o.position.y) || !Number.isFinite(o.position.z)) continue;
      o.position.x += (sp.vx || 0) * dt; o.position.y += (sp.vy || 0) * dt; o.position.z += (sp.vz || 0) * dt;
      if (sp.spin) { o.rotation.z += sp.spin * dt; o.rotation.x += (sp.spinX || 0) * dt; }
      if (sp.fade) for (const mm of sepMats(o)) { if (mm.opacity > 0) mm.opacity = Math.max(0, mm.opacity - dt * sp.fade); }
    }
  },
  reset() {
    for (const o of sepParts) {
      const sp = o.userData.sep; if (!sp) continue;
      if (sp.home) sp.home.attach(o);
      o.position.copy(sp.homePos); o.quaternion.copy(sp.homeQuat);
      for (const mm of sepMats(o)) { mm.opacity = 1; mm.transparent = false; }
      o.userData.sep = null;
    }
    sepParts.length = 0;
  },
};

// —— 分离瞬间的一次性烟脱（复用烟雾粒子池，不新建对象）——
function puff(x, y, z, count, spread) {
  let placed = 0;
  for (let i = 0; i < N && placed < count; i++) {
    if (smokeLife[i] > 0) continue;
    const a = Math.random() * Math.PI * 2, r = Math.random() * 0.9 * D;
    smokePos[i * 3] = x + Math.cos(a) * r; smokePos[i * 3 + 1] = y + (Math.random() - 0.25) * 0.7 * D; smokePos[i * 3 + 2] = z + Math.sin(a) * r;
    smokeVel[i * 3] = Math.cos(a) * spread * D; smokeVel[i * 3 + 1] = (0.2 + Math.random() * 0.5) * D; smokeVel[i * 3 + 2] = Math.sin(a) * spread * D;
    smokeCol[i * 3] = 0.86; smokeCol[i * 3 + 1] = 0.87; smokeCol[i * 3 + 2] = 0.9;
    smokeLife[i] = 1.8 + Math.random() * 1.6; placed++;
  }
}

// —— 二级点火闪光（级间分离后短促亮起；ASSUMPTION 观感）——
const stageFlash = new THREE.Mesh(new THREE.ConeGeometry(0.34 * D, 1.6 * D, 18, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
stageFlash.rotation.x = Math.PI; stageFlash.position.y = interstageY - 0.45 * D; stageFlash.name = 'stageFlash'; rocketGroup.add(stageFlash);
// 闪光挂在**二级发动机出口**（级间面之上），不是箭尾：一级脱离后这里才是唯一的推力来源
let flashT = -1;

// v87：二级**主尾焰**（持续，不是瞬态闪光）。挂在 rocketGroup 内 → 自动跟随箭体俯仰、沿箭轴朝后喷。
// 此前分离后只有一记 1.6s 的点火闪光，之后整枚箭就"无火滑行"——可后面还有飞船分离和爬升淡出，
// 全靠上面级在推，画面却没有火焰，观感直接是"分离完就没动力了"。
const stageFlame = new THREE.Mesh(new THREE.ConeGeometry(0.30 * D, 2.6 * D, 18, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xffc879, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
stageFlame.rotation.x = Math.PI; stageFlame.position.y = interstageY - 1.30 * D; stageFlame.name = 'stageFlame'; rocketGroup.add(stageFlame);

// 自检用：把墙上时钟拨到 t 秒（被跳过的事件会在下一帧一次性触发），这样验证分离动画不必等满全时长。
function seek(t) { if (!launching) ignite(); tStart = performance.now() - t * 1000; prevT = Math.max(0, t - 0.05); }

const sepFairing = {
  get detached() { return !!fairingHalves[0].userData.sep; },
  detach() {
    if (this.detached) return;
    fairingHalves.forEach((h, i) => sepCtl.spawn(h, { vx: (i ? -1 : 1) * 0.72 * D, vy: vNow() * 0.62, spin: (i ? -1 : 1) * 0.75, fade: 0.12 }));
    puff(0, rocketGroup.position.y + H * D - 1.5 * D, 0, 55, 0.5);
  },
  advance(dt) { sepCtl.advance(dt); },
  reset() { sepCtl.reset(); flashT = -1; stageFlash.material.opacity = 0; },
};

const sepBoosters = {
  get detached() { return !!boosters[0].userData.sep; },
  detach() {
    if (this.detached) return;
    boosters.forEach((b) => {
      const a = b.userData.ringAngle || 0;
      sepCtl.spawn(b, { vx: Math.cos(a) * 0.95 * D, vz: Math.sin(a) * 0.95 * D, vy: vNow() * 0.42, spin: (Math.sin(a) > 0 ? -1 : 1) * 0.5, spinX: (Math.cos(a) > 0 ? 0.26 : -0.26), fade: 0.05 });
    });
    puff(0, rocketGroup.position.y + 1.2 * D, 0, 85, 0.7);
  },
};

const sepStage = {
  get detached() { return !!stageOne.userData.sep; },
  detach() {
    if (this.detached) return;
    // v62：① 显式给 vx/vz（原来缺 vx → position.x=NaN，一级被剔除）；② 分离要有**推力**，不能只靠重力：
    // 上一版 vy=vNow()*0.12 配默认重力，两三秒就把一级甩到几十 D 外、掉出取景框，观众只看到"箭尾突然少一截"；
    // 而把重力调小又会让静止起测的 Δy 掉到看不见（stage-split 断言实测 0.11D）。
    // 现在：保留约八成速度 + 一记向下的分离冲量（真实上是分离发动机/反推的动作）+ 较小重力，
    // 与箭体的间距按 ~1.1·D/s 稳定拉开，配合下面的"镜头跟分离面"，可读窗口有五六秒。
    // v87：箭体此时已按俯仰程序倾斜，所以一级"沿箭轴后退"的速度要拆到 x/y 两个分量上，
    // 否则转弯之后分离方向还是纯垂直，看着像往下直坠而不是沿弹道脱离。
    const p = pitchAt(tSec), v = vNow();
    sepCtl.spawn(stageOne, { vx: 0.11 * D + Math.sin(p) * v * 0.22, vz: -0.05 * D, vy: v * 0.80 * Math.cos(p) - 0.26 * D, grav: 0.14, spin: 0.22, spinX: 0.10, fade: 0.028 });
    // v87：二级点火不再和分离同帧——真实是**热分离**，上级先在级间段内起推再解锁。
    // 点亮动作挪到 stageIgnite 事件（比分离早约半秒，见 timeline.js），这里只留分离面的烟。
    puff(downrange, rocketGroup.position.y + interstageY, 0, 90, 0.6);              // 分离面：一级顶与二级底之间
  },
};

// v87：流程终点补"飞船分离"——上面级送到位后载荷脱离，否则演示到淡出为止飞船还挂在箭上。
const sepCraft = {
  get detached() { return !!(payload && payload.userData.sep); },
  detach() {
    if (this.detached || !payload) return;
    const v = vNow();
    // v91 修订三处（对照真实星箭分离）：
    // ① spin 归零——载人飞船分离后靠 GNC 保持姿态，翻滚自旋是"碎片/上面级"的观感（一级、助推器才带自旋）；
    // ② 横向冲量收小——真实是沿轴弹出、相对速度约 0.5~1 m/s，几乎没有横向分量；v90 的 vx=0.34·D/s（≈1.6 m/s）
    //    看着像被踹歪，现在主要靠轴向速度差拉开，横向只留一点便于读出"确实分开了"；
    // ③ grav 收到 0.006·D/s²——这个高度上两者近乎同轨自由飞行，不该有明显的"下坠差"；
    //    分离烟团也按界面尺寸收小（v90 沿用了级间分离那一大团）。
    sepCtl.spawn(payload, { vx: 0.12 * D, vz: 0.04 * D, vy: v * 1.06 - 0.02 * D, grav: 0.006, spin: 0, fade: 0.014 });
    puff(downrange, rocketGroup.position.y + H * D - 0.6 * D, 0, 28, 0.3);
  },
};

// —— HUD：事件字幕 + 分段进度（P-03=B；无任何时间数字，顺序即"示意时序"）——
const capEl = document.getElementById('caption');
const progEl = document.getElementById('progress');
const segsWrap = document.getElementById('segs');
let capTimer = 0;
const segEls = (typeof segsWrap && segsWrap) ? EVENTS.map((e) => {
  const d = document.createElement('div'); d.className = 'seg';
  const i = document.createElement('i'); d.appendChild(i); segsWrap.appendChild(d); return d;
}) : [];
function showCaption(id) { if (!capEl) return; capEl.textContent = CAPTIONS[id] || ''; capEl.classList.add('show'); capTimer = 3.6; }
function hideCaption() { if (capEl) capEl.classList.remove('show'); capTimer = 0; }

function stepLaunch() {
  tSec = (performance.now() - tStart) / 1000;          // 墙上时钟：低帧率下也不会变慢动作
  const dt = Math.min(0.1, tSec - prevT); prevT = tSec;
  rocketGroup.position.y = Y_DECK + altitude(tSec);
  // v87：程序转弯终于作用到姿态上——以前 pitchOver 只切镜头，箭体全程笔直往上飘，
  // "转弯"这个节点名不副实。现在按 pitchAt() 逐渐压俯仰，并把水平航程积分出来。
  const pitch = pitchAt(tSec);
  rocketGroup.rotation.z = -pitch;                     // rotateZ(−θ) 把 +Y 转向 +X：箭顶朝发射方位倒
  downrange = downrangeAt(tSec, LIFTOFF_T) * D;        // 水平航程用固定步长积分：与帧率无关，自检也能复算
  rocketGroup.position.x = downrange;
  let ramp = Math.max(0, Math.min(1, (tSec - COUNTDOWN) / IGNITE_RAMP));
  if (sepStage.detached) ramp *= Math.max(0, 1 - (tSec - T.STAGE_SEP) / 0.35);   // 一级关机：主尾焰在 0.35s 内熄掉（原来留 16% 常驻，脱离后像是"一级还挂在箭上"）
  const flick = 0.9 + 0.1 * Math.sin(tSec * 42) + 0.05 * Math.sin(tSec * 17);
  [flameOuter, flameCore].forEach((m) => m.scale.set(0.85 + 0.1 * Math.sin(tSec * 31), ramp * flick, 0.85 + 0.1 * Math.cos(tSec * 27)));
  // v87：助推器**先关机、后分离**——熄灭从 BOOSTER_SEP−0.9s 就开始（原来要等 detach 之后才熄，
  // 看着像"带着火就撞开了箭体"）。仍是观感参数，不对应真实时序。
  let bfK = ramp * Math.max(0, Math.min(1, 1 - (tSec - (T.BOOSTER_SEP - 0.9)) / 0.9));
  [bFlameOuter, bFlameCore].forEach((m) => m.scale.set(0.85 + 0.1 * Math.sin(tSec * 29), bfK * flick, 0.85 + 0.1 * Math.cos(tSec * 23)));
  // v64：一级脱离后主发动机是跟着一级走的——尾焰留在熄灭处，不再贴着箭体往上跑
  // v87：转弯后尾焰要沿箭轴喷，所以位置跟到 downrange、姿态跟着一起俯仰
  if (!sepStage.detached) { flameGroup.position.set(downrange, rocketGroup.position.y, 0); flameGroup.rotation.z = -pitch; }
  flameLight.position.set(downrange, rocketGroup.position.y - 1.0 * D * Math.cos(pitch), 0);
  flameLight.intensity = ramp * 3.6 * flick;
  const spread = Math.min(1, ramp + altitude(tSec) / (3.0 * D));  // 离架后气浪在台面上铺开
  splash.scale.set(0.7 + spread * 0.9, Math.max(0.5, ramp), 0.7 + spread * 0.9);
  splash.material.opacity = 0.26 * ramp;

  // 塔底翻涌烟 + 升空拖尾
  for (let i = 0; i < N; i++) {
    if (smokeLife[i] > 0) {
      smokeLife[i] -= dt;
      smokePos[i * 3] += smokeVel[i * 3] * dt; smokePos[i * 3 + 1] += smokeVel[i * 3 + 1] * dt; smokePos[i * 3 + 2] += smokeVel[i * 3 + 2] * dt;
      smokeVel[i * 3 + 1] += 0.25 * D * dt * Math.max(0, smokeLife[i] / 3.2);   // 老烟浮力衰减 → 贴地铺展而非直往上冲
      const k = Math.max(0, smokeLife[i] / 3.2);          // 底部黄褐 → 上部白
      smokeCol[i * 3] = 0.71 + 0.29 * (1 - k); smokeCol[i * 3 + 1] = 0.54 + 0.46 * (1 - k); smokeCol[i * 3 + 2] = 0.35 + 0.65 * (1 - k);
    } else if (ramp > 0.2 && Math.random() < 0.5) {
      const a = Math.random() * Math.PI * 2, r = (0.6 + Math.random() * 1.4) * D;
      // 三类烟：贴地翻滚（hug，低浮力强外扩）/ 高压水雾（mist，白、快、只在前段）/ 常规烟柱
      const hug = Math.random() < 0.34;
      const mist = tSec < COUNTDOWN + 8 && Math.random() < 0.32;
      smokePos[i * 3] = Math.cos(a) * r + (Math.random() - .5) * MAX_W;
      smokePos[i * 3 + 1] = Y_DECK - (hug ? 0.4 : 0.25) * D + Math.random() * (hug ? 0.18 : 0.4) * D;
      smokePos[i * 3 + 2] = Math.sin(a) * r;
      const out = (hug ? 2.4 : mist ? 2.8 : 1.4) + Math.random();
      smokeVel[i * 3] = Math.cos(a) * out * D;
      smokeVel[i * 3 + 1] = (hug ? 0.12 : mist ? 0.3 : 0.5 + Math.random()) * D;
      smokeVel[i * 3 + 2] = Math.sin(a) * out * D;
      if (mist) { smokeCol[i * 3] = 0.95; smokeCol[i * 3 + 1] = 0.97; smokeCol[i * 3 + 2] = 1.0; }
      smokeLife[i] = hug ? 3.2 + Math.random() * 1.4 : mist ? 1.6 + Math.random() : 2.0 + Math.random() * 1.6;
    } else { smokePos[i * 3 + 1] = -999; }
  }
  smokeGeo.attributes.position.needsUpdate = true; smokeGeo.attributes.color.needsUpdate = true;

  const cdSec = tSec < COUNTDOWN ? Math.max(1, Math.ceil(COUNTDOWN - tSec)) : 0;
  cdEl.textContent = cdSec > 0 ? String(cdSec) : '';
  // v94：整点读秒。只在数字真的换了一格时播一次（低帧率下一秒能跑十几帧）；静音时照样计数，
  // 这样"是否 T-10→T-1 不重不漏"能被自检判据量到，而不是只能靠人耳朵验收。
  if (cdSec !== lastSpoken) {
    if (cdSec > 0) { spoken.push(cdSec); spokenVia.push(soundOn ? countdownVoice(cdSec) : 'muted'); }
    lastSpoken = cdSec;
  }
  // v87：摆杆改到**离架之前**前抛。原来挂在 LIFTOFF+0.2 之后，等于火箭都起飞了杆才打开——
  // 真实顺序是点火 → 摆杆前抛 → 离架（脐带杆必须在箭体运动前让开）。数量/角度仍是 INFERRED 观感（D-20）。
  const armK = Math.max(0, Math.min(1, (tSec - T.ARM_SWING) / 0.9));
  const armEase = armK * armK * (3 - 2 * armK);
  swingArms.forEach((pv, i) => { pv.rotation.z = -0.52 * armEase * (1 + i * 0.06); });

  const justFired = EVENTS.filter((e) => crossed(e.id, tSec));    // 一次性事件扫描：动画与字幕共用
  if (justFired.some((e) => e.id === 'boosterSep')) sepBoosters.detach();   // W2：助推器径向推开 + 后坠
  if (justFired.some((e) => e.id === 'fairingSep')) sepFairing.detach();    // W1：整流罩两半分离
  if (justFired.some((e) => e.id === 'stageIgnite')) flashT = 0;            // v87：热分离——上级先起推，半秒后才解锁
  if (justFired.some((e) => e.id === 'stageSep')) sepStage.detach();        // W2：级间分离（此刻二级已经在推）
  if (justFired.some((e) => e.id === 'craftSep')) sepCraft.detach();        // v87：流程终点——飞船脱离上面级
  if (justFired.length) showCaption(justFired[justFired.length - 1].id);
  // 分离事件音：钝响 / 脆响 / 脆响带低叹，闭眼也能分辨是哪一次动作
  if (soundOn && justFired.length) {
    const SND = { boosterSep: 'booster', fairingSep: 'fairing', stageSep: 'stage', craftSep: 'fairing' };
    justFired.forEach((e) => { if (SND[e.id]) eventSound(SND[e.id]); });
  }
  sepCtl.advance(dt);
  if (flashT >= 0) {                                             // 二级闪光：快起慢落
    flashT += dt;
    const k = Math.max(0, 1 - flashT / 1.6);
    stageFlash.material.opacity = 0.85 * k;
    stageFlash.scale.set(1, 0.6 + 1.5 * (1 - k), 1);
    if (k <= 0) { flashT = -1; stageFlash.material.opacity = 0; }
  }
  // v87：二级持续推力可见——从预点火（stageIgnite）起半秒内建立。
  // v91：再加**关机**——从 secCutOff（飞船分离前 0.8s）起 0.8s 内收掉，让飞船是"无动力弹出"。
  //      v90 是二级还喷着火把飞船放出去，跟助推器那条"先关机后分离"的纪律自相矛盾。
  const stageOn = sepStage.detached
    ? Math.min(1, (tSec - T.STAGE_IGNITE) / 0.5) * Math.max(0, Math.min(1, 1 - (tSec - T.SEC_CUTOFF) / 0.8))
    : 0;
  stageFlame.scale.set(0.9 + 0.08 * Math.sin(tSec * 27), stageOn * flick * 1.15, 0.9 + 0.08 * Math.cos(tSec * 23));
  stageFlame.material.opacity = 0.72 * stageOn;
  // D-05/R6：不显示"起飞后第几秒"（时序为假设），只显示事件名 + 示意标注
  // v92：倒计时扩到 10s 之后，"点火前"不再等于"离架前"——原来这段一律写「T-0 点火」，
  //      结果倒计时还剩七八秒画面就显示"T-0"。按 COUNTDOWN / LIFTOFF 切成三段状态。
  setPhase(tSec < COUNTDOWN ? '倒计时 · 示意时序' : tSec < LIFTOFF_T ? 'T-0 点火 · 推力建立' : `${eventAt(tSec).label} · 示意时序`);
  if (titleEl) titleEl.textContent = tSec >= LIFTOFF_T ? TITLE_FLY : TITLE_PAD;   // v89：离架后标题跟着进飞行态
  if (capTimer > 0) { capTimer -= dt; if (capTimer <= 0) hideCaption(); }
  // 分段进度：当前段按事件间隔比例填充（只有比例，没有时刻）
  { const iCur = Math.max(0, EVENTS.reduce((acc, e, i) => (tSec >= e.t ? i : acc), 0));
    if (progEl) progEl.classList.add('active');
    segEls.forEach((el, i) => {
      const bar = el.firstChild;
      if (i < iCur) { el.classList.add('done'); bar.style.width = '100%'; }
      else if (i === iCur) { el.classList.remove('done'); const t0 = EVENTS[i].t, t1 = (EVENTS[i + 1] ? EVENTS[i + 1].t : EVENTS[i].t + 6); bar.style.width = Math.max(0, Math.min(100, ((tSec - t0) / (t1 - t0)) * 100)) + '%'; }
      else { el.classList.remove('done'); bar.style.width = '0%'; }
    }); }
  if (soundOn) {
    // 越高越闷越轻；倒计时末段叠一层高压吹除嘶声（点火前的"预冷/ purge"观感）
    const purge = Math.max(0, Math.min(1, tSec / Math.max(0.5, COUNTDOWN)));
    setRumble(ramp, Math.min(1, altitude(tSec) / (H * D)), purge);
  }

  if (!userOverride && tSec > LIFTOFF_T + 1.2) {          // 出塔后跟随（W2 镜头脚本雏形）
    controls.maxDistance = 240 * D;
    // 分离事件 → 切特写距离并压低仰角，避免"高空俯视地球弧面、分离看不见"（docs/cz10b-技术方案.md §5.4）
    // 级间分离窗口给到 6s（另外两次是 4s）：一级是"缓慢落后"而不是弹开，窗口太短镜头就撤了
    const sepActive = (tSec > T.BOOSTER_SEP && tSec < T.BOOSTER_SEP + 4)
      || (tSec > T.FAIRING_SEP && tSec < T.FAIRING_SEP + 4)
      || (tSec > T.STAGE_SEP && tSec < T.STAGE_SEP + 6)
      || (tSec > T.CRAFT_SEP && tSec < T.CRAFT_SEP + 4);
    // 特写机位取「垂直于分离轴」方向：两半罩沿 ±X → 从 +Z 看；一级下坠 → 从 +X 侧看
    // v62 教训：`near` 必须先声明再用于 camDistGoal/aimUp——放在下面会让这段每帧抛
    // ReferenceError（TDZ），整个 loop 因异常没再 requestAnimationFrame 而冻结在半程。
    const near = [T.BOOSTER_SEP, T.FAIRING_SEP, T.STAGE_SEP, T.CRAFT_SEP]
      .reduce((a, b) => (Math.abs(tSec - a) < Math.abs(tSec - b) ? a : b));
    // 一级与箭体的实时间距：用它同时决定退多远、画面中心压多低，两者才能一直在取景框里
    let gapD = 0;
    if (near === T.STAGE_SEP && stageOne.userData.sep) {
      const sv = new THREE.Vector3(); stageOne.getWorldPosition(sv);
      gapD = Math.max(0, (rocketGroup.position.y - sv.y) / D);
    }
    // 级间分离要同时框住"二级尾焰 + 正在下坠的一级"，所以随间距往后退
    camDistGoal = sepActive ? ((near === T.STAGE_SEP) ? (23 + Math.min(14, gapD * 1.6)) * D : 23 * D)
                           // v88：跟随距离按**斜距**（高度+水平航程）算，只看高度的话，
                           // 转弯后箭体横向跑出去、机位却没退够，一样会出画框
                           : (26 + Math.min(34, Math.hypot(altitude(tSec), downrange) / D * 0.13)) * D;
    camDist += (camDistGoal - camDist) * Math.min(1, dt * 2.2);          // 平滑，避免机位跳变
    const elev = sepActive ? 0.20 : Math.min(0.62, 0.30 + altitude(tSec) / (45 * D));
    camDirGoal = sepActive
      ? ((near === T.STAGE_SEP) ? new THREE.Vector3(1, elev + 0.06, 0.34) : new THREE.Vector3(0.14, elev, 1))
      : new THREE.Vector3(0.86, elev, 0.9);
    camDir.lerp(camDirGoal.normalize(), Math.min(1, dt * 1.8));          // 方位平滑，避免甩镜
    const dir = camDir.clone().normalize();
    // 画面中心：助推器/整流罩分离对准箭体中上部；级间分离则盯"分离面"——取【一级顶端】与
    // 【箭体下部】的中点，随着间距拉开自动下移，这样二级尾焰和正在下坠的一级能同时留在画面里。
    const aimUp = sepActive
      ? ((near === T.STAGE_SEP) ? Math.max(-7 * D, Math.min(4 * D, ((5 - gapD) / 2) * D)) : 7.5 * D)
      : 3 * D;
    // v87：转弯之后箭体沿水平方向跑出去，画面中心必须跟到航程上（取 0.85 倍，略微滞后以保留"往上走"的方向感）
    // v87：转弯后画面中心要跟住水平航程。v88：原来乘 0.85（想"保留方向感"），结果 t≈70s 时
    // 箭体偏轴约 22·D、机位才 40·D，直接把它甩出画框（取证图右下角只剩一个尖）——跟拍就得跟住目标。
    controls.target.set(downrange, rocketGroup.position.y + aimUp, 0);   // 分离段把画面中心对准分离界面，避免箭体顶出画框
    camera.position.copy(controls.target).addScaledVector(dir, camDist);
  }
}
const setPhase = (s) => { phaseEl.textContent = s; document.getElementById('phasebar').style.opacity = s ? 1 : 0; };

// —— 机位补间（easeInOutCubic；用户手势立即打断）——
let tween = null;
function flyTo(v, dur = 1200) {
  // 关键：关闭阻尼并 flush 一次，清掉上一次拖拽/滚轮的残留量
  // （否则残余球坐标增量会在补间结束后继续泄漏，导致预设机位停不准）
  controls.enableDamping = false; controls.update();
  const p0 = camera.position.clone(), t0 = controls.target.clone();
  tween = { s: performance.now(), dur, p0, t0, p1: new THREE.Vector3(...v.pos.map((x) => x * D)), t1: new THREE.Vector3(...v.tgt.map((x) => x * D)) };
}
renderer.domElement.addEventListener('pointerdown', () => { tween = null; userOverride = true; controls.enabled = true; });
addEventListener('wheel', () => { tween = null; userOverride = true; }, { passive: true });
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => addEventListener(ev, () => { lastInput = performance.now(); }, { passive: true }));

// —— HUD ——
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => flyTo(VIEWS[b.dataset.view])));
document.getElementById('btn-ignite').addEventListener('click', ignite);
document.getElementById('btn-reset').addEventListener('click', reset);

// —— 讲解卡抽屉（W7 / P-10=A）：文案见 src/config/cards.js，终审前保持"待审核"口径 ——
const cardsEl = document.getElementById('cards'), cardsBody = document.getElementById('cardsBody');
if (cardsBody) {
  CARDS.forEach((c) => {
    const d = document.createElement('div'); d.className = 'card';
    const h = document.createElement('h4'); h.textContent = c.t;
    const pEl = document.createElement('p'); pEl.textContent = c.b;
    d.appendChild(h); d.appendChild(pEl); cardsBody.appendChild(d);
  });
}
const noteEl = document.getElementById('sitenote');
if (noteEl) noteEl.innerHTML += '｜' + FOOTNOTE;
const btnCards = document.getElementById('btn-cards');
if (btnCards) btnCards.addEventListener('click', () => { if (cardsEl) cardsEl.hidden = !cardsEl.hidden; });
const btnCardsClose = document.getElementById('btn-cards-close');
if (btnCardsClose) btnCardsClose.addEventListener('click', () => { if (cardsEl) cardsEl.hidden = true; });

// —— 部件拾取（W5 / F8：点 vs 拖拽用 6px 阈值区分，命中后向上追溯 partId）——
const pickRay = new THREE.Raycaster();
let ptrDownAt = { x: 0, y: 0 };
function pickPart(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  pickRay.setFromCamera(ndc, camera);
  const hits = pickRay.intersectObjects([rocketGroup, padGroup, inertGroup], true);   // B5：分离后的部件也应可点
  for (const h of hits) {
    let o = h.object, pid = null;
    while (o && !pid) { if (o.userData && o.userData.partId) pid = o.userData.partId; o = o.parent; }
    if (pid && PART_INFO[pid]) return pid;
  }
  return null;
}
function showPart(pid) {
  if (!capEl || !PART_INFO[pid]) return;
  capEl.textContent = ''; const b = document.createElement('b'); b.textContent = PART_INFO[pid].name;
  capEl.appendChild(b); capEl.appendChild(document.createTextNode(' ｜ ' + PART_INFO[pid].text));
  capEl.classList.add('show'); capTimer = 4.5;
}
renderer.domElement.addEventListener('pointerdown', (e) => { ptrDownAt = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (Math.hypot(e.clientX - ptrDownAt.x, e.clientY - ptrDownAt.y) > 6) return;   // 拖拽视角不算点击
  const pid = pickPart(e.clientX, e.clientY);
  if (pid) showPart(pid);
});

// —— 音效（P-15=B：默认静音；首次点击该按钮才创建 AudioContext，符合浏览器手势策略）——
let soundOn = false;
const btnSound = document.getElementById('btn-sound');
if (btnSound) btnSound.addEventListener('click', () => {
  soundOn = !soundOn;
  if (soundOn) {
    if (!initAudio()) { soundOn = false; }
    else {
      // v95：提前把十条人声拉回来解码，倒计时才不会被网络延迟拖慢；
      // v97：解完立刻试听一句"十"——链路通不通当场可判断，别等到点火才发现全程无声。
      resumeAudio();
      primeVoice().then((k) => {
        if (window.__dbg) window.__dbg.ttsPrimed = k;
        previewVoice();                                  // 立刻试听一句"十"：通不通当场知道，别等点火才发现全程无声
        if (k > 0) btnSound.textContent = '🔊 oMLX 音效';   // 人声就绪就标在按钮上，不用靠猜（降级时保持原样）
      });
    }
  }
  else suspendAudio();
  if (!soundOn) { setRumble(0, 0, 0); setAmbience(false); }
  else if (!launching) { setRumble(0, 0, 0); setAmbience(true); }   // 待机先给风声，别让人以为按钮没生效
  btnSound.setAttribute('aria-pressed', String(soundOn));
  btnSound.textContent = soundOn ? '🔊 音效' : '🔇 音效';
});

// —— 无人值守循环（P-13；D-22：v59 起默认**关**）——
// 开启后：空闲满 idleMs 才自动点火重播一次；每次复位把计时清零，所以一轮跑完不会立刻自己再来一发。
// 关闭时（默认）：演示结束回到在架态就停住，等观众点「点火」或按空格。
const btnLoop = document.getElementById('btn-loop');
if (btnLoop) {
  const paintLoop = () => { btnLoop.setAttribute('aria-pressed', String(autoDemo));
    btnLoop.textContent = autoDemo ? '🔁 循环开' : '🔁 循环关'; };
  btnLoop.addEventListener('click', () => { autoDemo = !autoDemo; lastInput = performance.now(); paintLoop(); });
  paintLoop();
}

addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); ignite(); } else if (e.key === 'Escape') reset(); });
if (!SPEC.D_m) document.getElementById('watermark').style.display = 'block';   // 尺寸未确认 → 常驻水印
setTimeout(() => document.getElementById('hint').classList.add('fade'), 4200);
// auto / selftest / shot 三者互斥或串行：自检需要"未点火 + controls 可用"的干净状态，
// 同开会让 drag-rotate 读到 Δaz=0、reset-onpad 读到飞行中高度（v24 实测踩到）。
if (Q.has('auto') && !Q.has('selftest') && !Q.get('shot')) setTimeout(ignite, 600);   // B8：出图序列自己控制点火时机

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
});

// —— 渲染循环 + 自适应降档（软渲染/无独显设备保可操作）——
const clock = new THREE.Clock();
let fAcc = 0, fCnt = 0, lastFps = 60, tier = quality === 'low' ? 1 : 0;
const glInfo = (() => { const gl = renderer.getContext(); const e = gl.getExtension('WEBGL_debug_renderer_info');
  return e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)).slice(0, 46) : 'n/a'; })();
(function loop() {
  const dtRaw = clock.getDelta();                 // 真实帧时：只用于测速
  const dt = Math.min(0.05, dtRaw);            // 仿真步长：钳位防止物理量跳变（不可复用于测速）
  if (tween) {
    const k = Math.min(1, (performance.now() - tween.s) / tween.dur), e = k < .5 ? 4 * k ** 3 : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.position.lerpVectors(tween.p0, tween.p1, e); controls.target.lerpVectors(tween.t0, tween.t1, e);
    if (k >= 1) {                                   // 结束帧强制吸附到目标，避免残差累积
      camera.position.copy(tween.p1); controls.target.copy(tween.t1);
      tween = null; controls.enableDamping = true; clampGround();
    }
  }
  if (launching) {
    // v62：stepLaunch 里抛异常会连带后面的 requestAnimationFrame 一起断掉，演示就地冻结且毫无提示
    // （那次 TDZ 故障的表现就是"级间分离没做完"）。兜住它：故障写进标题与 __dbg，让它可见、可断言。
    try { stepLaunch(); } catch (e) { if (!frameErr) frameErr = String((e && e.message) || e).slice(0, 60); mark('frameErr:' + frameErr.slice(0, 40)); }
    if (tSec > T.TOTAL + 2.5) reset();                      // 演示结束自动回到在架态（P-13）
  }
  else if (autoDemo && performance.now() - lastInput > idleMs) { ignite(); lastInput = performance.now(); }
  controls.update(); clampGround();
  sun.target.position.set(0, H * 0.4, 0); sun.target.updateMatrixWorld();
  renderer.render(scene, camera);

  fAcc += dtRaw; fCnt++;                          // ← 用真实帧时统计，否则慢设备上 fps 虚高、降档永不触发
  if (fAcc > 1.0) {                               // 每约 1 s 评估一次，两级降档
    const fps = fCnt / fAcc; lastFps = +fps.toFixed(1);
    if (fps < 8 && tier === 0) {                  // T1：关阴影 + 轻微降采样（软渲染下阴影是最贵的）
      renderer.shadowMap.enabled = false; renderer.setPixelRatio(0.75); tier = 1;
      scene.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    } else if (fps < 6 && tier === 1) {           // T2：大幅降采样 + 收起植被剪影。阈值必须**贴着验收线 6**：
      renderer.setPixelRatio(0.5); tier = 2;      //   原来定在 4（后又试 5.5），落在 4~6 这段的机器既过不了"降档后≥6"
      // 植被减到约四成，而不是整片 visible=false：展项在软渲染机上也不能退化成"没有树的工地"，
      // 而且实例顺序是"近圈→外圈"，截断后留下的正是镜头里最需要的近处椰林。
      const p = scene.getObjectByName('palms'); if (p) p.count = Math.max(100, Math.floor(p.count * 0.45));
      const g = scene.getObjectByName('ground'); if (g) g.receiveShadow = false;
    }
    fAcc = 0; fCnt = 0;
  }
  window.__dbg = { fps: lastFps, calls: renderer.info.render.calls,
    tris: renderer.info.render.triangles, alt: rocketGroup.position.y, tSec, launching, tier, pr: renderer.getPixelRatio(), glInfo,
    tweenActive: !!tween, autoDemo, idleMs, frameErr,
    spoken: spoken.slice(), spokenVia: spokenVia.slice(), voice: voiceMode(), gain: voiceGains() };   // v94：读秒序列 + 实际用的播报引擎（tts-zh/beep/none），供自检取证
  requestAnimationFrame(loop);
})();

mark('ready');
// v87：?seek=NN —— 把飞行时钟直接拨到第 NN 秒（取证与回看用，不必等完整流程；配 ?shot= 可拍指定节点）。
// 必须**同步**拨：原来套了 setTimeout，而 ?shot= 分支在模块末尾就调用 runShotList，
// 结果 shot 永远拍在 seek 之前——出来的全是复位后的在架态，取证图根本看不到飞行中的姿态。
if (Q.has('seek')) { const s0 = Number(Q.get('seek')); if (Number.isFinite(s0) && s0 >= 0) seek(s0); }
const CTX = { TOWER_BODY_RATIO, MAIN_TOP_RATIO, scene, renderer, camera, controls, rocketGroup, fairingHalves, boosters, stageOne, payload, sepFairing, sepBoosters, sepStage, sepCtl, swingArms, pickPart, smoke, flames: [flameOuter, flameCore], stageFlame, boosterFlames: [bFlameOuter, bFlameCore], padAnchors, VIEWS, flyTo, ignite, reset, seek, primeVoice, previewVoice, voiceGains, D };
if (Q.has('selftest')) {
  // ?shot=a+b 里的 '+' 会被 URLSearchParams 解成空格，直接 split('+') 会拿到一个畸形机位名而静默不出图
  const shotNames = () => (Q.get('shot') || '').split(/[+\s]+/).filter(Boolean);
  runSelftest(CTX).then(() => { if (Q.get('shot')) runShotList(CTX, shotNames()); });
} else if (Q.get('shot')) {
  runShotList(CTX, (Q.get('shot') || '').split(/[+\s]+/).filter(Boolean));
}

function puffTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 30);
  gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}
