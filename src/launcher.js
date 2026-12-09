// src/launcher.js —— 发射区钢构（P-16 素材到位后按 img/11 / img/12 重做）
//
// 判读依据（放大裁切见 docs/ref-measure/11_*.png、12_*.png）：
//   img/11 侧视 —— 蓝色**钢结构服务塔**：三个开间、约十层、方柱 + 交叉斜撑；每层有内向工作平台与
//                  护栏；塔内有浅灰色井道壁与两根竖向锈色排气管；顶部两层为整幅封板（广告位）；
//                  塔旁另有细长的锥形避雷塔，塔基一带是橙色管廊与卧式罐体。
//   img/12 仰视 —— 脐带塔紧贴箭体，臂端带黑色脐带缆束；橙色发射台为多层栏杆 + 楼梯 + 管廊结构。
// 纪律：以上均为**照片判读的比例**（provenance 见 model-spec.js），不是官方尺寸，界面不得称"实物还原"。
//
// 性能纪律：静态钢件（平台栏杆 + 服务塔 + 脐带塔 + 避雷塔 + 管廊）全部顶点色合并 → 1 次 draw call；
//          摆杆（要动画）与橙色台体（要拾取）保持独立 mesh。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  D, H, MAX_W, MAIN_TOWER_H, MAIN_TOWER_W, MAIN_TOWER_D, TABLE_H, Y_PIER, Y_DECK,
  BOOSTER_RING_R, CORE_R,
} from './config/model-spec.js?v=118';

// 锈橙：img/11、img/12 的台体与摆杆是偏暗的工程橙，不是荧光橙
const ORANGE = 0xc2611f, RUST = 0x9a5729, STEEL = 0x8f959b, DARK = 0x6d747b;
const WHITE = 0xf2f2f0, CONCRETE = 0xb9bcb8;
// 蓝塔配色（img/11 的中等钢蓝）。v57 第一轮出图偏墨蓝：ACES + 背光面把 0x2c6b9f 压成近黑，
// 因此整体提亮一档，并把主光转向机位侧（见 scene.js），塔身才读得出"蓝"。
const BLUE = 0x3d82ba, BLUE_MID = 0x35749f, BLUE_DK = 0x2b618d;
const GRAYWALL = 0xc9c7c1;

/** 给几何写顶点色，使不同颜色的静态件能合并进同一个 mesh（省 draw call） */
const tint = (geo, hex) => {
  const c = new THREE.Color(hex), n = geo.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
};

/** 长方体（居中定位）：钢构里绝大多数件都是方矩形截面，比圆管更贴近照片观感 */
const box = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };

