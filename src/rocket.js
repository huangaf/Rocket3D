// src/rocket.js —— CZ-10B 构型（依据 docs/decisions.md D-03；尺度全部来自 model-spec.js）
// 组内原点 = 火箭尾端（rocketGroup.position.y 由 main.js 设为平台台面 Y_DECK）
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  D, H, CORE_R, FAIRING_R, BOOSTER_R, FAIRING_L, BOOSTER_L, CORE_L,
  BOOSTER_RING_R, SPEC,
} from './config/model-spec.js?v=118';

const MAT = {
  body: () => new THREE.MeshStandardMaterial({ color: 0xeef1f4, roughness: 0.62, metalness: 0.05 }),
  dark: () => new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.55, metalness: 0.35 }),
  band: () => new THREE.MeshStandardMaterial({ color: 0xc9ccd1, roughness: 0.7 }),
};

export function buildRocket({ marks = false } = {}) {
  const g = new THREE.Group(); g.name = 'rocketGroup';
  const decals = [];                                  // 收集贴花，最后合并为单 mesh（1 次 draw call）
  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.18 });
  const tint = (geo, hex) => {                      // 顶点色：让异色件并进同一 mesh（详见docs/cz10b-技术方案.md §7.0）
    const c = new THREE.Color(hex), n = geo.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3)); return geo;
  };

  // —— 芯级拆成两级（v64）——
  // CZ-10B 是两级火箭：一级占芯级绝大部分，二级坐在级间段上面。原来整根芯级是一节白色筒体，
  // "一级"只有裙段+喷管那一小坨（约 1.5·D），分离时上面仍是完整长箭——看上去就是"级间分离没做完"。
  // 现在级间面以下（筒体 + 裙段 + 箱底 + 喷管 + 外挂管路）作为一级整体脱离，上面只剩二级+整流罩。
  const SPLIT = CORE_L * 0.72;                                  // 级间面高度（一级顶 / 二级底）
  const rAt = (f) => CORE_R * (0.985 + 0.015 * f);            // 芯级原有的竖向收口，按高度比例插值
  const core = new THREE.Mesh(new THREE.CylinderGeometry(CORE_R, rAt(0.72), CORE_L - SPLIT, 48, 1, true), MAT.body());
  core.position.y = SPLIT + (CORE_L - SPLIT) / 2; core.castShadow = true; core.name = 'coreStage';
  core.userData.partId = 'core'; g.add(core);

  const skirtH = 0.34 * D;
  const trimGeos = [];                              // 留在箭体上的装饰（级间带）→ 1 mesh
  const stageGeos = [];                             // 随一级脱离的装饰（顶缘环 + 管路）→ 并进 stageOne

  const interH = 0.26 * D;   // 级间段标记带：贴在二级底缘（分离后随上面走；半径略大 → 不共面）
  { const gIn = new THREE.CylinderGeometry(CORE_R * 1.012, CORE_R * 1.012, interH, 48, 1, true);
    gIn.translate(0, SPLIT + interH / 2, 0); trimGeos.push(tint(gIn, 0xc9ccd1)); }
  { const gRim = new THREE.CylinderGeometry(rAt(0.72) * 1.008, rAt(0.72) * 1.008, interH * 0.5, 48, 1, true);
    gRim.translate(0, SPLIT - interH * 0.25, 0); stageGeos.push(tint(gRim, 0xb9bdc3)); }   // 一级顶缘环：断开面看得见

  // —— 纵向管带（img/1、img/3 可见的外挂管路观感）：贴在一级筒段上，分离时跟着一起走 ——
  const pipes = [];
  { const len = (SPLIT - skirtH) * 0.76;
    for (let i = 0; i < 3; i++) {
      const a = (-14 + i * 7) * Math.PI / 180;
      const p = new THREE.CylinderGeometry(0.035 * D, 0.035 * D, len, 8);
      p.translate(Math.cos(a) * CORE_R * 1.03, skirtH + len / 2, Math.sin(a) * CORE_R * 1.03);
      pipes.push(p);
    } }
  stageGeos.push(tint(mergeGeometries(pipes), 0xc9ccd1));
  const coreTrim = new THREE.Mesh(mergeGeometries(trimGeos), trimMat);
  coreTrim.castShadow = true; coreTrim.name = 'coreTrim'; coreTrim.userData.partId = 'core'; g.add(coreTrim);

  // v114：国旗**烘进整流罩壳自身的 UV**，而不是再套一层贴花圆柱。
