# 参考图判定表（可机读）

> 用途：M1 产出，供 `src/config/model-spec.js` 与占位符纪律检查引用。
> 字段说明：`role`=承担的唯一参考职责；`usableFor`=允许用途；`forbidden`=禁止用途。
> 详细肉眼描述见 `cz10b-技术方案.md` §4.1；比例量取图见 `ref-measure/`。

```yaml
- id: IMG01
  file: img/1.webp
  visibleMarks: ["CZ-7A", "国旗+CHN", "中国航天"]
  role: sideElevation          # 最干净的侧视立面
  usableFor: [轮廓控制点, 级段高度比参考, 涂装布局范式, 远景层次]
  forbidden: [型号构型依据, 官方尺寸]     # 图上标 CZ-7A，非本模型目标型号
- id: IMG02
  file: img/2.jpeg
  visibleMarks: ["中国载人航天", "LONG MARCH", "CASC圆标"]
  role: escapeTowerDetail
  usableFor: [逃逸塔形态, 载人标识样式, 垂直总装厂房氛围]
  forbidden: [整体比例量取]              # 无完整箭体与塔架
- id: IMG03
  file: img/3.webp
  visibleMarks: ["JOVO九丰能源(第三方广告)", "LONG MARCH", "CASC圆标", "中国航天"]
  role: gantryStructure        # 商业发射场塔架结构
  usableFor: [桁架杆件密度, 平台层布置, 仰视透视]
  forbidden: [比例量取(强透视), 第三方广告标识还原]
- id: IMG04
  file: img/4.webp
  role: ascentAppearance
  usableFor: [上升段表面结霜观感, 尾焰亮度层次]
  forbidden: [结构细节, 比例量取]
- id: IMG05
  file: img/5.webp
  role: padInitialState        # ★ 在架初始状态与场景层次主参考
  usableFor: [平台形态, 塔箭相对位置, 地平线与植被层次, 比例量取基准(远摄近正交)]
  forbidden: [细部结构]                # 距离远，细部不可辨
- id: IMG06
  file: img/6.png
  role: twinTowerLookUp
  usableFor: [双塔环抱空间关系, "塔顶仰视"机位构图]
  forbidden: [比例量取(强透视+低分辨率)]
- id: IMG07
  file: img/7.png
  role: ignitionFxReference    # ★ 点火起飞特效参考
  usableFor: [烟色分层(黄褐+白), 地面反光, 灯光点, 起飞瞬间节奏]
  forbidden: [发射场环境复用(戈壁场景，与P-07需区分)]
- id: IMG08
  file: img/8.png
  visibleMarks: ["CZ-9", "中国航天"]
  role: multiNozzlePlume
  usableFor: [多喷口尾焰亮度关系]
  forbidden: [型号构型依据, 官方尺寸]     # CZ-9 概念图
- id: IMG09
  file: img/9.webp
  role: trailSmoke
  usableFor: [上升尾迹形态(倾斜/扩散/变淡)]
  forbidden: [细节, 比例量取(低分辨率)]
- id: IMG10
  file: img/10.jpg
  visibleMarks: ["长征十号乙 CZ-10B（天马）", "2026.07.10 首飞成功", "全球首次一级网系回收", "领航者号"]
  provenance: 带水印社交媒体信息图（疑似渲染合成），未经权威核实   # ← P-02 只写通识
  role: configurationBaseline      # ✅ P-01 已确认目标为 CZ-10B → 本图升为构型基线（见 D-01/D-03）
  confirmedBy: [P-01]
  judgement:                      # 像素判读，底图见 ref-measure/10_*.png
    escapeTower: false            # INFERRED 头锥连续光滑，无逃逸塔
    boosterCount: 4              # INFERRED 前侧可见2 + 中后侧1 → 对称推断
    marksOnCore: [国旗, CASC圆标, "中国航天竖排", 红色人字标记(整流罩底框附近)]
    marksLower: ["长征十号乙竖排"]
    flightTiltDeg: 3.2           # 起飞画面姿态；初始在架态取垂直
    visibleNozzles: {core: 2, perBooster: 1}   # 其余被尾焰遮蔽 → 总数仍未知(P-09)
    invalidRatio: boosterDiaOverCore   # 近侧助推器视宽>芯级，透视污染 → 禁用为事实
  usableFor: [构型基线, 外形轮廓, 标识位置, 高度方向比例量取]
  forbidden: [尺寸数据, 日期与任务结论对外引用, "全球首次/网系回收"表述, 直径比事实依据]
- id: IMG11
  file: img/11.webp
  visibleMarks: ["第三方企业广告(蓝底白标，字样不还原)"]
  provenance: 现场照片（用户提供，P-16 素材）        # ← D-21：塔架升档依据
  role: serviceTowerStructure      # ★ 钢结构服务塔形态与开间层数主参考
  judgement:                      # 像素判读，底图见 ref-measure/11_*.png
    towerCount: 3                # 服务塔（蓝）+ 脐带塔（灰，贴箭）+ 锥形避雷塔
    mainTowerHOverRocket: 1.18   # MEASURED ±0.12；长焦侧拍、塔更近相机 → 像素直读 1.36 已按透视修正
    mainTowerWOverRocket: 0.34   # MEASURED ±0.05
    mainTowerDOverRocket: 0.26   # INFERRED（端面短轴被箭体部分遮挡）
    baysX: 3                     # 宽面三开间；竖向约十层
    columnStyle: squareBox       # 方柱（角柱最粗），非圆管
    braceStyle: singleDiagonal   # 每间单斜、逐层交替；端面 X 撑
    innerPlatforms: true         # 每层内向工作平台 + 三面护栏
    shaftWall: lightGray         # 塔内浅灰井道壁
    ductsOnFarSide: 2            # 两根竖向锈色管道贴远侧立面
    topHoardingLevels: 2         # 顶部两层整幅封板（广告位）
    umbTowerHOverRocket: 0.80    # MEASURED（img/12 同口径互证）
  usableFor: [服务塔形态, 开间与层数, 杆件形式, 平台与护栏做法, 塔顶封板做法, 高度方向比例量取]
  forbidden: [官方尺寸数据, "JOVO/九丰能源"等第三方标识还原, 广告标语文字复用]
- id: IMG12
  file: img/12.webp
  visibleMarks: ["箭体竖排型号字样", "第三方企业广告(不还原)"]
  provenance: 现场照片（用户提供，P-16 素材）
  role: towerRocketRelationship   # ★ 塔箭相对位置 + 工位仰视透视
  judgement:                      # 底图见 ref-measure/12_*.png
    mainTowerHOverRocket: 1.05   # 仰视强透视，仅作下界互证（取 IMG11 的 1.18）
    umbTowerTopAtFairingMid: true     # 脐带塔顶约在整流罩中段
    armCableBundles: true      # 摆杆端部成束黑色脐带缆
    tableTiers: 2              # 橙色台体上下两层挑台 + 转角斜楼梯
    underDeckPipeRack: true    # 台下横向管廊与水平罐体
  usableFor: [塔箭相对位置, 脐带塔摆杆做法, 发射台侧立面层次, 仰视机位构图]
  forbidden: [比例量取(强透视), 第三方标识还原, 官方尺寸数据]
```