/** 斜杆/圆管：两端点连线上的等截面圆柱（6 段，远看不糊即可） */
/** 两点间圆管（通用几何工具，供桁架/管廊/桅杆共用） */
export function tube(a, b, r) {
  const p0 = new THREE.Vector3(...a), p1 = new THREE.Vector3(...b);
  const dir = new THREE.Vector3().subVectors(p1, p0), len = dir.length();
  const geo = new THREE.CylinderGeometry(r, r, len, 6);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  geo.translate((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, (p0.z + p1.z) / 2);
  return geo;
}

/** 水平圆管（沿 X 或 Z），用于管廊与排气总管 */
export function hpipe(r, len, x, y, z, axis = 'x') {
  const g = new THREE.CylinderGeometry(r, r, len, 8);
  if (axis === 'x') g.rotateZ(Math.PI / 2); else g.rotateX(Math.PI / 2);
  g.translate(x, y, z); return g;
}

/** 一段带护栏的平台（板 + 边梁 + 立柱 + 两道扶手）；edge 指定护栏在哪些边 */
export function platformGeos({ x0, x1, z0, z1, y, slabHex = 0xa8aeb4, railHex = WHITE, edges = ['x+', 'z+', 'z-'] }) {
  const out = [];
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, lenX = x1 - x0, lenZ = z1 - z0;
  out.push(tint(box(lenX, 0.09 * D, lenZ, cx, y, cz), slabHex));
  out.push(tint(box(lenX * 1.01, 0.05 * D, lenZ * 1.01, cx, y + 0.06 * D, cz), 0xc7ccd1));   // 浅色收边，压薄板缘轮廓
  const rh = 0.5 * D, rt = 0.024 * D;
  const postStep = 0.75 * D;
  const railAt = (ax, fixed, from, to) => {                       // ax='x'：沿 X 走；fixed=该边在另一轴的坐标
    for (let v = from; v <= to + 1e-6; v += postStep) {
      const px = ax === 'x' ? v : fixed, pz = ax === 'x' ? fixed : v;
      const p = new THREE.CylinderGeometry(rt, rt, rh, 5); p.translate(px, y + rh / 2 + 0.05 * D, pz); out.push(tint(p, railHex));
    }
    for (const hy of [rh, rh * 0.5]) {
      if (ax === 'x') out.push(tint(box(to - from + rt, 0.026 * D, 0.026 * D, (from + to) / 2, y + hy + 0.05 * D, fixed), railHex));
      else out.push(tint(box(0.026 * D, 0.026 * D, to - from + rt, fixed, y + hy + 0.05 * D, (from + to) / 2), railHex));
    }
  };
  if (edges.includes('x+')) railAt('x', z1, x0 + 0.1 * D, x1 - 0.1 * D);
  if (edges.includes('x-')) railAt('x', z0, x0 + 0.1 * D, x1 - 0.1 * D);
  if (edges.includes('z+')) railAt('z', x1, z0 + 0.1 * D, z1 - 0.1 * D);
  if (edges.includes('z-')) railAt('z', x0, z0 + 0.1 * D, z1 - 0.1 * D);
  return out;
}

export function buildLauncher() {
  const g = new THREE.Group(); g.name = 'padGroup';

  // ══════════ 1. 活动发射平台（橙色台体；独立 mesh 以便拾取）══════════
  const tw = MAX_W * 1.9, td = MAX_W * 1.5;
  const table = new THREE.Mesh(new THREE.BoxGeometry(tw, TABLE_H, td),
    new THREE.MeshStandardMaterial({ color: ORANGE, roughness: 0.78 }));
  table.position.y = Y_DECK - TABLE_H / 2;
  table.castShadow = true; table.receiveShadow = true;
  table.name = 'launchTable'; table.userData.partId = 'table'; g.add(table);

  const steelGeos = [];
  // v60：自报一批"必须被构件贯穿"的节点，交给自检反向射线验证（用户反馈"枝干末端没焊住 / 手臂脱离支架"，
  // 这类问题光看总帧数、三角面是查不出来的，得把"焊住"变成可断言的几何不变量）
  const anchorPts = [];

  // —— 台面栏杆（四边立柱 + 两道扶手）——
  {
    const rh = 0.5 * D, rt = 0.028 * D, railGeos = [];
    const edges = [];
    for (let i = 0; i <= 8; i++) { const x = (i / 8 - 0.5) * tw; edges.push([x, td / 2], [x, -td / 2]); }
    for (let i = 1; i < 6; i++) { const z = (i / 6 - 0.5) * td; edges.push([tw / 2, z], [-tw / 2, z]); }
    for (const [x, z] of edges) { const p = new THREE.CylinderGeometry(rt, rt, rh, 6); p.translate(x, Y_DECK + rh / 2, z); railGeos.push(p); }
    for (const yy of [rh, rh * 0.55]) {
      railGeos.push(tube([-tw / 2, Y_DECK + yy, td / 2], [tw / 2, Y_DECK + yy, td / 2], rt));
      railGeos.push(tube([-tw / 2, Y_DECK + yy, -td / 2], [tw / 2, Y_DECK + yy, -td / 2], rt));
      railGeos.push(tube([-tw / 2, Y_DECK + yy, -td / 2], [-tw / 2, Y_DECK + yy, td / 2], rt));
      railGeos.push(tube([tw / 2, Y_DECK + yy, -td / 2], [tw / 2, Y_DECK + yy, td / 2], rt));
    }
    steelGeos.push(...railGeos.map((geo) => tint(geo, WHITE)));
  }

  // img/12：台体不是"一块橙砖"，侧面有上下两层挑台栏杆 + 转角楼梯。
  // —— 中层环形挑台（四面各一条走道板 + 护栏）——
  const wy = Y_DECK - TABLE_H * 0.52;
  {
    const out = 0.3 * D;
    steelGeos.push(...platformGeos({ x0: -tw / 2 - out, x1: tw / 2 + out, z0: td / 2, z1: td / 2 + out * 0.9, y: wy, edges: ['z+'] }));
    steelGeos.push(...platformGeos({ x0: -tw / 2 - out, x1: tw / 2 + out, z0: -td / 2 - out * 0.9, z1: -td / 2, y: wy, edges: ['z-'] }));
    steelGeos.push(...platformGeos({ x0: tw / 2, x1: tw / 2 + out * 0.9, z0: -td / 2 - out, z1: td / 2 + out, y: wy, edges: ['z+', 'z-', 'x+'] }));
    steelGeos.push(...platformGeos({ x0: -tw / 2 - out * 0.9, x1: -tw / 2, z0: -td / 2 - out, z1: td / 2 + out, y: wy, edges: ['z+', 'z-', 'x-'] }));
  }
  // —— 登台斜楼梯（两段：地坪 → 中层挑台 → 台面），带侧扶手 ——
  // v61：原来两副楼梯摆在 +Z 面的两个台角（发射台正前方），从箭尾/全景机位看就是"前面两边各杵一根柱子、
  // 配半截栏杆"；而且整副架在 Y_PIER(0.7·D) 之上，下端离地 0.2·D、梯脚墩浮空，x=tw/2+0.45·D 又超出
  // 挑台出挑范围（tw/2+0.3），上端也没咬着构件。现在：① 移到靠塔一侧（−X），发射台前缘保持净空；
  // ② 下端真正落到地坪并加落地梯脚墩；③ 上段分别咬进中层挑台走道板与台面边缘；④ 扶手补落地起步立柱。
  for (const sz of [1, -1]) {
    const x = -(tw / 2 + 0.16 * D);                                   // 靠塔一侧：与台侧管线架同侧，前缘不再立柱子
    const zFoot = sz * (td / 2 + 0.78 * D), zMid = sz * (td / 2 + 0.16 * D);
    steelGeos.push(tint(tube([x, 0.06 * D, zFoot], [x, wy, zMid], 0.06 * D), STEEL));                                 // 下段：地坪 → 中层挑台
    steelGeos.push(tint(tube([x, wy, zMid], [x, Y_DECK - 0.02 * D, sz * (td / 2 + 0.02 * D)], 0.06 * D), STEEL));   // 上段：中层挑台 → 台面边缘
    for (const yy of [0.14, 0.42]) {                                                                                  // 侧扶手（与梯梁平行）
      steelGeos.push(tint(tube([x - 0.16 * D, yy, zFoot + sz * 0.04 * D], [x - 0.16 * D, wy + yy, zMid], 0.024 * D), WHITE));
    }
    steelGeos.push(tint(box(0.2 * D, 0.14 * D, 0.34 * D, x - 0.08 * D, 0.07 * D, zFoot + sz * 0.1 * D), CONCRETE));      // 梯脚墩：落地，顶嵌入梯梁
    steelGeos.push(tint(box(0.05 * D, 0.62 * D, 0.05 * D, x - 0.16 * D, 0.31 * D, zFoot + sz * 0.04 * D), WHITE));       // 扶手起步立柱：落地
    anchorPts.push({ name: '登台楼梯·梯脚' + (sz > 0 ? '+Z' : '-Z'), p: [x - 0.08 * D, 0.12 * D, zFoot + sz * 0.1 * D] });
  }
  // —— 台侧管线接口架（v61）——
  // 这段原来叫"台底管廊"：管子长 tw*2.6、中心偏到 tw*1.35，而台面半宽只有 tw/2=0.5·tw，
  // 于是三根管子从台底一直穿到发射台正前方约 7.4·D，后面两个支墩只能杵在空地上——
  // 用户指出的"发射台前面两边各有一根柱子和栏杆"就是它们（柱子顶天立地，旁边又恰好是台面护栏）。
  // 台体本身是落地实心块（底面 y=0），根本没有"台底空间"，所以正确形态是紧贴台体侧面的接口架。
  {
    const faceX = -tw / 2;                                   // 台体 −X 面（朝塔架与转运桥一侧）
    const manifoldX = faceX - 0.42 * D;                    // 汇流箱中心线
    const boxB = 0.18 * D, boxT = Y_DECK - 0.05 * D;      // 箱体底/顶：坐在支墩上，顶面不超台面
    for (let i = 0; i < 3; i++) {                         // 三根短管：一头进箱体，一头扎进台体侧面
      const py = Y_DECK - TABLE_H * 0.62 + i * 0.3 * D;
      steelGeos.push(tint(hpipe(0.12 * D, 0.58 * D, faceX - 0.24 * D, py, (i - 1) * 0.34 * D), i === 1 ? DARK : STEEL));
    }
    steelGeos.push(tint(box(0.34 * D, boxT - boxB, 1.3 * D, manifoldX - 0.12 * D, (boxB + boxT) / 2, 0), 0x8a9096));        // 汇流箱
    steelGeos.push(tint(box(0.42 * D, 0.24 * D, 1.36 * D, manifoldX - 0.12 * D, 0.12 * D, 0), CONCRETE));                    // 落地支墩（顶住箱底）
    for (const sz of [-0.5 * D, 0.5 * D]) {              // 箱体两侧检修爬梯（落地，顶端搭到箱顶）
      steelGeos.push(tint(box(0.05 * D, boxT - 0.1 * D, 0.05 * D, manifoldX - 0.3 * D, (boxT + 0.1 * D) / 2 - 0.05 * D, sz), STEEL));
    }
    anchorPts.push({ name: '台侧管线架', p: [manifoldX - 0.12 * D, 0.3 * D, 0] });
  }

  // —— 台面横幅带（四面；注意每个面的长度轴，±Z 沿 X 长、±X 沿 Z 长）——
  {
    const bandH = TABLE_H * 0.42, trimH = TABLE_H * 0.10, gap = 0.03 * D;
    for (const sz of [1, -1]) {
      steelGeos.push(tint(box(tw * 0.92, bandH, gap, 0, Y_DECK - TABLE_H * 0.42, sz * (td / 2 + gap)), 0xb8352a));
      steelGeos.push(tint(box(tw * 0.92, trimH, gap, 0, Y_DECK - TABLE_H * 0.62, sz * (td / 2 + gap)), 0xdcdad4));
    }
    for (const sx of [1, -1]) {
      steelGeos.push(tint(box(gap, bandH, td * 0.92, sx * (tw / 2 + gap), Y_DECK - TABLE_H * 0.42, 0), 0xa8301f));
      steelGeos.push(tint(box(gap, trimH, td * 0.92, sx * (tw / 2 + gap), Y_DECK - TABLE_H * 0.62, 0), 0xdcdad4));
    }
  }

  // —— 箭体支撑臂 + 台面导流坑（火箭必须"坐"在台上）——
  for (let i = 0; i < 4; i++) {
    const a = (45 + i * 90) * Math.PI / 180, cx = Math.cos(a), cz = Math.sin(a);
    steelGeos.push(tint(tube([cx * BOOSTER_RING_R * 1.62, Y_DECK - TABLE_H * 0.42, cz * BOOSTER_RING_R * 1.62],
                             [cx * BOOSTER_RING_R, Y_DECK + 0.10 * D, cz * BOOSTER_RING_R], 0.10 * D), STEEL));
    steelGeos.push(tint(tube([cx * CORE_R * 2.1, Y_DECK - TABLE_H * 0.24, cz * CORE_R * 2.1],
                             [cx * CORE_R * 1.08, Y_DECK + 0.09 * D, cz * CORE_R * 1.08], 0.075 * D), STEEL));
  }
  {
    const pit = new THREE.BoxGeometry(1.95 * D, 0.07 * D, 1.95 * D); pit.translate(0, Y_DECK + 0.035 * D, 0); steelGeos.push(tint(pit, 0x2e3238));
    for (let k = -2; k <= 2; k++) { const bar = new THREE.BoxGeometry(0.1 * D, 0.085 * D, 1.95 * D); bar.translate(k * 0.43 * D, Y_DECK + 0.048 * D, 0); steelGeos.push(tint(bar, 0x5a6167)); }
    for (const e of [[tw, 0.14 * D, 0, td / 2 - 0.07 * D], [tw, 0.14 * D, 0, -(td / 2 - 0.07 * D)],
                     [0.14 * D, td, tw / 2 - 0.07 * D, 0], [0.14 * D, td, -(tw / 2 - 0.07 * D), 0]]) {
      steelGeos.push(tint(box(e[0], 0.1 * D, e[1], e[2], Y_DECK + 0.05 * D, e[3]), 0x8a9096));
    }
  }

  // ══════════ 2. 脐带塔（灰色格构，贴箭侧；img/11 里紧贴箭体那座）══════════
  const towerX = -(MAX_W / 2 + 0.95 * D);
  const bodyH = H * 0.80 * D;                                  // img/11：脐带塔顶≈整流罩中段（原 0.70 偏低）
  latticeGeos({ w: 1.35 * D, d: 1.6 * D, h: bodyH, levels: 8, barR: 0.062 * D })
    .forEach((geo) => { geo.translate(towerX, Y_PIER, 0); steelGeos.push(tint(geo, DARK)); });

  // 脐带塔内向工作平台：**必须坐在格构层线上**。原来用 bodyH*(i/3.4) 取高度，落在两层环梁之间，
  // 侧面看就是"一叠贴在塔旁边的盘子"，板底撑杆的两端也焊不到任何柱/梁节点。
  const uhStep = bodyH / 8;                                 // latticeGeos(levels:8) → 层线间距
  for (const k of [3, 5, 7]) {
    const y = Y_PIER + uhStep * k;
    steelGeos.push(...platformGeos({
      x0: towerX - 0.72 * D, x1: towerX + 0.95 * D, z0: -0.8 * D, z1: 0.8 * D, y,
      edges: ['z+', 'z-', 'x+'],
    }));
    // 板下交叉托梁：端点落在 ±Z 柱列中心线（±d/2 = ±0.8·D），不是平台外沿
    for (const s of [1, -1]) {
      steelGeos.push(tint(tube([towerX - 0.675 * D, y - 0.05 * D, s * 0.8 * D], [towerX + 0.675 * D, y - 0.34 * D, -s * 0.8 * D], 0.035 * D), STEEL));
      steelGeos.push(tint(tube([towerX - 0.675 * D, y - 0.34 * D, s * 0.8 * D], [towerX + 0.675 * D, y - 0.05 * D, -s * 0.8 * D], 0.035 * D), STEEL));
    }
    // 牛腿：每层两根短钢梁把平台"抱"在柱列上（原来板与柱之间是空的）
    for (const sz of [-0.8 * D, 0.8 * D]) steelGeos.push(tint(box(1.72 * D, 0.16 * D, 0.18 * D, towerX + 0.125 * D, y - 0.12 * D, sz), STEEL));
    anchorPts.push({ name: '平台·柱' + k, p: [towerX + 0.675 * D, y, -0.8 * D] });
    // 出挑端也要有落点：外角一根斜撑拉回下一层的柱列节点，否则挑台看着像粘在塔边上的一块板
    for (const sz of [-0.8 * D, 0.8 * D]) steelGeos.push(tint(tube([towerX + 0.95 * D, y - 0.04 * D, sz], [towerX + 0.675 * D, y - uhStep, sz], 0.028 * D), STEEL));
  }

  // 爬梯护笼（脐带塔 +Z 立面）
  {
    const cx = towerX + 0.68 * D, cz = 0.9 * D;
    for (const dx of [-0.12 * D, 0.12 * D]) { const r = new THREE.CylinderGeometry(0.024 * D, 0.024 * D, bodyH, 6); r.translate(cx + dx, Y_PIER + bodyH / 2, cz); steelGeos.push(tint(r, STEEL)); }
    for (let i = 0; i < 13; i++) { const ty = Y_PIER + (i / 13) * bodyH; steelGeos.push(tint(tube([cx - 0.12 * D, ty, cz], [cx + 0.12 * D, ty, cz], 0.014 * D), WHITE)); }
    // 护笼半环：端点必须落在两根立杆上（x=cx±0.12·D, z=cz）。原来按 cos/sin 直接乘 rr，端点跑到
    // cx±0.3·D、z 还偏 +0.1·D，两头全悬在空气中——就是"枝干末端没焊住"最扎眼的一处。
    for (let i = 2; i <= 12; i += 3) {
      const ty = Y_PIER + (i / 13) * bodyH, rr = 0.26 * D;
      for (let a = 0; a < 4; a++) {
        const p0 = (a / 4) * Math.PI, p1 = ((a + 1) / 4) * Math.PI;
        steelGeos.push(tint(tube([cx + Math.cos(p0) * 0.12 * D, ty, cz + Math.sin(p0) * rr],
                                 [cx + Math.cos(p1) * 0.12 * D, ty, cz + Math.sin(p1) * rr], 0.012 * D), STEEL));
      }
      for (const dx of [-0.12 * D, 0.12 * D]) {   // 环与立杆的焊点补一小段套筒，近看不断头
        const slv = new THREE.CylinderGeometry(0.03 * D, 0.03 * D, 0.09 * D, 6); slv.translate(cx + dx, ty, cz); steelGeos.push(tint(slv, STEEL));
      }
      if (i === 2) anchorPts.push({ name: '护笼·立杆', p: [cx + 0.12 * D, ty, cz] });
    }
  }

  // 脐带塔顶小桅（img/11：塔顶还有一截细格构短桅 + 平台）
  {
    const topY = Y_PIER + bodyH;
    // 顶环平台要**盖过柱列**（±0.675·D）：原来只到 ±0.6，四角够不着柱子，看着像悬在塔顶的一块小盘子
    steelGeos.push(...platformGeos({ x0: towerX - 0.78 * D, x1: towerX + 0.78 * D, z0: -0.78 * D, z1: 0.78 * D, y: topY, edges: ['x+', 'x-', 'z+', 'z-'] }));
    for (const sz of [-0.8 * D, 0.8 * D]) steelGeos.push(tint(box(1.72 * D, 0.16 * D, 0.18 * D, towerX, topY - 0.12 * D, sz), STEEL));   // 牛腿
    // 短桅底面落在台面板上表面（板厚 0.09·D → 面在 +0.045·D；原来抬到 +0.1·D，底部与台面之间有一条缝）
    latticeGeos({ w: 0.62 * D, d: 0.62 * D, h: H * 0.13 * D, levels: 3, barR: 0.028 * D, taper: 0.5 })
      .forEach((geo) => { geo.translate(towerX, topY + 0.045 * D, 0); steelGeos.push(tint(geo, STEEL)); });
    const cab = box(0.5 * D, 0.42 * D, 0.62 * D, towerX - 0.75 * D, topY + 0.28 * D, 0); steelGeos.push(tint(cab, 0xb8bec4));
    for (const sz of [-0.31 * D, 0.31 * D]) steelGeos.push(tint(box(0.46 * D, 0.1 * D, 0.1 * D, towerX - 0.52 * D, topY + 0.16 * D, sz), STEEL));   // 设备舱托梁，两头分别接塔顶平台与桅柱
  }

  // ══════════ 3. 钢结构服务塔（蓝色巨型框式塔；img/11 主体）══════════
  const mainCx = towerX - 0.675 * D - 0.95 * D - MAIN_TOWER_W / 2 * D;
  steelGeos.push(...mainTowerGeos(mainCx, Y_PIER));

  // ══════════ 4. 塔基配套：橙色管廊 + 卧式罐体（img/11 下部）══════════
  {
    // 管廊：两端分别顶进服务塔墩台与台体侧面（原来一路铺到 +tw/2，等于从工位上空横穿、还跑到台面之上），
    // 支墩必须落在管跨之内、墩顶正好接住管底（原来三支墩全摆在管子之外，看着就是地上杵着几块水泥）
    const nearX = mainCx + MAIN_TOWER_W / 2 * D;              // 服务塔 +X 面
    const farX = -tw / 2;                                     // 活动发射平台 −X 面
    const pipeY = Y_PIER + 0.25 * D;                        // 压在台面标高之下，读作"台下管廊"
    for (const dz of [-1.5 * D, -2.1 * D, -2.7 * D]) {
      steelGeos.push(tint(hpipe(0.16 * D, farX - nearX, (nearX + farX) / 2, pipeY, dz), RUST));
      for (let k = 0; k < 2; k++) {
        const sx = nearX + (k + 0.5) / 2 * (farX - nearX);
        const h = (pipeY - 0.08 * D) - Y_PIER;              // 墩顶嵌入管底 0.08·D：不留可见缝
        steelGeos.push(tint(box(0.26 * D, h, 0.34 * D, sx, Y_PIER + h / 2, dz), CONCRETE));
      }
      if (dz === -1.5 * D) anchorPts.push({ name: '管廊·墩顶', p: [nearX + 0.25 * (farX - nearX), pipeY - 0.2 * D, dz] });
    }
    for (const dz of [-2.3 * D, -3.6 * D]) {                    // 卧式储罐（沿 X）+ 鞍座
      steelGeos.push(tint(hpipe(0.5 * D, 3.2 * D, mainCx - 0.4 * D, Y_PIER + 0.72 * D, dz), RUST));
      for (const dx of [-1.1, 1.1]) steelGeos.push(tint(box(0.3 * D, 0.5 * D, 1.2 * D, mainCx - 0.4 * D + dx * D, Y_PIER + 0.25 * D, dz), DARK));
    }
  }

  // ══════════ 5. 避雷塔（细长锥形格构高杆；img/11 左侧那座）══════════
  {
    const mx = -MAX_W * 3.1, mz = MAX_W * 2.0, mh = H * 1.34 * D;
    latticeGeos({ w: 1.5 * D, d: 1.5 * D, h: mh, levels: 12, barR: 0.045 * D, taper: 0.34 })
      .forEach((geo) => { geo.translate(mx, Y_PIER, mz); steelGeos.push(tint(geo, STEEL)); });
    for (const f of [0.42, 0.72]) {                            // 两层检修小平台（照片里塔身有若干环形小台）
      const y = Y_PIER + mh * f, half = 0.75 * D * (1 + (0.34 - 1) * f);
      steelGeos.push(...platformGeos({ x0: mx - half - 0.3 * D, x1: mx + half + 0.3 * D, z0: mz - half - 0.3 * D, z1: mz + half + 0.3 * D, y, edges: ['x+', 'x-', 'z+', 'z-'] }));
    }
    steelGeos.push(tint(new THREE.ConeGeometry(0.05 * D, 1.6 * D, 6).translate(mx, Y_PIER + mh + 0.8 * D, mz), WHITE));   // 接闪针
    const pier1 = box(1.5 * D, 0.55 * D, 1.5 * D, mx, Y_PIER - 0.28 * D, mz); steelGeos.push(tint(pier1, CONCRETE));
  }

  // ══════════ 6a. 脐带摆杆的锚固架（静态件，随塔不随杆）══════════
  // 杆根必须落在脐带塔的**柱列中心线 + 格构层线**上，并有一块看得见的横梁/枢纽座把它焊在塔上。
  // 原来杆根外推 0.175·D、高度又取 bodyH×{0.46,0.62,0.78}（夹在两层环梁中间），整条杆看着就是悬空的。
  const armPx = towerX + 0.675 * D;                             // w/2：脐带塔 +X 柱列中心线
  const armLevels = [4, 5, 6].map((k) => Y_PIER + uhStep * k); // 与 levels=8 的环梁同高
  for (const y of armLevels) {
    steelGeos.push(tint(tube([armPx, y, -0.8 * D], [armPx, y, 0.8 * D], 0.075 * D), STEEL));      // 横跨 ±Z 柱的锚固横梁
    steelGeos.push(tint(box(0.34 * D, 0.44 * D, 0.82 * D, armPx - 0.06 * D, y, 0), STEEL));       // 枢纽座（摆杆绕它转）
    for (const sz of [-1, 1]) {
      steelGeos.push(tint(box(0.46 * D, 0.12 * D, 0.14 * D, armPx + 0.16 * D, y - 0.25 * D, sz * 0.3 * D), STEEL));   // 下斜撑座
      // 上拉杆：从枢纽座顶拉到**上一层柱列节点**。原先插一根竖向短桩到 z=0，可脐带塔在 z=0 没有构件，
      // 那根桩就是浮在半空的断头（自检截图里一眼能看到）。
      steelGeos.push(tint(tube([armPx, y + 0.2 * D, sz * 0.18 * D], [armPx, y + uhStep, sz * 0.8 * D], 0.026 * D), STEEL));
    }
    anchorPts.push({ name: '臂根·锚固座', p: [armPx, y, 0] });
  }

  const steel = new THREE.Mesh(mergeGeometries(steelGeos),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.28 }));
  steel.castShadow = true; steel.receiveShadow = true;
  steel.name = 'launcherSteel'; steel.userData.partId = 'tower'; g.add(steel);

  // ══════════ 6b. 液压脐带摆杆（会动的部分；起飞时向外弹开 → 每根独立 pivot）══════════
  const armMat = new THREE.MeshStandardMaterial({ color: ORANGE, roughness: 0.72 });
  const swingArms = [];
  armLevels.forEach((y, idx) => {
    const pivot = new THREE.Group();
    pivot.name = 'swingArm' + idx; pivot.userData.partId = 'arm';
    pivot.position.set(armPx, y, 0);                             // 杆根 = 柱列线 ∩ 层线，正好压在 6a 的枢纽座上
    const reach = (-CORE_R * 1.02) - armPx;                      // ≈1.23·D：杆端正好抵到芯级外表面
    const geos = [];
    geos.push(tube([0, 0, 0], [reach, 0.04 * D, 0], 0.055 * D));                       // 主杆
    for (const sz of [-1, 1]) {
      geos.push(tube([0.16 * D, -0.25 * D, sz * 0.3 * D], [reach * 0.62, -0.06 * D, 0], 0.03 * D));      // A 形下撑：根部落在下斜撑座中心
      geos.push(tube([0, -0.06 * D, sz * 0.32 * D], [reach - 0.04 * D, -0.16 * D, sz * 0.32 * D], 0.024 * D));   // 脐带托架：两端分别接枢纽座与端盘
      geos.push(tube([0.12 * D, -0.26 * D, sz * 0.32 * D], [reach * 0.45, -0.6 * D, sz * 0.24 * D], 0.02 * D));  // 缆束下垂
      geos.push(tube([reach * 0.45, -0.6 * D, sz * 0.24 * D], [reach - 0.06 * D, -0.2 * D, sz * 0.2 * D], 0.02 * D));   // 缆束回到端盘
    }
    geos.push(box(0.1 * D, 0.52 * D, 0.92 * D, reach - 0.03 * D, -0.02 * D, 0));      // 端部连接盘：贴住芯级外表面（只嵌 0.01·D，不穿透）
    for (const dz of [-0.42 * D, 0.42 * D]) geos.push(box(0.16 * D, 0.3 * D, 0.05 * D, reach - 0.08 * D, 0.14 * D, dz));   // 侧导向板
    const mesh = new THREE.Mesh(mergeGeometries(geos), armMat);
    mesh.castShadow = true; pivot.add(mesh); g.add(pivot);
    pivot.userData.openDir = -1;                               // 向 -Z/向下摆开（远离箭体）
    swingArms.push(pivot);
  });

  return { group: g, towerX, swingArms, mainTowerCenterX: mainCx, anchors: anchorPts,
           bodyRatio: +(bodyH / H).toFixed(3),
           mainTopRatio: +((Y_PIER + MAIN_TOWER_H * D) / (Y_DECK + H)).toFixed(3) };
}