// 理由：① 省一次 draw call（预算 45，当前已用 44）；② 与壳同半径＝不存在 z-fighting；
// ③ 国旗天然随整流罩两半一起脱落，不需要额外处理"分离后标识悬空"。
// 画布整幅涂白：材质同时开 map 与 vertexColors，两者相乘 → 白色区不影响原 tint。
const FLAG_TEX = { CW: 512, CH: 512, fw: 480, fh: 320 };   // 国旗居中，四周留白边
const WHITE_UV = [0.5, 0.98];                                // 画布顶边留白处（flipY 后 v=0.98 → canvas y≈10）
let fairingTex = null;
function fairingFlagTexture() {
  if (fairingTex) return fairingTex;
  const c = document.createElement('canvas'); c.width = FLAG_TEX.CW; c.height = FLAG_TEX.CH;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height);
  drawFlag(x, (c.width - FLAG_TEX.fw) / 2, (c.height - FLAG_TEX.fh) / 2, FLAG_TEX.fw, FLAG_TEX.fh);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  fairingTex = t; return t;
}

// —— 整流罩（钝头锥 ogive + 短柱段）——
  const fairing = new THREE.Group(); fairing.name = 'fairingGroup'; fairing.userData.partId = 'fairing';
  const noseL = FAIRING_L * 0.52;
  const pts = [];
  for (let i = 0; i <= 14; i++) {           // ogive 母线：r = R·(1-(t)^1.9)
    const t = i / 14;
    pts.push(new THREE.Vector2(Math.max(0.004, FAIRING_R * (1 - Math.pow(t, 1.9))), noseL * t));
  }
  const fBodyH = FAIRING_L - noseL;
  // —— 整流罩拆为左右两半（P-03=B：分离动画需要独立脱落体）——
  // 约定：Lathe 的 phi / Cylinder 的 theta 都以 +Z 为 0、向 +X 递增（实测：phi=0→+Z，90°→+X）。
  // v114 修正：旧版 phi0=∓π/2 让两半实际覆盖 **+Z / −Z**（切缝在 ±X，正对主相机），
  //   而分离冲量是 vx=±0.72·D —— 等于两半壳朝自己的切缝面互相挤着弹开，且国旗会被劈成两半。
  //   改为 phi0=0 / π：PlusX 覆盖以 +X 为中心的半面（切缝在 ±Z），冲量方向与壳的法向一致。
  // 分离环同样拆两半（真实构型中每半各带半个连接框）。
  const ringY = CORE_L + fBodyH * 0.55;
  const halfShell = (sign, tag) => {
    const phi0 = sign > 0 ? 0 : Math.PI;   // PlusX→覆盖以 +X 为中心的半面（u=0.5 即正对主相机）
    const hNose = new THREE.LatheGeometry(pts, 32, phi0, Math.PI); hNose.translate(0, CORE_L + fBodyH, 0);
    // v114：heightSegments=1 时柱段只有顶/底两圈顶点，UV 在竖直方向**没有内部插值点**，
    //   任何"上下居中"的贴花窗口都框不住顶点（结果为空、标识画不出来）。故开 8 段供 UV 重映射。
    const hBody = new THREE.CylinderGeometry(FAIRING_R, FAIRING_R, fBodyH, 32, marks ? 8 : 1, true, phi0, Math.PI);
    hBody.translate(0, CORE_L + fBodyH / 2, 0);
    const hRing = new THREE.TorusGeometry(FAIRING_R * 1.005, 0.012 * D, 6, 24, Math.PI);
    hRing.rotateX(Math.PI / 2); if (sign > 0) { hRing.rotateY(Math.PI / 2); } else { hRing.rotateY(-Math.PI / 2); }
    hRing.translate(0, ringY, 0);
    const mm = trimMat.clone();
    mm.side = THREE.DoubleSide;               // 关键：openEnded 壳单面会被背面剔除，分离后从内侧看只剩一条弧
    // v114：整流罩底部的深蓝环带（参考图 13.png 上整流罩与芯级交界处有一条蓝色带）。
    //   用 tint 并进同一个 mesh，不加 draw call。
    const hBand = new THREE.CylinderGeometry(FAIRING_R * 1.008, FAIRING_R * 1.008, 0.075 * D, 32, 1, true, phi0, Math.PI);
    hBand.translate(0, CORE_L + fBodyH * 0.965, 0);
    // UV：非国旗部位一律指向画布白边，使该处只剩顶点色；+X 半的柱段中段开一个国旗窗口。
    const paintWhite = (geo) => { const a = geo.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, WHITE_UV[0], WHITE_UV[1]); };
    paintWhite(hNose); paintWhite(hRing); paintWhite(hBand);
    let flagMeta = null;
    if (sign > 0 && marks) {
      const Rf = FAIRING_R, Hf = 0.50 * D, Wf = Hf * 1.5;      // 曲面上的国旗：高 0.50·D、长高比 3:2
      const dU = Wf / (Math.PI * Rf);                            // 柱段 u∈[0,1] 覆盖 π 弧度（半壳）
      const dV = Hf / fBodyH;
      const VC = 0.72;   // 国旗在柱段内的竖直中心：参考图里旗位偏上（靠近头锥根部），不是正中间
      const spanU = FLAG_TEX.fw / (2 * FLAG_TEX.CW), spanV = FLAG_TEX.fh / (2 * FLAG_TEX.CH);
      const g = hBody.attributes.uv, pos = hBody.attributes.position;
      let sx = 0, sz = 0, nIn = 0;
      for (let i = 0; i < g.count; i++) {
        const du = g.getX(i) - 0.5, dv = g.getY(i) - VC;
        if (sign > 0 && marks && Math.abs(du) <= dU / 2 && Math.abs(dv) <= dV / 2) {
          g.setXY(i, 0.5 + (du / (dU / 2)) * spanU, 0.5 + (dv / (dV / 2)) * spanV);
          const rr = Math.hypot(pos.getX(i), pos.getZ(i));
          sx += pos.getX(i) / rr; sz += pos.getZ(i) / rr; nIn++;
        } else g.setXY(i, WHITE_UV[0], WHITE_UV[1]);
      }
      flagMeta = { arcU: +(Wf / (2 * Math.PI * Rf)).toFixed(3), ratio: +((Wf / Hf)).toFixed(2),
                  dirX: +(sx / nIn).toFixed(3), dirZ: +(sz / nIn).toFixed(3),
                  uMin: +(0.5 - dU / 2).toFixed(3), uMax: +(0.5 + dU / 2).toFixed(3),
                  vCenter: VC, nVerts: nIn };
    }
    const matF = mm.clone();
    if (sign > 0 && marks) { matF.map = fairingFlagTexture(); }
    const m = new THREE.Mesh(mergeGeometries([tint(hNose, 0xeef1f4), tint(hBody, 0xf2f5f8), tint(hRing, 0xc9ccd1), tint(hBand, 0x1b3a6b)]), matF);
    if (flagMeta) m.userData.flagOnFairing = flagMeta;
    m.castShadow = true; m.name = 'fairing' + tag; m.userData.partId = 'fairing';
    return m;
  };
  // 占位器体（整流罩内的载荷/上级示意）：不分离，整流罩打开后自然露出，避免芯级顶端出现黑洞
  const pPts = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; pPts.push(new THREE.Vector2(Math.max(0.003, FAIRING_R * 0.52 * (1 - Math.pow(t, 2.2))), FAIRING_L * 0.30 * t)); }
  const gPBody = new THREE.CylinderGeometry(FAIRING_R * 0.52, FAIRING_R * 0.56, FAIRING_L * 0.34, 28);
  gPBody.translate(0, CORE_L + FAIRING_L * 0.17, 0);
  const gPTop = new THREE.LatheGeometry(pPts, 28); gPTop.translate(0, CORE_L + FAIRING_L * 0.34, 0);
  const payload = new THREE.Mesh(mergeGeometries([tint(gPBody, 0x9aa1a8), tint(gPTop, 0xb7bdc3)]), trimMat);
  payload.castShadow = true; payload.name = 'payloadPlaceholder'; payload.userData.partId = 'payload';
  fairing.add(payload);

  const fairingL = halfShell(1, 'PlusX'), fairingR = halfShell(-1, 'MinusX');
  fairing.add(fairingL); fairing.add(fairingR);
  g.add(fairing);

  // —— 助推器 ×SPEC.boosterCount（INFERRED=4，对称布置于对角线）——
  const boosters = [];
  for (let i = 0; i < SPEC.boosterCount; i++) {
    const a = (45 + i * 90) * Math.PI / 180;
    const b = new THREE.Group(); b.name = `booster${i}`; b.userData.partId = 'booster';
    const tailY = 0.06 * D, bodyH = BOOSTER_L - BOOSTER_L * 0.17;
    const bPts = [];
    const bnL = BOOSTER_L * 0.17;
    for (let k = 0; k <= 8; k++) {
      const t = k / 8; bPts.push(new THREE.Vector2(Math.max(0.003, BOOSTER_R * (1 - Math.pow(t, 2.6))), bnL * t));
    }
    const gBN = new THREE.LatheGeometry(bPts, 32); gBN.translate(0, tailY + bodyH, 0);
    const gBB = new THREE.CylinderGeometry(BOOSTER_R * 0.985, BOOSTER_R, bodyH, 32, 1, true); gBB.translate(0, tailY + bodyH / 2, 0);
    const gBS = new THREE.CylinderGeometry(BOOSTER_R * 1.04, BOOSTER_R * 1.06, 0.22 * D, 32, 1, true); gBS.translate(0, tailY + 0.11 * D, 0);
    const gBNz = new THREE.CylinderGeometry(0.16 * BOOSTER_R, 0.24 * BOOSTER_R, 0.3 * D, 16); gBNz.translate(0, tailY - 0.12 * D, 0);
    // **一枚助推器 = 1 mesh**（头锥+壳+裙+喷管，顶点色区分异色）：
    // 分离动画要求每枚可独立脱离，故不跨枚合并；但同一枚内部必须合。
    // v114：助推器头锥根部蓝色环带（参考图每条助推器锥底都有一圈蓝带），并进同一 mesh 免费。
    const gBRing = new THREE.CylinderGeometry(BOOSTER_R * 1.02, BOOSTER_R * 1.02, 0.055 * D, 24, 1, true);
    gBRing.translate(0, tailY + bodyH * 0.985, 0);
    const bBody = new THREE.Mesh(mergeGeometries([tint(gBN, 0xeef1f4), tint(gBB, 0xf2f5f8), tint(gBRing, 0x1b3a6b), tint(gBS, 0x2b2f33), tint(gBNz, 0x2b2f33)]), trimMat);
    bBody.castShadow = true; bBody.name = 'boosterBody' + i; b.add(bBody);
    // 红色方格点阵带（img/5：助推器**下部**为红白棋盘点阵，不是整段竖条纹）
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(BOOSTER_R * 1.012, BOOSTER_R * 1.012, bodyH * 0.30, 32, 1, true),
      new THREE.MeshStandardMaterial({ map: stripeTexture(), roughness: 0.72, side: THREE.DoubleSide }));
    stripe.position.y = tailY + bodyH * 0.19; b.add(stripe);
    // v101：删掉助推器文字贴花——原来 r=BOOSTER_R*1.03 仍以**箭体轴心**为圆心（0.371 < CORE_R 0.5），
    // 等于把字埋进芯级内部；而改成绕助推器自身轴就要每枚一个 mesh（+4 draw call），不值。
    // 助推器的中国元素由既有的红白棋盘点阵承担，型号字集中在芯级。
    b.position.set(Math.cos(a) * BOOSTER_RING_R, 0, Math.sin(a) * BOOSTER_RING_R);
    b.userData.ringAngle = a;                       // 分离时沿径向外推（W2）
    boosters.push(b); g.add(b);
  }

  // —— 芯级喷管（ASSUMPTION：SPEC.coreNozzles）——
  const noz = [];
  for (let i = 0; i < SPEC.coreNozzles; i++) {
    const a = (i / SPEC.coreNozzles) * Math.PI * 2;
    const cGeo = new THREE.CylinderGeometry(0.17 * D, 0.26 * D, 0.42 * D, 18);
    cGeo.translate(Math.cos(a) * CORE_R * 0.34, -0.18 * D, Math.sin(a) * CORE_R * 0.34);
    noz.push(cGeo);
  }
  // —— 一级 = 级间面以下整段（筒体 + 裙段 + 箱底 + 喷管 + 管路）：级间分离时整段下坠（P-03=B / W2）——
  const gSkirt = new THREE.CylinderGeometry(CORE_R * 1.035, CORE_R * 1.06, skirtH, 48, 1, true); gSkirt.translate(0, skirtH / 2, 0);
  const gFloor = new THREE.CircleGeometry(CORE_R * 1.06, 40); gFloor.rotateX(-Math.PI / 2); gFloor.translate(0, 0.01 * D, 0);
  const gS1Body = new THREE.CylinderGeometry(rAt(0.72), CORE_R * 0.985, SPLIT - skirtH, 48, 1, true);
  gS1Body.translate(0, skirtH + (SPLIT - skirtH) / 2, 0);
  const stageMat = trimMat.clone(); stageMat.side = THREE.DoubleSide;      // 脱离后从上方能看到裙内壁
  const stageOne = new THREE.Mesh(mergeGeometries([tint(gS1Body, 0xeef1f4), ...stageGeos,
    tint(gSkirt, 0x2b2f33), tint(gFloor, 0x2b2f33), tint(mergeGeometries(noz), 0x1d2023)]), stageMat);
  stageOne.castShadow = true; stageOne.name = 'stageOne'; stageOne.userData.partId = 'stage1'; g.add(stageOne);

  // 二级发动机（留在箭体，坐在级间面之上；级间分离后由二级点火闪光点亮）
  const gUp = new THREE.CylinderGeometry(0.13 * D, 0.21 * D, 0.34 * D, 16); gUp.translate(0, SPLIT + 0.17 * D, 0);
  const upperNozzle = new THREE.Mesh(tint(gUp, 0x2b2f33), stageMat.clone());
  upperNozzle.name = 'upperNozzle'; g.add(upperNozzle);

  // —— 标识位（P-08 未授权：默认仅占位块；?marks=1 预览 D-03 判读布置）——
  // v101：中国元素涂装（用户授权，默认开启；?nomarks=1 可关）。布置按 D-03 判读，自上而下：
  //   国旗 → CASC 圆标 → 「中国航天」竖排 →（级间面以下）型号字 + 红色「中国航天」。
  // **关键：按宿主分组。** 级间面（SPLIT）以下的标识必须挂到 stageOne 上，否则一级分离后
  // 这些字会留在原地悬空——正是 v87"分离没做完"那一类缺陷，只是这次出现在贴花层。
  const stageDecals = [];
  if (marks) {
    // 在架可见性（v106 看图修正）：助推器顶端 y≈4.94·D，芯级在它以下的侧面从正面机位看
    // 被两枚助推器夹住（+X 方向只剩 |z|<0.15·D 的窄缝）。所以**在架可见的标识一律放在助推器之上**；
    // 一级段（级间面以下）的标识放低处，它们**在助推器分离后才露出**——这也是真实观感。
    // v114 按甲方参考图（img/13.png）重排：国旗上移到整流罩（烘进壳 UV，见 fairingFlagTexture），
    //   芯级改为「竖排大字在上 + 圆标在下」，与参考图自上而下的顺序一致。
    //   （覆盖 D-03 的旧判读"国旗在芯级顶端"——那张是合成图，以甲方给的参考图为准。）
    decals.push({ vertical: true, text: '中国航天', r: CORE_R * 1.02, h: 1.70 * D, y: CORE_L - 0.95 * D });   // 参考图里这是芯级正面最醒目的竖排大字，字号≈芯级直径的 0.45
    decals.push({ roundel: true, r: CORE_R * 1.02, h: 0.44 * D, y: CORE_L - 2.10 * D });
    // 「长征十号乙」型号字留在一级段（参考图与真实做法一致：芯级正面不叠型号字）。
    //   代价是在架时它被助推器挡住、分离后才露出——这是参考图本身的特征，不是缺陷。
    stageDecals.push({ text: '长征十号乙', r: CORE_R * 1.02, h: 0.46 * D, y: SPLIT - 1.95 * D });
    stageDecals.push({ text: '中国航天', color: '#b3190f', r: CORE_R * 1.02, h: 0.46 * D, y: SPLIT - 2.75 * D });
  }
  // 默认**不渲染任何文字**：内部编号（P-08 等）属于流程痕迹，不得出现在展项画面上。
  // 占位需求改由"无文字浅色色带"承担；授权后 ?marks=1 预览判读布置，终审通过再默认开启。
  if (!marks) {
    const gBand = new THREE.CylinderGeometry(CORE_R * 1.008, CORE_R * 1.008, CORE_L * 0.14, 48, 1, true);
    gBand.translate(0, CORE_L * 0.80, 0);
    const band = new THREE.Mesh(tint(gBand, 0xdfe2e6), trimMat.clone());
    band.name = 'markPlaceholder'; band.userData.partId = 'core'; g.add(band);
  }
  if (decals.length) g.add(buildDecals(decals));
  // 级间面以下的标识随一级脱离：作为 stageOne 的子节点（spawn 时子节点一并带走）
  if (stageDecals.length) { const md = buildDecals(stageDecals); md.name = 'markingsStage1'; stageOne.add(md); }

  g.userData.height = H;
  // payload 一并导出：v87 补"飞船分离"节点需要拿到载荷体本身（此前只挂在整流罩内部）
  return { group: g, boosters, fairing, fairingHalves: [fairingL, fairingR], stageOne, payload, interstageY: SPLIT };
}

