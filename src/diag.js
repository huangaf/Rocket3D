import * as THREE from 'three';
import { validateTimeline, T, EVENTS, pitchAt, altitudeAt, downrangeAt } from './config/timeline.js?v=118';
import { flagStars, FLAG_UNITS_X, FLAG_UNITS_Y } from './rocket.js?v=118';   // v101：国旗星位按国标构造，可离线复算
// src/diag.js —— 自证通道：document.title 诊断 + ?selftest=1 断言集（结果回传 shots/selftest.txt）
const T0 = performance.now();

export const BUILD = 'b118';
export function mark(s) { document.title = `LM10B:${s}(${((performance.now() - T0) / 1000).toFixed(1)}s)`; }

addEventListener('error', (e) => { document.title = `LM10B:ERR ${String(e.message).slice(0, 60)}`; });
addEventListener('unhandledrejection', (e) => { document.title = `LM10B:REJ ${String(e.reason).slice(0, 60)}`; });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 与 main.js 的发射时序保持一致（改动需同步）
// v87：这三个等待量必须从 timeline 派生。原来硬编码 LIFTOFF_MS=3600，而事件表把离架挪到 5.4s 之后，
// `sleep(LIFTOFF_MS − COUNTDOWN_MS − IGNITE_MS + 200)` 就成了 sleep(-400)：整段采样压在离架之前，
// "高度单调"这条断言量的是箭还没离地的那一截——它照样报绿，但已经测不到自己该测的东西。
const COUNTDOWN_MS = T.COUNTDOWN * 1000, IGNITE_MS = (T.LIFTOFF - T.IGNITE) * 1000, LIFTOFF_MS = T.LIFTOFF * 1000;
// 探针时刻（秒）：① 点火后推力建立中；② 真正离架之后。都从事件表算，不再手写毫秒。
const T_PROBE_FLAME = T.IGNITE + Math.min(0.6, (T.LIFTOFF - T.IGNITE) * 0.5);
const T_PROBE_LIFT = T.LIFTOFF + 0.3;