## 量取基准声明

- 构型基线：**IMG10**（P-01 确认后升级）；箭体量取来源：**IMG05**（远摄、近似正交）与 **IMG10**（仅高度方向可用）。
- 两来源在"含助推器最大宽/全箭高""整流罩长/全箭高""助推器长/全箭高"上一致；
  在"助推器直径/芯级直径"上**互斥且均受污染** → 该项在 `model-spec.js` 中保持 `null`。
- 塔架量取来源：**IMG11**（长焦侧拍，透视修正后可用）与 **IMG12**（仰视，仅作下界互证）。
  两图对"服务塔顶是否高出箭顶"结论一致（是），故 `mainTowerHOverH=1.18` 取 IMG11 值并标注 ±0.12。
- 任何写入界面的米制数字，必须能在本表 + `ref-measure/` 中找到来源，否则由
  `tools/check-placeholders.mjs` 拦截。


## P-16 已到位 / P-17 仍缺：升降档记录（D-20 → D-21）

| 对象 | 需要的素材 | 实际依据 | provenance | 允许对外表述 |
| --- | --- | --- | --- | --- |
| 服务塔形态（开间、层数、杆件、平台、封板） | P-16 近景照片组 | **IMG11 + IMG12**（D-21 升档） | **MEASURED**（端面短轴 INFERRED） | 「形态依据现场照片判读」；仍禁止「官方尺寸 / 精确复刻」 |
| 脐带塔与摆杆、缆束 | P-16 近景照片组 | **IMG12**（+ IMG11 侧视） | **MEASURED** | 同上 |
| 发射台侧立面（挑台、楼梯、管廊、罐体） | P-16 近景照片组 | **IMG12** | **MEASURED**（层数为判读） | 同上 |
| 园区布局（总装厂房、转运路、海岸线相对位置） | P-17 场地平面或正射图 | IMG05/IMG03 远景观感 + 滨海发射场通用常识 | **INFERRED**（维持 D-20） | 「场地布局为示意，非实测」（界面常驻脚注） |

> 缺图**不阻塞开发**：几何按可调常量组织，素材到位后可原位升档（本轮 P-16 即走此通道）。