// —— 五星红旗星位：按《国旗制法说明》（1949）网格构造，**不凭印象画** ——
// 旗面长:高 = 3:2；把旗面分四象限，左上象限横划 15 等分、竖划 10 等分（全旗即 30×20）。
//   大星中心 = (5,5)，外接圆半径 3 等分（=旗高 3/10）；一个角尖正向上方。
//   四小星中心 = (10,2)(12,4)(12,7)(10,9)，半径 1 等分（=旗高 1/10），
//   且**每颗各有一个角尖正对大星中心**——这条最容易画错，故单独导出给断言复算。
// 坐标为旗面归一化（x 沿长边、y 自顶向下），旋转角为"第一枚角尖"的方向（画布坐标系，y 向下）。
export const FLAG_UNITS_X = 30, FLAG_UNITS_Y = 20;
export function flagStars() {
  const big = { x: 5, y: 5, r: 3 };
  const small = [[10, 2], [12, 4], [12, 7], [10, 9]].map(([x, y]) => {
    const rot = Math.atan2(big.y - y, big.x - x);      // 角尖指向大星中心
    return { x, y, r: 1, rot };
  });
  // 大星：一个角尖正上 → 画布坐标系里方向为 -90°
  return { big: Object.assign(big, { rot: -Math.PI / 2 }), small };
}