/** 蓝色钢结构服务塔的几何集合（img/11 判读：方柱网格 + 环梁 + 交叉斜撑 + 内向平台 + 井道壁 + 排气管 + 顶部封板） */
function mainTowerGeos(cx, baseY) {
  const out = [];
  const W = MAIN_TOWER_W * D, DP = MAIN_TOWER_D * D, HT = MAIN_TOWER_H * D;
  const hx = W / 2, hz = DP / 2;
  const baysX = 3, baysZ = 2;
  const colX = [], colZ = [];
  for (let i = 0; i <= baysX; i++) colX.push(-hx + (i / baysX) * W);
  for (let i = 0; i <= baysZ; i++) colZ.push(-hz + (i / baysZ) * DP);
  const levels = Math.max(7, Math.round(HT / (W / baysX)));     // 开间近正方形 → 层数≈10
  const lh = HT / levels;

  // —— 立柱网格：角柱最粗，中柱略细（照片里柱子是板式组合柱）——
  for (const x of colX) for (const z of colZ) {
    const corner = Math.abs(Math.abs(x) - hx) < 1e-6 && Math.abs(Math.abs(z) - hz) < 1e-6;
    const cw = corner ? 0.42 * D : (Math.abs(Math.abs(x) - hx) < 1e-6 || Math.abs(Math.abs(z) - hz) < 1e-6 ? 0.34 * D : 0.28 * D);
    out.push(tint(box(cw, HT, cw, cx + x, baseY + HT / 2, z), BLUE));
    out.push(tint(box(cw * 1.16, 0.12 * D, cw * 1.16, cx + x, baseY + HT - 0.06 * D, z), BLUE_DK));   // 柱头加劲
    out.push(tint(box(cw * 1.5, 0.55 * D, cw * 1.5, cx + x, baseY - 0.28 * D, z), CONCRETE));          // 柱基混凝土墩
  }

  // —— 环梁（每层四向）+ 斜撑 ——
  const rb = 0.13 * D, rb2 = 0.11 * D;
  for (let i = 1; i <= levels; i++) {
    const y = baseY + i * lh, gd = 0.30 * D;
    // 梁中心就压在层线上（原来整根挂在层线下方 gd，斜撑端点落在柱中心、梁却在下面一截 → 接头看着没焊）
    for (const z of colZ) out.push(tint(box(W + 0.2 * D, gd, 0.24 * D, cx, y, z), BLUE));
    for (const x of colX) out.push(tint(box(0.24 * D, gd, DP + 0.2 * D, cx + x, y, 0), BLUE_MID));
  }
  for (let i = 0; i < levels; i++) {
    const y0 = baseY + i * lh, y1 = y0 + lh;
    for (let b = 0; b < baysX; b++) {                        // ±Z（宽面）：每间一道斜撑、逐层交替方向
      const xa = cx + colX[b], xb = cx + colX[b + 1];
      for (const z of [-hz, hz]) {
        // 远侧立面错开一层：透过钢架看得到交叉（照片里的"米字"其实是两面叠出来的），
        // 但每个立面本身保持单斜，近看不会糊成一片。
        const flip = (i + (z > 0 ? 0 : 1)) % 2;
        out.push(tint(tube([xa, flip ? y1 : y0, z], [xb, flip ? y0 : y1, z], rb), BLUE));
      }
    }
    for (let b = 0; b < baysZ; b++) {                       // ±X（端面）：每间 X 撑（img/11 端面为交叉）
      const za = colZ[b], zb = colZ[b + 1];
      for (const x of [cx - hx, cx + hx]) {
        out.push(tint(tube([x, y0, za], [x, y1, zb], rb2), BLUE_MID));
        out.push(tint(tube([x, y0, zb], [x, y1, za], rb2), BLUE_MID));
      }
    }
  }

  // —— 井道壁（浅灰：照片里透过钢架看到的那面整幅灰墙）+ 两根竖向锈色排气管 ——
  const coreX = cx - hx + 1.7 * D;
  out.push(tint(box(1.5 * D, HT * 0.94, 1.9 * D, coreX, baseY + HT * 0.47, 0), GRAYWALL));
  out.push(tint(box(1.62 * D, HT * 0.94 + 0.1 * D, 0.12 * D, coreX, baseY + HT * 0.47, 0.95 * D), 0xb6b4ae));
  const ductX = cx - hx + 0.72 * D;
  for (const dz of [-1.35 * D, 1.35 * D]) {
    out.push(tint(new THREE.CylinderGeometry(0.26 * D, 0.26 * D, HT * 0.97, 8).translate(ductX, baseY + HT * 0.485, dz), RUST));
    for (let k = 1; k <= 4; k++) out.push(tint(new THREE.CylinderGeometry(0.31 * D, 0.31 * D, 0.14 * D, 8).translate(ductX, baseY + HT * (k / 5), dz), DARK));
    out.push(tint(hpipe(0.26 * D, 0.9 * D, ductX + 0.45 * D, baseY + HT * 0.97, dz), RUST));   // 顶部翻出
  }

  // —— 内向工作平台（每层一块，朝箭体一侧出挑 + 三面护栏）——
  for (let i = 1; i < levels; i++) {
    const y = baseY + i * lh;
    out.push(...platformGeos({
      x0: coreX + 0.75 * D, x1: cx + hx - 0.12 * D, z0: -hz + 0.34 * D, z1: hz - 0.34 * D, y,
      edges: ['x+', 'z+', 'z-'],
    }));
  }

  // —— 顶部两层整幅封板（广告位）+ 白色抽象标志 + 顶环护栏与接闪短针 ——
  // img/11 的封板在宽面，img/12（从工位正面看）端面也有标志 → 四面都压封板并盖章，
  // 否则 sideStd 机位看到的是一整块无细节的暗面。标志为**自绘抽象几何**，不还原任何企业标识。
  const hb = lh * 2, hy = baseY + HT - hb / 2;
  for (const z of [-hz, hz]) out.push(tint(box(W + 0.24 * D, hb, 0.14 * D, cx, hy, z), BLUE));
  for (const x of [cx - hx, cx + hx]) out.push(tint(box(0.14 * D, hb, DP + 0.24 * D, x, hy, 0), BLUE_MID));
  const stampMark = (px, pz, alongX, bars = true) => {      // alongX=true：面板沿 X 展开（法线 ±Z）
    const s = alongX ? 1 : 0.7, eo = (pz !== 0 ? Math.sign(pz) : Math.sign(px)) * 0.03 * D;
    const dia = alongX ? new THREE.BoxGeometry(1.5 * D * s, 2.0 * D * s, 0.06 * D) : new THREE.BoxGeometry(0.06 * D, 2.0 * D * s, 1.5 * D * s);
    if (alongX) dia.rotateZ(Math.PI / 4); else dia.rotateX(-Math.PI / 4);
    dia.translate(px, hy + hb * 0.18, pz); out.push(tint(dia, 0xf4f5f7));
    const dia2 = alongX ? new THREE.BoxGeometry(1.0 * D * s, 1.35 * D * s, 0.06 * D) : new THREE.BoxGeometry(0.06 * D, 1.35 * D * s, 1.0 * D * s);
    if (alongX) dia2.rotateZ(Math.PI / 4); else dia2.rotateX(-Math.PI / 4);
    if (alongX) dia2.translate(px, hy + hb * 0.18, pz + eo); else dia2.translate(px + eo, hy + hb * 0.18, pz);
    out.push(tint(dia2, 0xdfe3e8));
    if (!bars) return;                                      // 窄端面只留菱形：斜看时不会出现"两个并排的标"
    for (let k = 0; k < 3; k++) {
      const bw = (2.6 - k * 0.7) * D * s, yy = hy - hb * 0.16 - k * 0.3 * D;
      out.push(tint(alongX ? box(bw, 0.18 * D, 0.06 * D, px, yy, pz + eo) : box(0.06 * D, 0.18 * D, bw, px + eo, yy, pz), 0xf1f2f4));
    }
  };
  for (const z of [-hz - 0.1 * D, hz + 0.1 * D]) stampMark(cx, z, true);
  for (const x of [cx - hx - 0.1 * D, cx + hx + 0.1 * D]) stampMark(x, 0, false, false);
  out.push(...platformGeos({ x0: cx - hx, x1: cx + hx, z0: -hz, z1: hz, y: baseY + HT, edges: ['x+', 'x-', 'z+', 'z-'] }));
  out.push(tint(new THREE.ConeGeometry(0.05 * D, 1.8 * D, 6).translate(cx, baseY + HT + 0.95 * D, 0), WHITE));
  return out;
}