export async function runSelftest(ctx) {
  const { renderer, camera, controls, rocketGroup, smoke, flames, VIEWS, flyTo, ignite, reset } = ctx;
  const R = [];
  const ok = (name, pass, detail = '') => R.push({ name: `${pass ? 'PASS' : 'FAIL'} ${name}`, detail });
  // v62：自检全程收集未捕获异常。一次帧内抛错会让整个演示静默冻结（"级间分离没做完"就是这么来的），
  //       而只量几何/数量的断言照样全绿——所以"没有报错"本身必须是一条断言。
  let uncaught = null;
  const onErr = (e) => { if (!uncaught) uncaught = String((e && (e.message || e.reason)) || e || 'error').slice(0, 70); };
  addEventListener('error', onErr); addEventListener('unhandledrejection', onErr);
  const scene = rocketGroup.parent;

  // 1) 在架三要素
  // 塔架已并入静态钢件 launcherSteel（合并原则见 launcher.js：只合永不独立运动的件）
  const three = ['rocketGroup', 'launchTable', 'launcherSteel'].filter((n) => scene.getObjectByName(n));
  ok('scene-elements', three.length === 3, three.join('+'));

  // 2/3) draw call / 三角面
  const info = renderer.info.render;
  // —— 新增：事件表完整性（P-03=B）；秒数为 ASSUMPTION，只驱动动画不外显 ——
  const tv = validateTimeline();
  ok('timeline-events(≥8节点/单调)', tv.ok, JSON.stringify(tv));

  // —— 整流罩两半分离（P-03=B / W1）：detach 后应进惯性组并侧向张开 ——
  {
    const fh = ctx.fairingHalves || [];
    let okSplit = false, info = '';
    if (fh.length === 2) {
      ctx.sepFairing.detach();
      for (let i = 0; i < 48; i++) ctx.sepFairing.advance(1 / 30);        // 模拟 ~1.6 s
      const dx = Math.abs(fh[0].position.x - fh[1].position.x);
      okSplit = dx > 1.2 * ctx.D && fh[0].parent && fh[0].parent.name === 'inertGroup';
      info = `Δx=${(dx / ctx.D).toFixed(2)}D · parent=${fh[0].parent ? fh[0].parent.name : 'null'}`;
      ctx.sepFairing.reset();
    } else { info = `halves=${fh.length}`; }
    ok('fairing-split(两半独立脱落)', okSplit, info);
  }

  // —— 助推器 + 一级分离（W2）：脱离后进惯性组并按示意弹道散开 ——
  {
    const bs = ctx.boosters || [];
    let okB = false, infoB = '';
    if (bs.length === 4) {
      ctx.sepBoosters.detach();
      for (let i = 0; i < 45; i++) ctx.sepCtl.advance(1 / 30);            // 模拟 ~1.5 s
      let minR = Infinity;
      bs.forEach((b) => { const r = Math.hypot(b.position.x, b.position.z); if (b.parent && b.parent.name === 'inertGroup') minR = Math.min(minR, r); });
      okB = bs.every((b) => b.parent && b.parent.name === 'inertGroup') && minR > 0.4 * ctx.D;
      infoB = `min径向=${(minR / ctx.D).toFixed(2)}D`;
    } else { infoB = `boosters=${bs.length}`; }
  if (ctx.boosterFlames) {                       // 助推器分离后自身发动机关机，火不能留在原地
    const bf = ctx.boosterFlames; await sleep(1200);
    ok('booster-flame-off', bf.every((m) => m.scale.y < 0.06), `scaleY=${bf.map((m) => m.scale.y.toFixed(3)).join('/')}`);
  }
    ok('booster-split(四枚独立脱离)', okB, infoB);

    ctx.sepStage.detach();
    for (let i = 0; i < 45; i++) ctx.sepCtl.advance(1 / 30);
    const dy = (ctx.rocketGroup.position.y || 0) - ctx.stageOne.position.y;
    ok('stage-split(一级脱离箭体)', !!ctx.sepStage.detached && ctx.stageOne.parent.name === 'inertGroup' && dy > 0.3 * ctx.D,
      `Δy=${(dy / ctx.D).toFixed(2)}D（静止起测最小可分辨位移；真实飞行中箭速差会拉得更大）`);
    ctx.sepCtl.reset();
  }

  // —— 塔架（v57：按 img/11 / img/12 重做，两座塔的相对关系不同）——
  //   脐带塔贴箭，顶在整流罩中段（低于箭顶）；钢结构服务塔是独立巨塔，顶**高于**全箭顶。
  {
    const arms = ctx.swingArms || [];
    ok('swing-arms(3根可动画)', arms.length === 3 && arms.every((a) => a.userData.partId === 'arm'), `arms=${arms.length}`);
    const rU = ctx.TOWER_BODY_RATIO ?? 0, rM = ctx.MAIN_TOP_RATIO ?? 0;
    ok('umbTower-lowerThanRocket', rU > 0.5 && rU < 0.92, `脐带塔顶/全箭=${rU.toFixed(2)}（img/12：顶在整流罩中段）`);
    ok('mainTower-tallerThanRocket', rM > 1.0, `服务塔顶/箭顶=${rM.toFixed(2)}（img/11：蓝塔高出箭顶）`);
  }

  // —— 部件拾取（W5）：把"箭体中心"投影到屏幕，在该像素及其邻域取点，应命中箭体部件 ——
  // v57：不再猜像素（塔架变大后屏幕正中会落在塔上）。用几何投影定位，顺带验证
  // "默认机位下火箭确实看得见、没被塔挡光"——这才是这条断言真正要守的东西。
  {
    const rect = renderer.domElement.getBoundingClientRect();
    const ROCKET_PARTS = new Set(['core', 'booster', 'fairing', 'stage1', 'payload']);
    // 取样前先回到标准侧机位：前面几项测试会把相机甩到塔架特写一类角度，那时箭体在屏幕上
    // 正被塔身挡着，射线只能命中 tower（v65 就是这样误报 hit=null 的）。
    if (ctx.flyTo && VIEWS.sideStd) { ctx.flyTo(VIEWS.sideStd); await sleep(1100); }
    const wp = new THREE.Vector3(0, (ctx.rocketGroup.position.y || 0) + 5.2 * ctx.D, 0).project(ctx.camera);
    const cx = rect.left + (wp.x * 0.5 + 0.5) * rect.width;
    const cy = rect.top + (-wp.y * 0.5 + 0.5) * rect.height;
    let pid = null; const hits = [];
    for (const [ox, oy] of [[0, 0], [-26, 18], [26, -18], [0, 44], [-34, -8]]) {
      let p = null;
      try { p = ctx.pickPart(cx + ox, cy + oy); } catch (_) { p = null; }
      if (p) hits.push(p);
      if (!pid && p && ROCKET_PARTS.has(p)) pid = p;
    }
    ok('part-picking(命中箭体部件)', !!pid, `hit=${pid || 'null'} · 采样点=(${cx.toFixed(0)},${cy.toFixed(0)}) ${[...new Set(hits)].join('/')}`);
  }

  // v67：植被既要够"文昌椰林"的分量，又不能长进工位净空；而且得成片——均匀撒点读起来是图钉不是林子
  {
    const scene = ctx.rocketGroup.parent;
    const pObj = scene && scene.getObjectByName('palms');
    const gObj = scene && scene.getObjectByName('ground');
    const pts = []; let minR = Infinity;
    if (pObj && pObj.isInstancedMesh) {
      const mm = new THREE.Matrix4();
      for (let i = 0; i < pObj.count; i++) { pObj.getMatrixAt(i, mm); pts.push([mm.elements[12], mm.elements[14]]); }
      minR = Math.min(...pts.map(([x, z]) => Math.hypot(x, z)));
    }
    let clustered = 0;
    for (const [x, z] of pts) { if (pts.some(([ox, oz]) => (ox !== x || oz !== z) && Math.hypot(ox - x, oz - z) < 9 * ctx.D)) clustered++; }
    const clump = pts.length ? clustered / pts.length : 0;
    // "实例矩阵里有"不等于"画出来了"：v68 就是这样——260 株都在 instanceMatrix 里，画面上一棵没有
    // （InstancedMesh 用单体几何的包围球做视锥剔除，实例散布半径远大于它）。
    // 所以这里开关一次 visible 重渲染，用三角面差确认它们真的进了画面。
    let drawnTris = 0, withP = -1, noP = -1;
    if (pObj && scene) {
      // 必须显式 info.reset()：renderer.info 在本项目某些路径下是累计的，不重置就量出
      // "含树帧 == 无树帧"，探针会假报"没画出来"（v72 的误判就是这么来的）。
      renderer.info.reset(); renderer.render(scene, camera); withP = renderer.info.render.triangles;
      pObj.visible = false; renderer.info.reset(); renderer.render(scene, camera); noP = renderer.info.render.triangles;
      pObj.visible = true;
      drawnTris = Math.max(0, withP - noP);
    }
    const probeOk = drawnTris > pts.length * 20;                 // 每株 ≥20 面才算真的提交进管线
    const cullSafe = !!pObj && pObj.frustumCulled === false;     // 实例群散布 ≫ 单体包围球，必须放弃整体剔除
    ok('veg-belt(椰林成带·不侵入净空·画得出来)',
      pts.length >= ((window.__dbg && window.__dbg.tier >= 2) ? 100 : 140) && minR > 20 * ctx.D && minR < 95 * ctx.D && clump > 0.5
      && ((gObj && gObj.userData.shrubCount) || 0) >= 60 && (probeOk || cullSafe),
      `椰树 ${pts.length} 株（最近 ${(Number.isFinite(minR) ? minR / ctx.D : 0).toFixed(1)}·D，区间 20~95）· 成片率 ${(clump * 100).toFixed(0)}% · 入画差 ${drawnTris} 面（含树帧 ${withP}/无树帧 ${noP}${probeOk ? '' : '；本机探针不可信，靠 frustumCulled=false 兜住'}）· 灌木 ${(gObj && gObj.userData.shrubCount) || 0} 丛（并入地面 mesh）`);
  }

  // v76：树曾被"拦腰截断"——发射台台面盘（pier/apron）用了 GROUND_R 比例当半径，
  // 等于在 +0.7·D 的空中铺了一块直径几百米的板，把外围地面连树脚一起埋掉。
  // 断言：地坪里任何"抬升构件"的水平半径必须留在工位尺度内，且椰树单体几何自己要从地面长起来。
  {
    const scene = ctx.rocketGroup.parent;
    const gObj = scene && scene.getObjectByName('ground');
    let raised = 0, p75 = 0; const rs = [];
    if (gObj && gObj.geometry && gObj.geometry.attributes.position) {
      const p = gObj.geometry.attributes.position, col = gObj.geometry.attributes.color;
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) <= 0.3 * ctx.D) continue;                 // 只看被抬起来的构件
        if (col) {                                              // 绿色顶点是植被：灌木球本来就在地面之上，不是掩埋
          const cr = col.getX(i), cg = col.getY(i), cb = col.getZ(i);
          if (cg >= cr * 0.92 && cg >= cb) continue;
        }
        raised++; rs.push(Math.hypot(p.getX(i), p.getZ(i)));
      }
      // 用 75 分位而不是最大值：引桥是细长条，端点能到 ~21·D，但它是"一条线"；
      // 真正的病灶是一整片大圆盘（v75 的 pier/apron 半径集中在 39~60·D），分位数能把它区分出来。
      if (rs.length) { rs.sort((a, b) => a - b); p75 = rs[Math.floor(rs.length * 0.75)]; }
    }
    const pObj = scene && scene.getObjectByName('palms');
    let yMin = 0, yMax = 0;
    if (pObj && pObj.geometry) { pObj.geometry.computeBoundingBox(); yMin = pObj.geometry.boundingBox.min.y; yMax = pObj.geometry.boundingBox.max.y; }
    ok('veg-intact(树完整落地·不被地坪构件掩埋)',
      p75 <= 26 * ctx.D && Math.abs(yMin) < 0.15 * ctx.D && yMax > 5 * ctx.D,
      `抬升硬质构件半径 p75=${(p75 / ctx.D).toFixed(1)}·D（阈值 26，容得下引桥端点；v75 之前那整片大圆盘是 ~45·D）· 抬升顶点 ${raised} · 椰树单体 y=${(yMin / ctx.D).toFixed(2)}~${(yMax / ctx.D).toFixed(2)}·D`);
  }

  // v82：树干判据（第二次修订）。上一版按"相邻层质心的绝对位移"比，参照选错了：树干纵向顶点其实
  // 每 ~0.5·D 才一圈，层间距不是 0.1·D，绝对位移当然顶穿阈值（测出来 0.206/层）。
  // 换成两个与层间距无关的量：
  //   · slopeJump —— 相邻层"水平漂移斜率"(dx/dy) 的最大变化：连续渐弯时每档只加一点；
  //     两段偏心对接会在交界从 0 直接跳到 tan(倾角)≈0.17 → FAIL。
  //   · taperRatio —— 上半段最大截面半径 / 最底层截面半径：椰树必须明显渐细。
  // 至于"上段比下段粗 0.01·D"这种亚噪声级的缺陷，顶点统计算不准（混层就有 ±0.03 抖动），
  // 改由构造纪律保证（segs 半径沿高度单调递减）+ 放大特写取证，不硬塞进断言。
  {
    const scene = ctx.rocketGroup.parent;
    const pObj = scene && scene.getObjectByName('palms');
    let maxGap = 0, trunkYMin = 0, cxShift = 0, layersN = 0;
    if (pObj && pObj.geometry && pObj.geometry.attributes.position) {
      const p = pObj.geometry.attributes.position, col = pObj.geometry.attributes.color;
      pObj.geometry.computeBoundingBox();
      const yTop = pObj.geometry.boundingBox.max.y * 0.75;              // 只量树干，叶冠那段不算
      const lay = new Map();
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        if (y < 0.2 * ctx.D || y > yTop) continue;
        if (col && !(col.getX(i) > col.getY(i) && col.getY(i) >= col.getZ(i))) continue;   // 只留棕色树干顶点（叶片是绿）
        const k = Math.round(y / (0.1 * ctx.D));
        const a = lay.get(k) || { n: 0, x: 0, y: 0, r: 0 };
        a.n++; a.x += p.getX(i); a.y += y;
        const rx = Math.abs(p.getX(i)); if (rx > a.r) a.r = rx;
        lay.set(k, a);
      }
      const rows = [...lay.values()].map((a) => ({ y: a.y / a.n, x: a.x / a.n })).sort((m, n) => m.y - n.y);
      layersN = rows.length;
      for (let i = 1; i < rows.length; i++) {
        maxGap = Math.max(maxGap, rows[i].y - rows[i - 1].y);
        cxShift = Math.max(cxShift, Math.abs(rows[i].x - rows[i - 1].x));
      }
      trunkYMin = rows.length ? rows[0].y : 9 * ctx.D;
    }
    // 判据分两层：① 现场几何量（可靠）——纵向分层要够密、不能缺一段、必须从地面长起；
    // ② 构造一致性（scene.js 里用同一个四元数推进圆心，偏差报进 __dbg.trunkSeam）。
    // v85 那个符号 bug（rotateZ(+θ) 把 +Y 转向 −X，圆心却按 +sin 累加）让相邻段水平错开
    // 2·len·sinθ＝0.22~0.40·D，肉眼就是"断成几节"；seam 检查正是为它准备的。
    // 顺带记录为什么不再拿"质心横移／斜率／半径"当判据：倾斜细圆柱按固定 y 分层时，同一圈的顶点
    // 会被切进相邻层，这些量的噪声底约 0.2·D，与真实错位缺陷同量级，只会造成假失败（v81/v82 实证）。
    const seam = (window.__dbg && window.__dbg.trunkSeam) || 0;
    ok('trunk-continuous(树干纵向连续·相邻段对位)',
      layersN >= 8 && maxGap <= 0.75 * ctx.D && trunkYMin <= 0.9 * ctx.D && seam <= 0.02,
      `树干分层 ${layersN} 层 · 最大层间距 ${(maxGap / ctx.D).toFixed(2)}·D（阈值 0.75；缺一段会 ≥2）· 最低层 y=${(trunkYMin / ctx.D).toFixed(2)}·D（阈值 0.9，保证从地面长起）· 相邻段圆心对位偏差 ${seam.toFixed(4)}（阈值 0.02；符号写反时约 0.1~0.4）· 实测质心横移 ${(cxShift / ctx.D).toFixed(2)}·D（部分圈采样噪声底，仅观测不判定）`);
  }

  // v87：发射流程的**因果次序**闸门。秒数仍是 ASSUMPTION，但顺序是硬约束：
  // 摆杆必须在离架之前、点火到离架要留推力建立窗口、级间必须是"先起推再解锁"的热分离。
  {
    const at = (id) => EVENTS.find((e) => e.id === id);
    const gap = (a, b) => (at(a) && at(b) ? at(b).t - at(a).t : NaN);
    const need = ['countdown', 'ignite', 'armSwing', 'liftoff', 'towerClear', 'pitchOver',
      'boosterSep', 'fairingSep', 'stageIgnite', 'stageSep', 'secCutOff', 'craftSep', 'fadeout'];
    const bad = [];
    need.forEach((id, i) => {
      if (!at(id)) bad.push(`缺节点 ${id}`);
      else if (i && at(need[i - 1]).t >= at(id).t) bad.push(`${need[i - 1]} 未早于 ${id}`);
    });
    if (!(gap('ignite', 'liftoff') >= 1.5)) bad.push(`点火→离架仅 ${gap('ignite', 'liftoff').toFixed(1)}s，推力建立窗口太短`);
    if (!(gap('armSwing', 'liftoff') >= 0.3)) bad.push('摆杆前抛没有留出离架余量（顺序错后）');
    const hot = gap('stageIgnite', 'stageSep');
    if (!(hot > 0 && hot <= 1.2)) bad.push('级间不是热分离（二级起推未早于解锁，或间隔过长）');
    // v91：星箭分离同样要"先关机后分离"——这条与助推器/级间是同一条因果纪律，不能只对下面几级讲。
    const cut = gap('secCutOff', 'craftSep');
    if (!(cut > 0 && cut <= 1.5)) bad.push('飞船分离前没有二级关机节点（或间隔过长，等于带着火放船）');
    ok('launch-sequence(节点顺序符合流程因果)', bad.length === 0,
      `${EVENTS.length} 节点：${EVENTS.map((e) => e.id).join(' → ')} ｜ 点火→离架 ${gap('ignite', 'liftoff').toFixed(1)}s · 摆杆余量 ${gap('armSwing', 'liftoff').toFixed(1)}s · 二级提前起推 ${hot.toFixed(1)}s · 关机→放船 ${Number.isFinite(cut) ? cut.toFixed(1) : 'NaN'}s${bad.length ? ' ｜ 问题：' + bad.join('；') : ''}`);
    // 转弯程序要真的压角：出塔前不弯（垂直爬升），到助推分离已明显倾斜，且全程单调、不超上限。
    const p0 = pitchAt(at('liftoff').t + 1.0), p1 = pitchAt(at('towerClear').t);
    const p2 = pitchAt(at('boosterSep').t), p3 = pitchAt(at('craftSep').t);
    const deg = (r) => (r * 57.3).toFixed(1);
    ok('gravity-turn(俯仰程序真的压角)', p0 === 0 && p1 >= 0.018 && p2 > p1 + 0.05 && p3 >= p2 && p3 <= 0.82,
      `离架后 1s=${deg(p0)}（应仍垂直）· 出塔 ${deg(p1)}° · 助推分离 ${deg(p2)}° · 飞船分离 ${deg(p3)}°（阈值：出塔 ≥1.0°、分离前再压 ≥2.9°、上限 47°）`);
    // 低空段"高度必须领先水平航程"：v87 第一版转弯压得太急，起飞二十几秒就躺到 40°、
    // 水平跑了 ~150·D 才升高 60·D，画面变成贴地斜飞——这条就是拦它的（改曲线后回归）。
    const haB = altitudeAt(T.BOOSTER_SEP), xrB = downrangeAt(T.BOOSTER_SEP);
    const haE = altitudeAt(T.TOTAL), xrE = downrangeAt(T.TOTAL);
    ok('flight-path(低空段高度领先水平航程)', haB > xrB * 1.6 && haE >= xrE,
      `助推分离：高 ${haB.toFixed(0)}·D / 水平 ${xrB.toFixed(0)}·D（要求 ≥1.6×）· 淡出前：高 ${haE.toFixed(0)}·D / 水平 ${xrE.toFixed(0)}·D`);
  }

  ok('drawcall<=45', info.calls <= 45, `calls=${info.calls}`);
  ok('triangles<=250k', info.triangles <= 250000, `tris=${info.triangles}`);

  // 4) FPS（软渲染基线）
  let frames = 0; const t0 = performance.now();
  await new Promise((res) => { const tick = () => { frames++; performance.now() - t0 < 700 ? requestAnimationFrame(tick) : res(); }; requestAnimationFrame(tick); });
  const fps = +(frames / ((performance.now() - t0) / 1000)).toFixed(1);
  const d = window.__dbg || {};
  // 自适应降档的意义就是让低端设备可用：GPU 未达 10fps 时，若已降档且仍≥6fps 视为可用；真机 GPU 仍以 10 为准
  ok('fps>=10(GPU)或降档后>=6', fps >= 10 || (d.tier >= 1 && fps >= 6), `fps=${fps} tier=${d.tier} pixelRatio=${d.pr} GL="${d.glInfo}"`);
  ok('adaptive-degrade(软渲染兜底)', fps >= 2 || d.tier > 0, `fps=${fps} → 自适应降档后仍可交互（tier=${d.tier}）`);

  // 5) 滚轮缩放改变相机距离
  const d0 = camera.position.distanceTo(controls.target);
  const cv = renderer.domElement;
  for (let i = 0; i < 6; i++) { cv.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true })); await sleep(30); controls.update(); }
  const d1 = camera.position.distanceTo(controls.target);
  ok('wheel-zoom', Math.abs(d1 - d0) > 0.5 * ctx.D, `${d0.toFixed(2)} -> ${d1.toFixed(2)}`);

  // 6) 拖拽旋转改变方位角
  const a0 = controls.getAzimuthalAngle();
  const rect = cv.getBoundingClientRect(), cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  const pe = (type, x) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: cy, bubbles: true, isPrimary: true, pointerType: 'mouse', buttons: 1 }));
  pe('pointerdown', cx); for (let i = 1; i <= 8; i++) { pe('pointermove', cx + i * 16); await sleep(16); } pe('pointerup', cx + 128);
  controls.update(); await sleep(60);
  ok('drag-rotate', Math.abs(controls.getAzimuthalAngle() - a0) > 0.05, `Δaz=${(controls.getAzimuthalAngle() - a0).toFixed(3)}rad`);

  // 7) 俯仰钳制在地平线之上
  ok('view-clamp', controls.maxPolarAngle > Math.PI / 2 && controls.minDistance > 0,
    `仰视允许(maxPolar=${controls.maxPolarAngle.toFixed(2)}>π/2) 距离限位 ${controls.minDistance}–${controls.maxDistance}`);

  // 8) 全部机位预设可达（数量随 VIEWS 自动跟随，加机位不用改断言）
  const viewKeys = Object.keys(VIEWS); let viewsOk = 0; const seen = [];
  for (const k of viewKeys) {              // 轮询等收敛（低帧率下固定等待不可靠）
    flyTo(VIEWS[k], 280);
    let err = Infinity;
    // 低帧率下固定等待不可靠：轮询直到补间标记结束（或最多 ~4.8 s）
    for (let w = 0; w < 40 && ((window.__dbg && window.__dbg.tweenActive) || err > 0.4 * ctx.D); w++) {
      await sleep(120); controls.update();
      const want = VIEWS[k].pos.map((v) => v * ctx.D);
      err = Math.hypot(want[0] - camera.position.x, want[1] - camera.position.y, want[2] - camera.position.z);
    }
    const grounded = camera.position.y > 0.1 * ctx.D;
    if (err < 0.6 * ctx.D && grounded) viewsOk++;
    const f2 = (a) => a.map((v) => v.toFixed(1)).join(',');
    seen.push(err < 0.6 * ctx.D && grounded ? `${k}:ok`
      : `${k}:err${err.toFixed(1)} pos(${f2([camera.position.x, camera.position.y, camera.position.z])}) tgt(${f2([controls.target.x, controls.target.y, controls.target.z])}) want(${f2(VIEWS[k].pos.map((v) => v * ctx.D))})`);
  }
  ok('views-' + viewKeys.length, viewsOk === viewKeys.length, `${viewsOk}/${viewKeys.length} 收敛 · ` + seen.join(' '));

  // 8b) 焊接自检：塔架自报的关键节点必须被构件贯穿（四向投射线 ≥3 条在节点处命中）。
  //     "枝干末端没焊住""摆杆脱离支架"这类问题看总数是查不出来的，只能逐点反探。
  { const mesh = ctx.scene.getObjectByName('launcherSteel'), anchors = ctx.padAnchors || [];
    const rc = new THREE.Raycaster(), OFF = 3 * ctx.D;
    // far 要留足"构件在节点另一侧还延伸的那一段"（横梁半长 0.8·D、环梁半跨 1.35·D），
    // 否则出射面落在 far 之外，夹不住节点就会被误判成悬空。
    rc.far = OFF + 1.6 * ctx.D;
    const bad = []; let probed = 0;
    // three.js 的 Mesh.raycast 按 material.side 过滤：默认 FrontSide 时**出射面根本不会被命中**，
    // 节点落在大体积内部（如汇流箱）就只剩入射面，会被误判成悬空。反探期间临时切 DoubleSide，测完还原。
    const mat = mesh && mesh.material, sideWas = mat ? mat.side : null;
    if (mat && sideWas !== THREE.DoubleSide) { mat.side = THREE.DoubleSide; mat.needsUpdate = true; }
    const DIRS = [['+X', 1, 0, 0], ['-X', -1, 0, 0], ['+Z', 0, 0, 1], ['-Z', 0, 0, -1]];
    for (const a of anchors) {
      const p = new THREE.Vector3(a.p[0], a.p[1], a.p[2]); let hits = 0; const miss = [];
      for (const [nm, dx, dy, dz] of DIRS) {
        const dir = new THREE.Vector3(dx, dy, dz);
        rc.set(p.clone().addScaledVector(dir, OFF), dir.negate());
        const xs = mesh ? rc.intersectObject(mesh, false) : [];
        // 判据不是"节点附近有面"，而是"有一段实体把节点夹在中间"：入射面在节点之前、出射面在节点之后，
        // 才说明确有构件**穿过**这个点（只碰到端盖的面不算，那正是"没焊住"的样子）。
        if (xs.some((h) => h.distance <= OFF + 0.3 * ctx.D) && xs.some((h) => h.distance >= OFF - 0.3 * ctx.D)) hits++;
        else miss.push(nm + '[' + (xs.length ? xs.map((h) => h.distance.toFixed(2)).slice(0, 3).join('/') : 'none') + ']');
      }
      probed++; if (hits < 3) bad.push(`${a.name}(${hits}/4 ${miss.join(' ')})`);
    }
    if (mat && sideWas !== null) { mat.side = sideWas; mat.needsUpdate = true; }   // 还原，避免影响后续取证帧的材质
    ok('welded-nodes(杆端焊到构件)', !!mesh && probed > 0 && bad.length === 0,
      `${probed - bad.length}/${probed} 节点被构件贯穿（臂根锚固座·平台柱脚·护笼立杆·管廊墩顶）` + (bad.length ? ' · 疑悬空: ' + bad.join('、') : '')); }

  // 9–11) 点火 → 火焰/烟雾/高度单调
  if (window.__dbg && window.__dbg.launching) { reset(); await sleep(140); }   // 轮播模式（?loop=1）下自检跑之前
  const padY = rocketGroup.position.y;          //   可能已被自动点火烧掉，基线会取到"已经离地的高度"而误判复位失败
  reset(); await sleep(80); ignite();
  await sleep(T_PROBE_FLAME * 1000); const ramp = flames[0].scale.y;
  ok('flame-visible', ramp > 0.15, `t=${T_PROBE_FLAME.toFixed(2)}s（点火后推力建立中）flameScaleY=${ramp.toFixed(2)}`);
  const alive = smoke.geometry.attributes.position.array.filter((_, i) => i % 3 === 1 && +_ > -900).length;
  ok('smoke-alive>0', alive > 0, `particles=${alive}`);
  const samples = [];
  await sleep(Math.max(200, (T_PROBE_LIFT - T_PROBE_FLAME) * 1000));   // 等真正离架之后再采样
  for (let i = 0; i < 8; i++) { samples.push(rocketGroup.position.y); await sleep(300); }
  const mono = samples.every((v, i) => i === 0 || v >= samples[i - 1] - 1e-6);
  ok('altitude-monotonic', mono && samples[7] > samples[0], `y ${samples[0].toFixed(2)} -> ${samples[7].toFixed(2)}`);

  // 11b) 三次分离必须真的"拉开"（v62）：NaN 位移会让整个部件被渲染剔除——事件、字幕、闪光全正常，
  //      肉眼看到的却是"级间分离没有完成"（箭尾凭空缺一截）。所以既量间距，也查有限性。
  { const Dd = ctx.D, seek = ctx.seek;
    const wp = (o) => { const v = new THREE.Vector3(); if (o) o.getWorldPosition(v); return v; };
    const finite = (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
    let gStage = NaN; const bad = [];
    if (seek) { seek(T.STAGE_SEP + 4.0); await sleep(2600); }      // 越过三次分离后再看间距
    const rv = new THREE.Vector3(); rocketGroup.getWorldPosition(rv);
    if (ctx.stageOne) { const v = wp(ctx.stageOne); gStage = finite(v) ? rv.distanceTo(v) : NaN;
      if (!finite(v)) bad.push('一级=NaN'); else if (gStage < 1.2 * Dd) bad.push(`一级只拉开 ${gStage.toFixed(2)}·D`); }
    for (const [arr, nm, min] of [[ctx.boosters, '助推器', 0.8], [ctx.fairingHalves, '整流罩', 0.8]]) {
      (arr || []).forEach((o, i) => { const v = wp(o), g = finite(v) ? rv.distanceTo(v) : NaN;
        if (!finite(v)) bad.push(`${nm}${i}=NaN`); else if (g < min * Dd) bad.push(`${nm}${i} 只拉开 ${g.toFixed(2)}·D`); });
    }
    ok('sep-visible(三次分离都拉开)', !!seek && bad.length === 0,
      `一级落后 ${Number.isFinite(gStage) ? gStage.toFixed(2) : 'NaN'}·D（阈值 ≥1.2）；助推器/整流罩各 ≥0.8·D` + (bad.length ? ' · ' + bad.join('、') : ''));
    // v87：分离之后上面级必须还在推。此前二级只有一记 1.6s 的点火闪光，之后整枚箭"无火滑行"，
    // 而画面后面的飞船分离、爬升淡出全都依赖上面级有动力——观感上就是"分离完就没劲了"。
    const sf = ctx.stageFlame, sfp = sf ? sf.scale.y : 0;
    ok('stage-burn-after(分离后二级持续推力可见)', !!sf && sfp > 0.5,
      `t≈${(T.STAGE_SEP + 4).toFixed(0)}s 时二级尾焰 scaleY=${sfp.toFixed(2)}（阈值 >0.5；只闪一下就归零＝上面级无火滑行）`);
    // v88：镜头必须全程把箭体框在画面里。加了水平航程之后，跟拍中心只跟到 downrange 的 0.85 倍，
    // t≈70s 箭体就跑到画框外（取证图右下角只剩一个尖）。把世界坐标投影到 NDC 就能机器化抓住"跟丢"。
    const out = [];
    if (seek) {
      for (const tp of [T.TOWER_CLEAR + 4, T.BOOSTER_SEP + 2, T.FAIRING_SEP + 2, T.STAGE_SEP + 8, T.CRAFT_SEP + 3]) {
        seek(tp); await sleep(750); ctx.renderer.render(ctx.scene, ctx.camera);
        const v = new THREE.Vector3(); rocketGroup.getWorldPosition(v); v.y += 2 * Dd; v.project(ctx.camera);
        if (!(Math.abs(v.x) < 0.8 && Math.abs(v.y) < 0.8)) out.push(`t=${tp}s→(${v.x.toFixed(2)},${v.y.toFixed(2)})`);
      }
    }
    ok('camera-tracks-rocket(飞行中箭体不跑出画面)', !!seek && out.length === 0,
      `五个节点抽测箭体 NDC 偏移${out.length ? ' · 出画：' + out.join('；') : '：全部 |x|,|y| < 0.8'}`);
    // v91：补飞船分离的判据——v90 加了节点却没加断言，"有名字没画面"正是 D-29 立的纪律要拦的事。
    // 此时已 seek 到飞船分离之后：量载荷与箭体的世界间距，顺便确认位移有限（NaN 会让整块被剔除）。
    rocketGroup.getWorldPosition(rv);
    const pv = ctx.payload ? wp(ctx.payload) : null;
    const gCraft = pv && finite(pv) ? rv.distanceTo(pv) : NaN;
    ok('craft-sep-visible(飞船真的脱离上面级)', !!seek && !!ctx.payload && finite(pv) && gCraft >= 0.8 * Dd,
      `分离后载荷与箭体相距 ${Number.isFinite(gCraft) ? gCraft.toFixed(2) : 'NaN'}·D（阈值 ≥0.8）；沿轴轻推、不自旋`);
    // v92：用户明确要求"倒计时从 10 开始倒数"。秒数本身是 ASSUMPTION，但"从几开始"是产品要求，
    // 必须能机器判：把时钟拨到流程刚开始，直接读 HUD 的倒计时数字。
    if (seek) { seek(0.2); await sleep(300); }
    const cdTxt = (document.getElementById('countdown') || {}).textContent || '';
    ok('countdown-from-10(倒计时从 T-10 起倒数)', cdTxt === '10' && Math.abs(T.IGNITE - 10) < 1e-6,
      `t=0.2s 时 HUD 读数=${cdTxt}（应为 10）· 点火节点 t=${T.IGNITE}s · 全程 ${T.TOTAL.toFixed(0)}s`); }

  // 12) 复位回到在架状态
  reset(); await sleep(120);
  // CSS 真的加载了吗？出图管线只截 canvas，看不见 HUD，样式失效在取证图里是隐形的（v45 教训）
  { const bs = document.getElementById('btn-ignite');
    let styled = false, detail = 'no #btn-ignite';
    if (bs) { const cs = getComputedStyle(bs);
      styled = cs.borderRadius !== '0px' || cs.backgroundColor !== 'rgba(0, 0, 0, 0)';
      detail = `radius=${cs.borderRadius} bg=${cs.backgroundColor.slice(0, 22)} pos=${bs.getBoundingClientRect().top | 0},${bs.getBoundingClientRect().left | 0}`; }
    ok('css-applied(样式表已生效)', styled, detail); }
  { const wm = document.getElementById('watermark'), sn = document.getElementById('sitenote');
    const hd = document.querySelector('.hud-top');          // v57：标题加了托底，脚注必须让开它（原来只查水印，漏了这块）
    const hit = (a, b) => !!(a && b) && !(a.bottom < b.top || a.top > b.bottom || a.right < b.left || a.left > b.right);
    const A = wm && wm.getBoundingClientRect(), B = sn && sn.getBoundingClientRect(), C = hd && hd.getBoundingClientRect();
    const bad = [['水印/脚注', hit(A, B)], ['标题板/脚注', hit(C, B)]].filter(([, v]) => v).map(([k]) => k);
    ok('hud-no-overlap(HUD 板块互不重叠)', !bad.length,
      `${bad.length ? '重叠：' + bad.join('、') : '无重叠'} · 水印y=${A ? A.top | 0 : '-'} 脚注y=${B ? B.top | 0 : '-'} 标题板底y=${C ? C.bottom | 0 : '-'}`); }
  ok('reset-onpad', Math.abs(rocketGroup.position.y - padY) < 1e-6 && (!window.__dbg || window.__dbg.launching === false),
    `y=${rocketGroup.position.y.toFixed(3)} (onPad=${padY.toFixed(3)})`);

  // D-22：复位后不得自燃。默认（不带 ?loop）autoDemo 必须为 false；
  // 显式 ?loop=1 时反过来验证"空闲满一个周期会重播一次，且复位瞬间不会立刻再来一发"。
  { const dbg = window.__dbg || {}, wantLoop = new URLSearchParams(location.search).has('loop');
    if (wantLoop) {
      ctx.reset(); await sleep(280);
      const noImmediate = !window.__dbg || window.__dbg.launching === false;
      const idleMs = dbg.idleMs || 60000, waitMs = Math.min(3200, idleMs + 500);
      await sleep(waitMs);
      const replay = !!(window.__dbg && window.__dbg.launching === true);
      ok('auto-loop(显式 loop=1：空闲重播 · 复位后不自燃)', noImmediate && replay,
        `复位瞬间 launching=${noImmediate ? 'false' : 'true(异常)'} · 再等${waitMs}ms launching=${replay ? 'true(已重播)' : 'false(未重播)'} · idleMs=${idleMs}`);
    } else {
      ok('no-auto-loop(默认不循环)', dbg.autoDemo === false,
        `autoDemo=${dbg.autoDemo} · 复位后停在在架态等手动点火；轮播需 ?loop=1 或点「🔁 循环」`);
    } }

  // v94：倒计时读秒的判据不是"听不听得见"——CI 里没有喇叭，软渲染机器上多半也没有中文音色。
  // 要判的是**节奏对不对**：复位后从头真实跑满 10 秒，要求 T-10→T-1 每秒恰好一次、不重不漏。
  // （只数整点变化，所以低帧率不会漏、跨秒抖动也不会重；引擎是 TTS 还是提示音，附在结果里供人核对。）
  { ctx.reset(); await sleep(200); if (ctx.seek) ctx.seek(0);
    await sleep(10600);
    const d2 = window.__dbg || {}, sq = d2.spoken || [];
    const dup = sq.filter((v, i) => sq.indexOf(v) !== i);
    const miss = []; for (let n = 10; n >= 1; n--) if (!sq.includes(n)) miss.push(n);
    ok('countdown-voice(倒计时逐秒播报不重不漏)', sq.length === 10 && !dup.length && !miss.length,
      `真实播放 10s：播报 ${sq.length} 次 [${sq.join(',')}] · 重复 ${dup.length ? dup.join(',') : '无'} · 缺失 ${miss.length ? miss.join(',') : '无'} · 引擎=${d2.voice || 'none'}`);
    // v95：oMLX 人声通道单独判。规则是"要么真能用，要么明确不可用"——
    // 纯静态服务（无 /tts）或反代压根没起，属于未接配置，不算故障；
    // 但反代在、上游/密钥坏了（5xx）就是缺陷，必须红。
    let ttsProbe = 'fail';
    try { const r = await fetch('/tts?n=10');
      ttsProbe = r.ok ? (r.headers.get('X-TTS-Source') || 'live') : ('http' + r.status); } catch (e) { ttsProbe = 'fail'; }
    let primed = -1;
    if (ctx.primeVoice) { try { primed = await ctx.primeVoice(); } catch (e) { primed = -1; } }
    const ttsReady = ttsProbe === 'live' || ttsProbe === 'cache';
    const noProxy = ttsProbe === 'http404' || ttsProbe === 'fail';
    // v97：**无声回归的闸门**。上一轮 40/40 却听不见声音，根因是读秒接在 master 上，而 setRumble()
    // 在倒计时期间把 master.gain 钉成 0——"播了"不等于"听得见"。所以这里量实际总线：
    // 每条播报都必须落在独立读秒总线（@voice / @system），且该总线电平非 0、ctx 没被关。
    // 静默自检里没点音效，所以再主动走一次真实播报路径（previewVoice），拿它命中的总线做判定。
    const pv = ctx.previewVoice ? ctx.previewVoice() : 'n/a';
    await sleep(150);                                    // __dbg 每帧刷新：等一帧再读总线状态，否则拿到的是建 ctx 之前的旧快照
    { const via = (window.__dbg || {}).spokenVia || d2.spokenVia || [], gg = (window.__dbg || {}).gain || {};
      const badBus = via.filter((v) => /@master$/.test(v)).concat(/@master$/.test(pv) ? [pv] : []);
      const cnd = { n: via.length, bad: badBus.length, v: (gg.voice || 0) > 0.5, ctx: gg.ctx !== 'none', pv: /@(voice|system)$/.test(pv) };
      ok('voice-audible(读秒落在开着的输出总线，不被轰鸣电平静音)',
        cnd.n === 10 && !cnd.bad && cnd.v && cnd.ctx && cnd.pv,
        `判据 ${JSON.stringify(cnd)} · 真实播报命中=${pv} · 路径 [${[...new Set(via)].join(',') || '无'}] · 读秒总线 gain=${gg.voice} · AudioContext=${gg.ctx}（对照：轰鸣总线 master gain=${gg.master}，倒计时期间≈0，挂那里必静音）`); }
    ok('tts-channel(oMLX 读秒人声：可用或明确降级)', ttsReady || noProxy,
      `GET /tts?n=10 → ${ttsProbe} · 预取解码就绪 ${primed < 0 ? '未启用' : primed + '/10'} 条 · 当前引擎=${(window.__dbg || {}).voice || 'none'}`); }

  // —— v101：中国元素涂装。画歪国旗比不画更糟，所以星位按国标逐条复算，而不是"看着像"。 ——
  { const st = flagStars(), U = FLAG_UNITS_X, V = FLAG_UNITS_Y;
    const bigOK = st.big.x === 5 && st.big.y === 5 && st.big.r === 3;
    const wantXY = [[10, 2], [12, 4], [12, 7], [10, 9]];
    const posOK = st.small.length === 4 && st.small.every((v, i) => v.x === wantXY[i][0] && v.y === wantXY[i][1] && v.r === 1);
    // 每颗小星必须"有一个角尖正对大星中心"：即 rot == atan2(大星-小星)。偏差 >1° 判失败。
    const angErr = st.small.map((v) => Math.abs(((v.rot - Math.atan2(st.big.y - v.y, st.big.x - v.x) + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * 180 / Math.PI);
    const aimOK = angErr.every((e) => e < 1);
    const ratioOK = Math.abs(U / V - 1.5) < 1e-9 && Math.abs(st.big.r * 2 / V - 0.3) < 1e-9 && Math.abs(st.small[0].r * 2 / V - 0.1) < 1e-9;
    ok('flag-standard(五星红旗星位符合《国旗制法说明》)', bigOK && posOK && aimOK && ratioOK,
      `大星(5,5)r=3 ${bigOK ? '✓' : '✗'} · 四小星位/半径 ${posOK ? '✓' : '✗'} · 角尖对大星最大偏差 ${Math.max(...angErr).toFixed(2)}° · 长高比 ${U}:${V}=1.5、大星径=旗高3/10、小星径=1/10 ${ratioOK ? '✓' : '✗'}`); }
  // ?nomarks=1 是合规关闭位。两条几何判据只在**开启态**有意义；关闭态改判"降级形态自洽"
  // （贴花确实不存在、占位色带在），这样两态都能抓到东西，而不是把关闭态误判成缺陷、也不是空断言恒绿。
  const marksOff = new URLSearchParams(location.search).has('nomarks');
  // 标识朝向：默认机位在 +X（sideStd pos[31,8.5,0]），贴花弧心必须落在 u=0.25（实测 u=0.25→+X）。
  // 旧版弧心 0.5＝-Z，标识一直背着主相机——画了但观众看不到，等于没画。
  { const mk = rocketGroup.getObjectByName('markings'), mks = ctx.stageOne && ctx.stageOne.getObjectByName('markingsStage1');
    // 朝向与跨度看 userData.rows：mesh 覆盖整圆柱，只有 CU±arcU/2 那段显示内容，
    // 所以 uv min/max 量不出朝向（窗外也采样透明区）——CU 才是"朝哪面"的真值。
    const rows = (mk && mk.userData.rows) || [];
    const r2s = (mks && mks.userData.rows) || [];
    const cuOK = rows.length > 0 && !!mks && Math.abs(mk.userData.centerU - 0.25) < 1e-6 && Math.abs(mks.userData.centerU - 0.25) < 1e-6;
    const wrapOK = [...rows, ...r2s].every((r) => r.arcU <= 0.425);
    // v114：国旗改挂在**整流罩 +X 半壳自身 UV**（烘进壳，不再单独占一次 draw call）。
    //   于是曲面比例、朝向、随壳脱落的判据全部迁到 fairingPlusX.userData.flagOnFairing。
    const fH = ctx.fairingHalves && ctx.fairingHalves[0];
    const fm = fH && fH.userData.flagOnFairing;
    const flagShapeOK = !!fm && Math.abs(fm.ratio - 1.5) < 0.06;
    const flagFaceOK = !!fm && fm.nVerts > 8 && fm.dirX > 0.55 && Math.abs(fm.dirZ) < 0.12;   // 窗口内确有顶点，且面法向≈+X（正对主相机）
    const flagHostOK = !!fm && fH.parent && /fairing/i.test(fH.name);
    const offPass = marksOff && !mk && !mks && !!rocketGroup.getObjectByName('markPlaceholder');
    ok('markings-facing(中国元素朝正面机位、比例正确、随宿主分组)',
      marksOff ? offPass : (!!mk && !!mks && cuOK && wrapOK && flagShapeOK && flagFaceOK && flagHostOK),
      marksOff ? '关闭态：贴花不存在 + 占位色带在，几何判据不适用'
        : `弧心 u=${mk.userData.centerU}（0.25=+X，实测 u=0.25→(1,0)）· 芯级 ${rows.length} 条 / 一级 ${r2s.length} 条 · 最大弧跨 ${Math.max(...rows.map((r) => r.arcU)).toFixed(2)}（≤0.42 防绕箭）· 国旗烘于整流罩 +X 半壳（u∈[${fm ? fm.uMin : '-'}..${fm ? fm.uMax : '-'}]，避开 ±X 切缝）· 曲面比例 ${fm ? fm.ratio.toFixed(2) : '-'}:1（目标 1.50）· 国旗窗口 ${fm ? fm.nVerts : '-'} 顶点、平均法向 (${fm ? fm.dirX.toFixed(2) : '-'},${fm ? fm.dirZ.toFixed(2) : '-'})（窄弧居中→应 x≈1、z≈0）· 一级贴花已挂 stageOne`); }
  // v107：在架可见性。+X 正面看出去，芯级侧面在助推器顶端（y≈4.94·D）以下被两枚助推器夹住，
  // 只剩 |z|<0.15·D 的窄缝——标识若放低了，在架时根本看不见（v106 看图才发现）。
  // 规则：挂 root 的芯级标识，整条都必须在助推器顶端之上；挂 stageOne 的允许在下方（分离后露出）。
  { const mk = rocketGroup.getObjectByName('markings');
    const rows = (mk && mk.userData.rows) || [];
    const bt = 4.94 * ctx.D;                                   // 助推器顶端（tailY + bodyH）
    const low = rows.filter((r) => r.y - r.h / 2 < bt);
    ok('marks-unobstructed(在架时芯级标识不被助推器遮挡)',
      marksOff ? (!mk && !!rocketGroup.getObjectByName('markPlaceholder')) : (rows.length >= 2 && !low.length),
      marksOff ? '关闭态：无贴花，改判占位色带自洽'
        : `助推器顶 y=${bt.toFixed(2)}·D · 芯级标识最低下缘 ${Math.min(...rows.map((r) => r.y - r.h / 2)).toFixed(2)} · 被挡 ${low.length} 条${low.length ? '（y=' + low.map((r) => r.y.toFixed(2)).join(',') + '）' : ''} · 一级段标识另置低处，分离后露出`); }

  // v114：整流罩两半的**切缝必须与分离冲量同轴**。旧版 phi0=∓π/2 使两半覆盖 ±Z（切缝在 ±X），
  // 而 sepFairing 给的是 vx=±0.72·D —— 壳朝自己的切缝面挤着弹开，且国旗被劈两半。
  { const hs = ctx.fairingHalves || [];
    const cent = (mesh) => { const p = mesh.geometry.attributes.position; let x = 0, z = 0;
      for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getZ(i)); if (r > 1e-6) { x += p.getX(i) / r; z += p.getZ(i) / r; } }
      return { x: +(x / p.count).toFixed(3), z: +(z / p.count).toFixed(3) }; };
    const c0 = hs[0] ? cent(hs[0]) : null, c1 = hs[1] ? cent(hs[1]) : null;
    // 冲量方向从 main.js 的 sepFairing 取：第 0 半 vx>0（+X），故其质心应在 +X
    // 阈值来自几何而非拍脑袋：半圆柱的单位方位向量均值 = 2/π ≈ 0.637（不是 1）。
    //   判据只需区分"轴向对不对"：正确 → (±0.62, ≈0)；写反 → (≈0, ±0.62)。
    const HALF = 2 / Math.PI;
    const okAx = !!c0 && !!c1 && c0.x > HALF * 0.8 && Math.abs(c0.z) < 0.12 && c1.x < -HALF * 0.8 && Math.abs(c1.z) < 0.12;
    ok('fairing-halves-axis(整流罩两半朝 ±X，切缝在 ±Z，与分离冲量同轴)', okAx,
      hs.length === 2 ? `+X 半质心方位 (${c0.x},${c0.z}) · −X 半 (${c1.x},${c1.z})（半壳理论值 (±${HALF.toFixed(3)},0)；轴向写反时为 (0,±${HALF.toFixed(3)})）· 冲量 vx=±0.72·D` : `半壳数=${hs.length}`); }

  { const ph = rocketGroup.getObjectByName('markPlaceholder');
    // ?nomarks=1 是合规关闭位：那一态下应当**反过来**——占位块在、真实标识不在。
    // 写成"看当前 URL 期望什么"，两种态都能判，而不是把关闭态误判成缺陷。
    const wantOff = new URLSearchParams(location.search).has('nomarks');
    const hasReal = !!rocketGroup.getObjectByName('markings');
    const pass = wantOff ? (!!ph && !hasReal) : (!ph && hasReal);
    ok('marks-toggle(默认渲染真实标识；?nomarks=1 回到占位块)', pass,
      `${wantOff ? '关闭态' : '默认态'}：占位块=${ph ? '在' : '无'} · markings=${hasReal ? '有' : '无'} → ${pass ? '符合预期' : '不符'}`); }

  // 最后一道闸：整轮飞行（含 seek 到分离段）之后，页面不该出现过任何异常
  { const fe = window.__dbg && window.__dbg.frameErr;
    ok('no-frame-error(全程无异常)', !uncaught && !fe,
      uncaught ? 'window error: ' + uncaught : (fe ? '帧内异常: ' + fe : '飞行全程无 error 事件、无帧内抛错'));
    removeEventListener('error', onErr); removeEventListener('unhandledrejection', onErr); }

  const pass = R.filter((r) => r.name.startsWith('PASS')).length;
  const text = `LM10B selftest ${pass}/${R.length}  (title=${document.title})\n` + R.map((r) => `${r.name} | ${r.detail}`).join('\n') + '\n';
  console.log(text);
  document.title = `LM10B:selftest ${pass}/${R.length}`;
  try { await fetch('/save?name=selftest.txt', { method: 'POST', body: text }); } catch (_) { /* 无 shot_server 时忽略 */ }
  try {
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/jpeg', 0.85);
    await fetch('/save?name=selftest_view.jpg', { method: 'POST', body: url });
  } catch (_) { /* ignore */ }
  return text;
}


/** ?shot=overview%2BsideStd%2Biginition —— 逐机位出图并回传 shots/shot_<name>.jpg（多修饰符用 %2B） */
export async function runShotList(ctx, names) {
  const { renderer, camera, controls, rocketGroup, VIEWS, flyTo, ignite, reset } = ctx;
  const sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
  const scene = rocketGroup.parent;
  for (const name of names) {
    if (name === 'ignition' || name === 'climb') {                  // 离架瞬间 / 爬升拖尾
      reset(); await sleep2(400); ignite();
      // ignition：卡在离架后、镜头跟随前（约 T+0.6s），箭尾与尾焰不被抬高的机位挡住
      await sleep2(name === 'ignition' ? 4300 : 10500);
    } else if (name === 'boosterSep' || name === 'fairingSep' || name === 'stageSep') {   // 分离瞬间取证
      reset(); await sleep2(400); ignite();
      // 墙上时钟驱动：等真实秒数到该事件之后 ~1.5s（SwiftShader 下同样准确）
      await sleep2({ boosterSep: 31500, fairingSep: 49500, stageSep: 63500 }[name]);
    } else if (VIEWS[name]) {
      flyTo(VIEWS[name], 320);
      // __dbg.tweenActive 每帧才刷新，低帧率下可能读到上一帧的 false → 先等补间真正开始，再等它结束并核对到位
      const want = VIEWS[name].pos.map((v) => v * ctx.D);
      const t0 = performance.now(); let started = false, err = Infinity;
      while (performance.now() - t0 < 6000) {
        await sleep2(140); controls.update();
        if (window.__dbg && window.__dbg.tweenActive) started = true;
        err = Math.hypot(want[0] - camera.position.x, want[1] - camera.position.y, want[2] - camera.position.z);
        if (started && !(window.__dbg && window.__dbg.tweenActive) && err < 0.6 * ctx.D) break;
        if (!started && performance.now() - t0 > 1800) break;
      }
      document.title = `LM10B:${name} err=${err.toFixed(2)}`;
    } else {      // 机位名不认识也必须留痕，不能静默 continue（'+' 被解成空格就是这么把整串出图请求吞掉的）
      document.title = `LM10B:shotskip ${name}`.slice(0, 62);
      try { await fetch('/save?name=diag_shot.txt', { method: 'POST', body: `${name}\tunknown-view\n` }); } catch (_) {}
      continue;
    }
    // C1：出图前强制一次同步刷新 + 空数据重试，避免个别帧拿到空缓冲导致该图未落盘
    controls.update(); renderer.render(scene, camera); await sleep2(60); renderer.render(scene, camera);
    let why = '';
    for (let tryN = 0; tryN < 2; tryN++) {
      let url = '';
      try { url = renderer.domElement.toDataURL('image/jpeg', 0.9); } catch (e) { why = 'toDataURL:' + e.message; }
      if (url.startsWith('data:image/jpeg;base64,') && url.length > 200) {   // 不能用体积阈值：仰视几乎全是天空，合法画面也可能压得极小
        try { await fetch('/save?name=shot_' + name + '.jpg', { method: 'POST', body: url }); why = 'ok'; break; }
        catch (e) { why = 'fetch:' + e.message; }
      } else if (!why) { why = 'empty-dataurl len=' + url.length; }
      await sleep2(120); renderer.render(scene, camera);          // 重试前再渲染一次
    }
    if (why !== 'ok') {                                          // 失败必须留下痕迹，否则漏帧无法归因（v54 教训）
      document.title = `LM10B:shotfail ${name} ${why}`.slice(0, 62);
      try { await fetch('/save?name=diag_shot.txt', { method: 'POST', body: `${name}\t${why}\n` }); } catch (_) {}
    }
    await sleep2(150);
  }
  document.title = `LM10B:shot done ${names.length}`;
  return names;
}