/** 画一枚五角星：outerR 外接圆半径，rot 为第一枚角尖方向（弧度，画布系） */
function starPath(x, cx, cy, outerR, rot) {
  const inner = outerR * 0.381966;                     // sin18/sin54：标准五角星内外径比
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : inner;
    const a = rot + i * Math.PI / 5;
    const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a);
    if (i === 0) x.moveTo(px, py); else x.lineTo(px, py);
  }
  x.closePath(); x.fill();
}

/** 国旗绘制：返回占图集宽度的比例 uw，供 UV/弧长换算（保证不被拉伸） */
function drawFlag(x, ox, oy, w, h) {
  x.save();
  x.fillStyle = '#de2910'; x.fillRect(ox, oy, w, h);   // 旗面红（GB 12982 通用红）
  x.fillStyle = '#ffde00';                             // 星黄
  const ux = w / FLAG_UNITS_X, uy = h / FLAG_UNITS_Y;
  const st = flagStars();
  starPath(x, ox + st.big.x * ux, oy + st.big.y * uy, st.big.r * Math.min(ux, uy), st.big.rot);
  st.small.forEach((v) => starPath(x, ox + v.x * ux, oy + v.y * uy, v.r * Math.min(ux, uy), v.rot));
  x.restore();
  return w;
}