/** 参数化桁架（竖杆 + 环梁 + X 斜撑），taper<1 时向上收分 */
export function lattice(o) {
  return new THREE.Mesh(mergeGeometries(latticeGeos(o)), o.mat || new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.72 }));
}

/** 桁架几何集合（供合并复用）：taper = 顶面宽度 / 底面宽度 */
export function latticeGeos({ w, d, h, levels = 8, barR = 0.05 * D, taper = 1,
  openFace = null, colR = null, openings = [], mat = null } = {}) {
  // 可选参（缺省 = 原行为）：openFace='x+' 等 → 该面只留柱不留斜撑/环梁（单侧净空）；
  //   colR={corner,mid} → 角柱/中柱变截面（强柱侧加粗）；openings=[{y0,y1}] → 跨空段（让位给箭体）。
  const geos = [];
  const half = (u) => ({ hw: w * (1 + (taper - 1) * u) / 2, hd: d * (1 + (taper - 1) * u) / 2 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const a = half(0), b = half(1);
    // 角柱半径：colR.corner（强柱侧可加粗）；缺省 = barR（原行为）
    const cr = colR?.corner ?? barR;
    geos.push(tube([sx * a.hw, 0, sz * a.hd], [sx * b.hw, h, sz * b.hd], cr));
  }
  // openings：跨空段内的横撑/斜撑跳过（箭体让位）；判定用"该层 y 是否落在任一开口内"
  const inOpening = (y) => openings.some((o) => y >= o.y0 && y <= o.y1);
  for (let i = 1; i <= levels; i++) {
    const u = i / levels, { hw, hd } = half(u), y = u * h, r = barR * 0.7;
    if (inOpening(y)) continue;                           // E1：开口层不放环梁
    geos.push(tube([-hw, y, -hd], [hw, y, -hd], r), tube([-hw, y, hd], [hw, y, hd], r));
    geos.push(tube([-hw, y, -hd], [-hw, y, hd], r), tube([hw, y, -hd], [hw, y, hd], r));
  }
  for (let i = 0; i < levels; i++) {                       // X 斜撑（四个立面，随收分插值）
    const u0 = i / levels, u1 = (i + 1) / levels;
    const a = half(u0), b = half(u1), y0 = u0 * h, y1 = u1 * h, r = barR * 0.55;
    if (inOpening((y0 + y1) / 2)) continue;                // E1：开口层不放斜撑
    const openZ = openFace === 'z+' || openFace === 'z-';
    const openX = openFace === 'x+' || openFace === 'x-';
    if (!openZ) for (const sz of [-1, 1]) {
      geos.push(tube([-a.hw, y0, sz * a.hd], [b.hw, y1, sz * b.hd], r));
      geos.push(tube([a.hw, y0, sz * a.hd], [-b.hw, y1, sz * b.hd], r));
    }
    if (!openX) for (const sx of [-1, 1]) {
      geos.push(tube([sx * a.hw, y0, -a.hd], [sx * b.hw, y1, b.hd], r));
      geos.push(tube([sx * a.hw, y0, b.hd], [sx * b.hw, y1, -b.hd], r));
    }
  }
  return geos;
}
