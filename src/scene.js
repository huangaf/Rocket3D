// src/scene.js —— 天穹、地面分层、光照（层间距 ≥0.2·D 且边界互不交叠 → 无 z-fighting）
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { D, H, Y_GROUND, Y_SEA, Y_PIER, GROUND_R, MAX_W } from './config/model-spec.js?v=118';
import { latticeGeos } from './launcher.js?v=118';   // 复用参数化桁架（launcher 不反向依赖 scene，无循环）

const C = {
  skyTop: [0.32, 0.52, 0.80], skyHorizon: [0.76, 0.85, 0.93],
  ground: 0xa8a496, apron: 0xb3ada0, pier: 0xc4c0b6, sea: 0x2c6f9e, palm: 0x3f5a3a,
};

export function buildScene(scene, { quality = 'auto' } = {}) {
  const low = quality === 'low';
  // —— 天穹：顶点色渐变球（不用自定义 shader，规避 WebGL2 粒子/着色器兼容坑）——
  const R = 900 * D;
  const skyGeo = new THREE.SphereGeometry(R, low ? 14 : 22, low ? 10 : 14);
  const pos = skyGeo.attributes.position, col = new Float32Array(pos.count * 3);
  const top = new THREE.Color(...C.skyTop), hor = new THREE.Color(...C.skyHorizon);
  for (let i = 0; i < pos.count; i++) {
    const k = Math.max(0, Math.min(1, (pos.getY(i) / R) * 2.2));
    const c = hor.clone().lerp(top, k);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
  sky.material.fog = false;                 // 天穹不参与雾，否则整片天空会被雾染成一块平色
  sky.name = 'sky'; scene.add(sky);

  // —— 大气透视（v57）：远处陆域边缘、海面和林地剪影折进地平线色，
  //    去掉"绿色饼干漂在墨水上"的观感；近处工位（<200·D）不受影响。
  // v92：流程扩到 120s 后，末段箭体离发射点斜距约 705·D——原来的远界 720·D 会让箭在
  // 「爬升淡出」节点之前就整块融进雾里，观感变成"消失在半路"而不是"淡出"。远界抬到 900·D，
  // 末段保留约八成雾感（该融的还是融），但淡出那一刻箭体仍在画面里。
  scene.fog = new THREE.Fog(0xc6d7e8, 200 * D, 900 * D);

  // —— 海面：仅在陆地盘半径之外可见（半径与高度都不与地面同值）——
  const sea = new THREE.Mesh(new THREE.CircleGeometry(1600 * D, 48),
    new THREE.MeshStandardMaterial({ color: C.sea, roughness: 0.22, metalness: 0.18 }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = Y_SEA * D; sea.name = 'sea'; scene.add(sea);

  // —— 发射区地坪三层合并为单 mesh（顶点色区分；半径与高度均不同，无共面 z-fighting）——
  const disc = (geo, yMeters, hex) => {
    geo.rotateX(-Math.PI / 2); geo.translate(0, yMeters * D, 0);
    const c = new THREE.Color(hex), n2 = geo.attributes.position.count, arr = new Float32Array(n2 * 3);
    for (let i = 0; i < n2; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3)); return geo;
  };
  const tintV = (geo, hex) => {                      // 竖向构筑物的顶点色（disc 只处理水平盘）
    const c = new THREE.Color(hex), n2 = geo.attributes.position.count, arr = new Float32Array(n2 * 3);
    for (let i = 0; i < n2; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3)); return geo;
  };

  // —— 园区环境（D-20：P-17 未提供 → **示意布局**，依据 img/5 远景观感，非实测平面）——
  // 全部并入 ground 单 mesh（顶点色区分），园区细节零 draw call 成本。
  const site = [];
  { // 总装厂房（工位侧后方；img/5 右侧可见大型建筑轮廓）
    const fx0 = MAX_W * 5.8, fz0 = -MAX_W * 3.2;                 // 推到远景：总装厂房体量巨大，但离工位很远
    const fac = new THREE.BoxGeometry(12 * D, 6.4 * D, 7.2 * D); fac.translate(fx0, Y_GROUND + 3.2 * D, fz0); site.push(tintV(fac, 0xd9d7d1));
    const rf = new THREE.BoxGeometry(12.6 * D, 0.5 * D, 7.8 * D); rf.translate(fx0, Y_GROUND + 6.65 * D, fz0); site.push(tintV(rf, 0x9ea2a5));
    for (let i = -2; i <= 2; i++) {                    // 立面竖向分格（暗示体量，不做门窗细节）
      const b = new THREE.BoxGeometry(0.45 * D, 5.6 * D, 0.2 * D); b.translate(fx0 + i * 2.4 * D, Y_GROUND + 2.8 * D, fz0 + 3.65 * D); site.push(tintV(b, 0xb9bcc0));
    }
  }
  { // 转运桥 / 管廊（白色高架长廊，由厂房方向伸向工位；img/5 右侧可见长桥状结构）
    const z0 = -MAX_W * 1.5, y0 = Y_GROUND + 2.4 * D;
    const deckG = new THREE.BoxGeometry(26 * D, 0.4 * D, 1.5 * D); deckG.translate(MAX_W * 2.6, y0, z0); site.push(tintV(deckG, 0xe6e4de));
    // 桥墩必须铺满桥面跨度：原来只垫了正 X 半段，桥面另一端悬空伸出六倍直径（v57 看图修）；
    // v60 再补一墩——最后一墩到桥面端头还差 4.2·D，远看仍像跳板
    for (let i = 0; i <= 8; i++) {
      const py = Y_GROUND + 1.2 * D, px = -MAX_W * 1.7 + i * 3.1 * D;
      const pierG = new THREE.BoxGeometry(0.55 * D, 2.4 * D, 0.55 * D); pierG.translate(px, py, z0); site.push(tintV(pierG, 0xc3c1bb));
    }
  }
  { // 园区道路（浅灰带：工位 → 厂房方向；略高于地坪避免共面闪烁）
    const r1 = new THREE.BoxGeometry(1.4 * D, 0.12 * D, 24 * D); r1.translate(MAX_W * 2.6, Y_GROUND + 0.16 * D, -MAX_W * 0.9); site.push(tintV(r1, 0x8f8d87));
    const r2 = new THREE.BoxGeometry(18 * D, 0.12 * D, 1.4 * D); r2.translate(MAX_W * 3.6, Y_GROUND + 0.16 * D, -MAX_W * 1.9); site.push(tintV(r2, 0x8f8d87));
  }
  // 远处的两根通信桅杆：v57 从"单根圆管"改成锥形格构（细圆管在画面里像插在地上的钓鱼竿）；
  // 位置再往外推，避免与避雷塔、蓝塔在常见机位上叠成"三根一样的塔"。
  for (const [mx, mz] of [[-MAX_W * 5.6, -MAX_W * 4.4], [MAX_W * 5.2, MAX_W * 3.8]]) {
    latticeGeos({ w: 0.95 * D, d: 0.95 * D, h: H * 0.78 * D, levels: 10, barR: 0.032 * D, taper: 0.4 })
      .forEach((geo) => { geo.translate(mx, Y_GROUND, mz); site.push(tintV(geo, 0xa9adb1)); });
  }
  { // 厂房挑檐与侧门：一块纯灰立方读起来像水泥墩，加檐口和深色门洞后可辨识为工业厂房
    const fx0 = MAX_W * 5.8, fz0 = -MAX_W * 3.2;   // 与上方厂房主体同源常量（各自块级作用域，改动需同步）
    const eave = new THREE.BoxGeometry(13.4 * D, 0.35 * D, 8.2 * D); eave.translate(fx0 + 0.7 * D, Y_GROUND + 6.45 * D, fz0); site.push(tintV(eave, 0xa7aaad));
    const door = new THREE.BoxGeometry(0.2 * D, 3.4 * D, 2.6 * D); door.translate(fx0 - 5.35 * D, Y_GROUND + 1.7 * D, fz0 + 1.2 * D); site.push(tintV(door, 0x6f7378));
    const door2 = new THREE.BoxGeometry(0.2 * D, 3.4 * D, 2.6 * D); door2.translate(fx0 - 5.35 * D, Y_GROUND + 1.7 * D, fz0 - 1.6 * D); site.push(tintV(door2, 0x6f7378));
  }
  for (const [ox, oz, w, d] of [[2.6, 3.4, 3.2, 2.0], [-2.8, 4.2, 2.6, 1.6], [0.4, -3.8, 4.0, 2.2]]) {   // 工位周边作业区铺装（深色地块，破掉整片浅灰）
    const pad = new THREE.BoxGeometry(w * D, 0.1 * D, d * D); pad.translate(ox * D, Y_GROUND + 0.02, oz * MAX_W * 0.9); site.push(tintV(pad, 0x96928a));
  }
  for (const oz of [-0.55 * D, 0.55 * D]) {                    // 工位行车轨道：补上"活动发射平台"的叙事
    // 长度收到 46·D：原来铺到 117·D，灰色盘缩小后这两条线会一路穿过椰林，像地上拉了根丝
    const rail = new THREE.BoxGeometry(0.12 * D, 0.1 * D, 46 * D);
    rail.translate(oz, Y_GROUND + 0.03 * D, 16 * D); site.push(tintV(rail, 0x8b8a83));
  }

  // 地面 mesh 的合并挪到植被块之后：灌木与草斑要跟这些盘片并进同一个静态 mesh（零额外 draw call）
  // （见下方 "植被" 块末尾的 const ground = ...）

  // —— 植被（v67）：文昌是滨海椰林，不是松林 ——
  // 原来 240 个六面锥体、且只撒在 r ≥ 0.82·GROUND_R（≈106·D）以外：常见机位里中景整片空白，
  // 远处只剩一排绿色尖钉。现在两层：
  //   · 椰子树 InstancedMesh（仍 1 次 draw call）：弯杆 + 6 片外伸叶片，顶点色烘进几何，
  //     逐实例缩放/倾斜/色差；从 r ≈ 24·D（≈百米级）就开始成带，中景立刻有绿。
  //   · 低矮灌木丛**并进地面静态 mesh**（顶点色）→ 零 draw call，专门补中景与路边。
  // 分布用"簇"而不是均匀随机（真实椰林是一片一片的），并且工位净空圈内一律不种。
  // 随机数走定值种子 LCG：取证图可复现，自检不会每次量到不同密度。
  const rnd = (() => { let x = 20261113; return () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); })();
  const shrubGeos = [];                            // 灌木并入 ground，随 site 一起合并
  let shrubTotal = 0;                              // 供自检断言读取（ground.userData.shrubCount）
  const palmSpots = [];                            // 记位置，稍后给近处椰树铺"假投影"（不占阴影贴图）
  const R_CLEAR = 24 * D;                          // 工位净空半径：圈内不种任何树（消防/弹道落区）
  const blocked = (x, z) => {
    if (Math.hypot(x, z) < R_CLEAR) return true;                                  // 工位净空
    if (Math.abs(z + MAX_W * 1.5) < 2.2 * D && x > -MAX_W * 2.0) return true;   // 转运桥走廊
    if (x > MAX_W * 4.0 && x < MAX_W * 7.6 && Math.abs(z + MAX_W * 3.2) < 5.0 * D) return true;   // 总装厂房占地
    for (const [mx, mz] of [[-MAX_W * 5.6, -MAX_W * 4.4], [MAX_W * 5.2, MAX_W * 3.8]]) {         // 两根桅杆脚下
      if (Math.hypot(x - mx, z - mz) < 4.0 * D) return true;
    }
    return false;
  };

  // 椰树单体几何：原点在地面，向上生长；叶片薄而外伸，远看才有"棕榈剪影"而不是圆锥
  function palmGeo() {
    const parts = [];
    // v81：树干改成**三段同心、单调渐细、渐进弯曲**。两节方案就算咬住了也还"像两根管子"：
    // ① 交界处的球形节疤会鼓成一个包；② 更要命的是上段底径(0.125)比下段顶径(0.115)还粗，
    // 半径不单调递减，肉眼直接读成"接上去的一截"。现在每段的底面圆心就等于上一段的顶面圆心
    // （同心对接，不是偏心搭接），半径沿高度单调变小、倾角逐段加大一档——折线近似椰树那条连续弧线。
    const segs = [
      { r0: 0.175, r1: 0.148, len: 2.2, lean: 0.05 },
      { r0: 0.148, r1: 0.122, len: 2.0, lean: 0.12 },
      { r0: 0.122, r1: 0.090, len: 1.8, lean: 0.20 },
    ];
    let ax = 0, ay = 0;                                   // 当前段底面圆心；首段在原点，树从地面长起
    let seamMax = 0;                                      // 构造自检：相邻段圆心对位的最大偏差
    const YUP = new THREE.Vector3(0, 1, 0);
    segs.forEach((sg, si) => {
      // heightSegments=4：纵向细分。除了让折线更接近连续弧线，更是为了让自检能"逐层"采样——
      // 默认每段只有顶/底两圈顶点，纵向根本分不出层，任何连续性判据都测不到东西（会假绿）。
      // 符号纪律（v85 的真凶）：rotateZ(+θ) 把 +Y 轴转向 **−X**，而当时圆心按 +sin 累加，
      // 于是"下一段的底面圆心"被放到上一段顶面的另一侧，水平差 = 2·len·sinθ（0.22/0.40·D）——
      // 三段反而错开成几节。现在轴向、半轴位移、顶心推进全部由同一个四元数算出来，不给手滑留位置。
      const q = new THREE.Quaternion().setFromAxisAngle(YUP, -sg.lean);          // 轴转向 +X
      const dir = YUP.clone().applyQuaternion(q).multiplyScalar(sg.len * D);     // 本段"底→顶"向量
      const g = new THREE.CylinderGeometry(sg.r1 * D, sg.r0 * D, sg.len * D, 6, 4);
      g.applyQuaternion(q);
      g.translate(ax + dir.x / 2, ay + dir.y / 2, 0);                            // 中心 = 底心 + 半轴
      parts.push(tintV(g, [0x8f7a5c, 0x92805f, 0x968464][si]));                 // 只提亮度、不换色相：色差会被读成断开
      const nx = ax + dir.x, ny = ay + dir.y;                                    // 本段顶面圆心
      if (si + 1 < segs.length) seamMax = Math.max(seamMax, Math.abs(ny - (ay + sg.len * D)));  // 与"正上方法向"比对，抓轴向算反
      ax = nx; ay = ny;                                                          // 下一段底心 = 本段顶心（同心）
    });
    if (typeof window !== 'undefined') {
      window.__dbg = window.__dbg || {};
      window.__dbg.trunkSeam = +seamMax.toFixed(4);   // >0.02·D 说明某段的轴向/圆心推进不一致
    }
    const topX = ax, topY = ay;                          // 树梢中心：叶片与椰串挂在这里，不再另写一套坐标
    const cx = topX - 0.04 * D, cy = topY + 0.09 * D;
    for (let i = 0; i < 7; i++) {
      const lf = new THREE.ConeGeometry(0.15 * D, 2.9 * D, 3);
      lf.scale(1, 1, 0.24);                        // 压薄成叶片
      lf.rotateZ(1.76);                            // 接近水平并微微下垂：椰叶是撑开的伞，不是朝天叉子
      lf.rotateY((i / 7) * Math.PI * 2 + rnd() * 0.5);
      lf.translate(cx, cy - 0.12 * D, 0);
      // 叶色比陆域那层深绿（0x4d6a48）亮一档：同色就等于没种树
      parts.push(tintV(lf, i % 2 ? 0x76a259 : 0x5e8a45));
    }
    const nb = new THREE.SphereGeometry(0.13 * D, 6, 4); nb.translate(cx - 0.09 * D, cy - 0.22 * D, 0.07 * D);   // 椰串跟着树干一起收细，否则椰子比树干还粗
    parts.push(tintV(nb, 0x6b5a3f));               // 椰串：给树冠一点体量，别只剩放射线
    return mergeGeometries(parts);
  }

  const NP = low ? 150 : 260;
  const palms = new THREE.InstancedMesh(palmGeo(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), NP);
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pos = new THREE.Vector3();
    const eul = new THREE.Euler();
    // 簇心分三圈。树要长在**绿地上**：灰色工位盘到 44·D、高架挑台外缘约 60·D，
    // 所以近圈从 62·D 起（再往里就是水泥地，椰树长在台地上是硬伤）。
    const groves = [];
    for (let i = 0; i < 9; i++) {                    // 近圈：工位外围第一排椰林，画面中景主力
      const a = (i / 9) * Math.PI * 2 + rnd() * 0.5;
      groves.push({ a, r: (62 + rnd() * 30) * D, spread: (5 + rnd() * 7) * D, w: 1.4 + rnd() });
    }
    for (let i = 0; i < 14; i++) {                   // 中圈：疏密不均，避免均匀环
      const a = rnd() * Math.PI * 2;
      groves.push({ a, r: (92 + Math.pow(rnd(), 0.7) * 50) * D, spread: (5 + rnd() * 10) * D, w: 0.7 + rnd() });
    }
    for (let i = 0; i < 10; i++) {                 // 岸线带
      const a = (i / 10) * Math.PI * 2 + rnd() * 0.4;
      groves.push({ a, r: (GROUND_R - 16 + rnd() * 8) * D, spread: 7 * D, w: 1.0 });
    }
    const totW = groves.reduce((acc, g) => acc + g.w, 0);
    // **轮转铺株**（而不是把一簇铺完再铺下一簇）：这样实例序列的任意前缀都按比例含每个簇，
    // 低端机降档把 count 截到四成时，留下的是"每个簇稀一点"，而不是"半边场地整簇没树"。
    const wants = groves.map((g) => Math.max(2, Math.round((g.w / totW) * NP)));
    const maxWant = Math.max.apply(null, wants);
    let placed = 0;
    for (let k = 0; k < maxWant && placed < NP; k++) {
      for (let gi = 0; gi < groves.length && placed < NP; gi++) {
        if (k >= wants[gi]) continue;
        const g = groves[gi];
        const gx = Math.cos(g.a) * g.r, gz = Math.sin(g.a) * g.r;
        let x = gx + (rnd() + rnd() - 1) * g.spread, z = gz + (rnd() + rnd() - 1) * g.spread;
        for (let tries = 0; blocked(x, z) && tries < 24; tries++) {     // 撞禁区就在簇内重掷，最多 24 次后放弃这株（防止死循环）
          x = gx + (rnd() + rnd() - 1) * g.spread; z = gz + (rnd() + rnd() - 1) * g.spread;
        }
        if (blocked(x, z)) continue;
        const sc = 0.58 + rnd() * 0.72;              // ≈16~30 m 的椰树（D≈4.8 m）
        s.set(sc, sc * (0.82 + rnd() * 0.5), sc);
        eul.set((rnd() - 0.5) * 0.12, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.12);   // 轻微海风倾斜
        q.setFromEuler(eul); pos.set(x, -0.02 * D, z);
        palms.setMatrixAt(placed, m.compose(pos, q, s));
        palmSpots.push([x, z, sc]);
        placed++;
      }
    }
    palms.count = placed;                            // 被禁区挤掉的实例不要留成"半棵树"
    // InstancedMesh 的视锥剔除只看**单体几何**的包围球（这里 r≈3.2·D，落在原点），
    // 而实例其实散布在半径 ~140·D 的环上：镜头一偏就把整片椰林当成"原点旁一个小球"整体剔掉。
    // 实例群自己算包围球要遍历全部矩阵，这里直接关掉剔除交给 GPU 逐顶点裁剪（单 draw call，代价可忽略）。
    palms.frustumCulled = false;
    palms.instanceMatrix.needsUpdate = true;
  }
  palms.castShadow = false; palms.name = 'palms'; scene.add(palms);

  // —— 灌木/草丛：并入地面静态 mesh（零 draw call），专门填中景与路边 ——
  {
    let shrubN = 0; const target = low ? 90 : 150;
    for (let i = 0; i < target * 3 && shrubN < target; i++) {
      const a = rnd() * Math.PI * 2;
      const r = (46 + rnd() * rnd() * (GROUND_R * 0.95 - 46)) * D;   // 只种绿地：灰色工位盘半径约 44·D，灌木不能长在水泥地里
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (blocked(x, z)) continue;
      const sc = 0.5 + rnd() * 1.2;
      // 用 SphereGeometry（索引化）而不是 Icosahedron：后者是非索引几何，和地面盘片
      // （Circle/Ring/Box 全为索引化）并进同一个 mesh 会让 mergeGeometries 直接返回 null
      const b = new THREE.SphereGeometry(0.9 * D * sc, 7, 4);
      const ys = 0.32 + rnd() * 0.18;
      b.scale(1, ys, 1);
      // 底面贴住陆域表面（绿地在 Y_GROUND−0.06·D）：原来按中心高度摆，球底会悬空几十公分
      b.translate(x, (Y_GROUND - 0.06) * D + 0.9 * D * sc * ys, z);
      shrubGeos.push(tintV(b, [0x5f7a46, 0x516c3d, 0x6b854e][i % 3]));
      shrubN++;
    }
    // 草斑：陆域那层均匀的深绿太"地毯"，压几块深浅不一的椭圆斑才像长期生长出来的地皮
    for (let i = 0; i < 9; i++) {
      const a = rnd() * Math.PI * 2, r = (0.85 + rnd() * 1.9) * GROUND_R * D;
      const p = new THREE.CircleGeometry((7 + rnd() * 11) * D, 20);
      p.scale(1, 0.55 + rnd() * 0.6, 1);
      p.rotateX(-Math.PI / 2); p.translate(Math.cos(a) * r, Y_GROUND + 0.015, Math.sin(a) * r);
      shrubGeos.push(tintV(p, i % 2 ? 0x57713f : 0x46613a));
    }
    // 近处椰树的投影：给 InstancedMesh 逐实例开阴影，等于在软渲染上把 260 株再画一遍；
    // 改成往地面 mesh 里铺压扁的深色椭圆（与塔架影子同一光向），零阴影贴图成本。
    for (const [px, pz, psc] of palmSpots) {
      if (Math.hypot(px, pz) > 78 * D) continue;
      const sh = new THREE.CircleGeometry(1 * D, 12);
      sh.rotateX(-Math.PI / 2);
      sh.scale(2.4 * psc, 1, 0.95 * psc);
      sh.rotateY(-0.54);                                  // 与塔架落影方向保持一致，否则一眼假
      // 树都在绿地（r≥63·D），所以影子要贴在陆域表面 Y_GROUND−0.06 上；原来放在 +0.012（灰色盘标高），
      // 等于让影子浮在草地上方约 35 cm。颜色也比陆域压暗一档，才读得出是影子而不是一块灰斑。
      sh.translate(px + 1.7 * D * psc, Y_GROUND - 0.045, pz + 1.1 * D * psc);
      shrubGeos.push(tintV(sh, 0x3c5535));
    }
    shrubTotal = shrubN;
  }
  // —— 地面静态 mesh：盘片 + 园区建筑 + 灌木草斑，一次合并 → draw call 不随植被数量增长 ——
  const groundGeo = mergeGeometries([
    disc(new THREE.CircleGeometry(GROUND_R * 0.34 * D, 56), Y_GROUND, C.ground),          // A6：灰色只覆盖真正的工位场地（≈170 m 半径），不再是一整块大圆盘——原来铺到 101·D，四周全成了光板水泥地
    disc(new THREE.RingGeometry(GROUND_R * 0.22 * D, GROUND_R * 0.25 * D, 56), Y_GROUND + 0.02, 0xb1ac9f),        // 场地内分区环（行车/作业区分界暗示）
    disc(new THREE.RingGeometry(GROUND_R * 0.31 * D, GROUND_R * 0.34 * D, 56), Y_GROUND + 0.02, 0x9c988b),         // 场地外缘收边，压掉"圆盘亮边"
    // v76 修"树被拦腰截断"：这两片原来用 GROUND_R 的比例当半径（0.30/0.46·GROUND_R ≈ 39/60·D，
    // 折合直径 190/290 m），把整片场地外围抬到 +0.7·D（≈3.4 m）的空中——树、灌木的下半截全被埋进
    // 这块悬浮大平板，中景那层"水泥地"其实就是它。发射台台面真实只有几十米宽：半径收到 5·D（≈24 m），
    // 塔柱脚在 ±2.8·D、回转平台到 ~4.5·D，都还在台面内。
    disc(new THREE.RingGeometry(5 * D, 6.5 * D, 48), Y_PIER + 0.2, C.apron),
    disc(new THREE.CircleGeometry(5 * D, 48), Y_PIER, C.pier),
    disc(new THREE.RingGeometry(GROUND_R * 0.32 * D, GROUND_R * 3.2 * D, 72), Y_GROUND - 0.06, 0x4d6a48),          // 发射场陆域：绿地从工位外围就开始（原来要等到 94·D），海在其外
    disc(new THREE.RingGeometry(GROUND_R * 3.02 * D, GROUND_R * 3.16 * D, 72), Y_GROUND - 0.04, 0xcbb98f),   // 岸滩（林地与海之间的浅色带）
    ...site, ...shrubGeos,
  ]);
  // mergeGeometries 失败返回 null（属性不兼容：索引/非索引混用、缺 color）。这种失败必须吵出来，
  // 否则地面整块静默消失，而断言只量 draw call/三角面，照样全绿。
  if (!groundGeo) { console.error('ground merge 失败：静态件属性不兼容（检查索引与 color 属性）'); document.title = 'LM10B:ERR ground-merge'; }
  const ground = new THREE.Mesh(groundGeo || new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  ground.receiveShadow = true; ground.name = 'ground'; scene.add(ground);
  ground.userData.shrubCount = shrubTotal; ground.userData.palmCount = palms.count;

  // A7（v51 重做）：低面数椭球在任何角度都读成"地上的白斑"，改成**带径向渐变 alpha 的软片**。
  // 软边让轮廓消失；放在箭高之上且远离中心，地面视角抬头可见，俯视时只是柔和淡痕。
  const nc = low ? 9 : 16;
  function cloudSprite() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d').createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,255,.62)'); g.addColorStop(0.45, 'rgba(255,255,255,.34)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    const x = cv.getContext('2d'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const cloudGeo = new THREE.PlaneGeometry(1, 1); cloudGeo.rotateX(-Math.PI / 2);
  const clouds = new THREE.InstancedMesh(cloudGeo,
    new THREE.MeshBasicMaterial({ map: cloudSprite(), transparent: true, depthWrite: false, side: THREE.DoubleSide }), nc);
  const mc = new THREE.Matrix4(), qc = new THREE.Quaternion();
  for (let i = 0; i < nc; i++) {
    const a = Math.random() * Math.PI * 2, r = (34 + Math.random() * 170) * D;   // 一部分内移，默认机位抬头可见
    mc.compose(new THREE.Vector3(Math.cos(a) * r, (H * 1.5 + Math.random() * 20) * D, Math.sin(a) * r), qc,
      new THREE.Vector3((26 + Math.random() * 34) * D, 1, (18 + Math.random() * 22) * D));
    clouds.setMatrixAt(i, mc);
  }
  clouds.instanceMatrix.needsUpdate = true; clouds.name = 'clouds'; scene.add(clouds);

  // —— 光照 ——
  const hemi = new THREE.HemisphereLight(0xbfd6ee, 0x8a8579, 1.15); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2df, 1.9);
  // v57：主光改从机位一侧照过来。原 -X 侧打光把蓝塔朝箭那一面打成背光黑面，
  // sideStd / overview 里整面塔读不出颜色；现在正面受光、影子落到塔后。
  sun.position.set(30 * D, 36 * D, 14 * D); sun.castShadow = true;
  const c = sun.shadow.camera;
  c.left = -18 * D; c.right = 18 * D; c.top = H + 6 * D; c.bottom = -4 * D; c.near = 1 * D; c.far = 150 * D;
  sun.shadow.mapSize.set(1024, 1024); scene.add(sun);

  return { sky, sun, hemi };
}

function flat(geo, y, color) {
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.95 }));
  m.rotation.x = -Math.PI / 2; m.position.y = y; m.receiveShadow = true; return m;
}