/** CASC 圆标（示意：深蓝底 + 白字，非官方标志精确复刻；见 D-03 判读位置） */
function drawRoundel(x, ox, oy, w, h) {
  x.save();
  const cx = ox + w / 2, cy = oy + h / 2, r = Math.min(w, h) / 2;
  x.fillStyle = '#1b3a6b'; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
  x.strokeStyle = 'rgba(255,255,255,.85)'; x.lineWidth = r * 0.06;
  x.beginPath(); x.arc(cx, cy, r * 0.82, 0, Math.PI * 2); x.stroke();
  x.fillStyle = '#ffffff'; x.font = `bold ${Math.round(r * 0.52)}px system-ui, sans-serif`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('CASC', cx, cy + r * 0.02);
  x.restore(); return w;
}

/** 竖排文字（真实箭体上的"中国航天"为竖排）：返回实际占宽比例 */
function drawVertical(x, ox, oy, w, h, text, color) {
  const n = text.length, chH = h / (n * 1.25);
  x.save(); x.fillStyle = color || '#1b3a6b';
  x.font = `bold ${Math.round(chH)}px "Noto Sans CJK SC", "PingFang SC", system-ui, sans-serif`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  let maxW = 0;
  for (let i = 0; i < n; i++) {
    const m = x.measureText(text[i]).width; if (m > maxW) maxW = m;
    x.fillText(text[i], ox + w / 2, oy + chH * (i + 0.65));
  }
  x.restore(); return maxW;
}

