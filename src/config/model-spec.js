// src/config/model-spec.js
// 所有待确认参数的唯一入口。provenance 语义见 docs/decisions.md D-04：
//   MEASURED = 参考图像素量取（误差已标）｜INFERRED = 图判读推断｜ASSUMPTION = 纯假设，禁止出现在界面
//   （待补充：拿到官方三视图后重跑 tools/measure_ref.py，替换本文件数值）

export const SPEC = {
  target: 'CZ-10B',                 // ✅ P-01：长征十号乙（对外主名"长征十号乙 CZ-10B"）
  configBaseline: 'img/10.jpg',    // ✅ P-01：主构型参考（带水印社媒图 → 只取外形）
  escapeTower: false,               // INFERRED：img/10 头锥连续光滑，无逃逸塔
  boosterCount: 4,                 // INFERRED：前侧可见 2 + 中后侧见 1 → 对称推断为 4

  D_m: null,                      // （待补充 P-05）芯级直径 m；null → HUD 常驻"示意比例"水印
  H_over_D:        12.5,          // MEASURED img/5 + img/10（±0.8）
  fairingLenOverH: 0.385,         // MEASURED img/10（img/5 给 0.316）
  boosterLenOverH: 0.47,          // MEASURED img/10（img/5 给 0.44）
  maxWidthOverH:   0.235,         // MEASURED img/5 + img/10（±0.01）
  towerHOverH:     0.92,          // MEASURED img/5（单来源）——指**脐带塔**顶高
  tableHOverH:     0.09,          // MEASURED img/5（单来源）

  // —— P-16 素材到位（img/11 侧视 + img/12 仰视）新增：钢结构服务塔（照片里的蓝色巨型框式塔）——
  //    量取过程见 docs/ref-measure/11_tower_full_grid.png / 12_tower_full_grid.png。
  //    img/11 为长焦侧视，塔比箭离机位更近 → 原始像素比已按透视折减（±0.1~0.15）。
  mainTowerHOverH: 1.18,          // MEASURED img/11（塔顶高于整流罩顶；img/12 给 ≈1.05）
  mainTowerWOverH: 0.34,          // MEASURED img/11（三个开间，单来源 ±0.05）
  mainTowerDOverH: 0.26,          // INFERRED img/12（端面部分被箭体遮挡，按开间近正方形反推）

  boosterDiaOverCore: 0.72,       // ⚠️ ASSUMPTION：图判读被透视污染（近侧助推器视宽 > 芯级）
  fairingDiaOverCore: 1.05,       // ASSUMPTION：图上近等宽，观感取略大于芯级
  coreNozzles: 2,                 // ASSUMPTION（P-09）：img/10 仅见中央一对
  boosterNozzles: 1,              // ASSUMPTION（P-09）：每枚助推器可见 1
};

export const P = {              // provenance 标记，供自检与文案卡口使用
  ASSUMPTION: ['boosterDiaOverCore', 'fairingDiaOverCore', 'coreNozzles', 'boosterNozzles'],
  INFERRED:   ['escapeTower', 'boosterCount', 'mainTowerDOverH'],
};

export const D = 1;                                   // 场景单位：芯级直径
export const M_PER_D = SPEC.D_m ? SPEC.D_m / D : null;

// —— 派生尺度（全部以 D 为单位）——
export const H          = SPEC.H_over_D * D;                 // 全箭高
export const CORE_R     = 0.5 * D;
export const FAIRING_R  = 0.5 * SPEC.fairingDiaOverCore * D;
export const BOOSTER_R  = 0.5 * SPEC.boosterDiaOverCore * D;
export const FAIRING_L  = SPEC.fairingLenOverH * H;
export const BOOSTER_L  = SPEC.boosterLenOverH * H;
export const CORE_L     = H - FAIRING_L;                    // 整流罩以下箭体长
export const BOOSTER_RING_R = CORE_R + BOOSTER_R * 0.62;    // 助推器安装中心半径（略微嵌入芯级）
export const MAX_W      = SPEC.maxWidthOverH * H;           // 含助推器最大宽
export const TOWER_H    = SPEC.towerHOverH * H;         // 脐带塔顶高
export const TABLE_H    = SPEC.tableHOverH * H;
// 钢结构服务塔（蓝塔）体量：长轴沿"箭-塔连线"（照片里三个开间那一面朝向侧向），短轴为端面
export const MAIN_TOWER_H = SPEC.mainTowerHOverH * H;
export const MAIN_TOWER_W = SPEC.mainTowerWOverH * H;
export const MAIN_TOWER_D = SPEC.mainTowerDOverH * H;

// —— 竖向分层（防 z-fighting：层间距 ≥0.2·D，边界互不交叠）——
export const Y_GROUND = 0.0;      // 发射场地坪基准（陆域）
// 海平面必须**低于**地坪：滨海发射场的场地由填方/防浪堤抬高到高潮位之上。
// 原值 +0.45 会让海面盖过陆域，全景里表现为"远处一堵蓝墙、树插在水里"（v37 看图修正）。
export const Y_SEA    = -0.45;    // 海平面（仅在陆域之外可见，低于地坪）
export const Y_PIER   = 0.70;     // 固定墩台顶面（塔架基础）
export const Y_DECK   = TABLE_H;  // 活动发射平台台面 → 火箭尾端
export const GROUND_R = 130;      // 地面盘半径（超出即海）