// —— 贴花图集：N 条标识 → **每个宿主 1 张纹理 + 1 个合并 mesh**（同宿主多条标识共用 1 次 draw call）——
//      v101 两处修正：① 支持自定义绘制（国旗/圆标/竖排），并按 artwork 实际宽高反算弧长，杜绝拉伸；
//                    ② 支持 host（root/fairing/stage1）——原来所有贴花一律挂根组，助推器/一级分离后
//                       文字会留在原地悬空（同 v87"分离没做完"那一类）。

//      UV：u 只占圆周一小段（文字不环绕），v 取各自所在行；半径略大于父面 + polygonOffset → 不共面闪烁
function buildDecals(items, centerU) {
  const rows = items.length, RH = 128, W = 1024;
  if (!rows) return new THREE.Group();   // 无贴花 → 返回空组，避免 0 高度 canvas
  const cv = document.createElement('canvas'); cv.width = W; cv.height = RH * rows;
  const x = cv.getContext('2d');
  // 每条标识先在整行画布里按自身比例绘制，记下实际占宽比 aspectW——弧长据此反算，杜绝拉伸。
  const aspects = items.map((it, i) => {
    const oy = RH * i; let uw = 1;
    if (it.flag) { const w0 = RH * 1.5; uw = drawFlag(x, (W - w0) / 2, oy, w0, RH) / W; }   // 3:2，画布上就得是对的比例（贴到曲面还会再拉伸一次）
    else if (it.roundel) { drawRoundel(x, (W - RH) / 2, oy, RH, RH); uw = RH / W; }   // 正方形内容 → A=1，贴到弧面上才是正圆
    else if (it.vertical) uw = drawVertical(x, (W - W * 0.16) / 2, oy, W * 0.16, RH, it.text) / W;
    else { x.fillStyle = it.color || '#1b3a6b';
      x.font = `bold ${Math.round(RH * 0.6)}px "Noto Sans CJK SC", "PingFang SC", system-ui, sans-serif`;
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(it.text, W / 2, oy + RH / 2);
      uw = Math.min(1, x.measureText(it.text).width / W * 1.15); }
    return Math.max(0.02, uw);
  });
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({
    map, transparent: true, roughness: 0.7, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const CU = centerU === undefined ? 0.25 : centerU;   // v101：弧心默认朝 +X（实测 CylinderGeometry u=0.25 → +X，正面机位 sideStd 正对那面）
  // UV 窗口映射：mesh 是整圆柱（u∈[0,1]↔2π），第 i 行只在弧窗 CU±arcU/2 上显示画布内容，
  //   texU = 0.5 + d·(uw/arcU)（d 为绕回到弧心的最近距离），窗外固定采样内容边缘之外的透明像素。
  //   ——旧写法 texU = CU+(u−0.5)·arcU 把整圈映射到画布窄条，文字被摊成绕箭一周还拉伸变形。
  // 防包圆柱：arcU ≤ ARCMAX；超限则按比例缩 h（y 保持为行中心），保证横幅类标识贴在朝面的一段弧上。
  const ARCMAX = 0.42, meta = [];
  const geos = items.map((it, i) => {
    const uw = aspects[i], A = uw * W / RH;                     // artwork 宽高比
    const r = it.r + 0.012 * D;
    let h = it.h, arcU = A * it.h / (2 * Math.PI * r);
    if (arcU > ARCMAX) { h = ARCMAX * 2 * Math.PI * r / A; arcU = ARCMAX; }
    meta.push({ arcU: +arcU.toFixed(3), h: +h.toFixed(3), r: +r.toFixed(3), y: +it.y.toFixed(3) });
    const geo = new THREE.CylinderGeometry(r, r, h, 40, 1, true);
    const uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) {
      const u = uv.getX(k), v = uv.getY(k);
      let d = u - CU; if (d > 0.5) d -= 1; if (d < -0.5) d += 1;
      const cl = Math.max(-0.5, Math.min(0.5, d / arcU));       // 窗外钳到内容边缘再外挪一点取透明区
      const texU = Math.abs(d) > arcU / 2 ? 0.5 + (uw / 2 + 0.012) * Math.sign(d)
                                          : 0.5 + cl * uw;
      uv.setXY(k, texU, (rows - 1 - i + v) / rows);
    }
    geo.translate(0, it.y, 0); return geo;
  });
  const m = new THREE.Mesh(mergeGeometries(geos), mat);
  m.name = 'markings'; m.userData.rows = meta; m.userData.centerU = CU; return m;
}

function stripeTexture() {           // 红白方格点阵（img/5：助推器下部为稀疏方块，白底主导）
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const x = cv.getContext('2d');
  // 关键：底色画成不透明白漆。透明底会透出箭体背光阴面，红格坐在暗灰上
  // 就变成"黑色穿孔板"（v41 看图教训）。
  x.fillStyle = '#f2f3f4'; x.fillRect(0, 0, 64, 64);
  const cell = 32;                                            // 2x2 大格：远看是稀疏点阵
  for (let iy = 0; iy < 2; iy++) {
    for (let ix = 0; ix < 2; ix++) {
      if ((ix + iy) % 2 === 0) continue;                      // 棋盘：隔格填色
      x.fillStyle = '#d24b3a';
      x.fillRect(ix * cell + 6, iy * cell + 6, cell - 12, cell - 12);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 1.6);   // 周向 5 格：方块大而可辨
  t.colorSpace = THREE.SRGBColorSpace; return t;
}
