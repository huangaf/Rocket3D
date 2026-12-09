# 长征十号乙（CZ-10B）3D 仿真科普模型 — 技术方案

> 配套文档：`cz10b-产品方案.md`（范围与占位符清单）、`cz10b-开发实施步骤.md`（任务拆分）
> 本方案中所有几何数值均为**占位尺度或照片相对比例**，不是官方数据。

---

## 1. 技术栈选型

### 1.1 候选对比

| 方案 | 组成 | 适用条件 | 代价 |
| --- | --- | --- | --- |
| **A（推荐）** | **Three.js r169 + 原生 ES Module**，依赖内置 `vendor/`（importmap），开发期 Vite，交付可退化为纯静态目录 | 单页科普展品、离线运行、程序化几何为主、需要长期可维护的小团队 | 粒子/后期效果需自己写（工作量可控） |
| B | React + React Three Fiber + drei | UI 复杂（多页面、大量表单/状态同步）、团队已用 React | 构建链变重、包体增大、离线内嵌麻烦；本项目 UI 很轻，收益不足 |
| C | Babylon.js（自带 ParticleSystem、后期管线、物理） | 需要大量体积特效或内建物理交互 | 生态与既有代码复用度低、离线依赖更大（约 3–8 MB） |
| D | Unity/Unreal → WebGL / WebGPU 导出 | 展厅超高清大屏、影视级体积光与烟雾、有原生引擎团队 | 首包几十至数百 MB、启动慢、迭代成本高、Web 端兼容坑多 |

**结论：采用 A。**
理由：① 火箭是**轴对称 + 格构钢结构**，用 `LatheGeometry`/`CylinderGeometry` + 杆件合并即可高质量还原，不需要外部美术资产管线；② `OrbitControls` 直接满足缩放/旋转/多角度全部 P0 交互；③ 本机已有同族 Three.js 项目跑通"离线 vendor + 静态服务 + 自证出图"整套链路，可直接复用工程经验与脚本；④ 若后续要做展厅大屏版，Three.js 也能通过画质档位升级承接，不必换引擎。

### 1.2 具体选型清单

| 层 | 选择 | 说明 |
| --- | --- | --- |
| 渲染 | Three.js **r169**（WebGL2，`WebGLRenderer({ antialias:true, powerPreference:'high-performance' })`） | 离线内置 `vendor/three.module.js` + `vendor/jsm/controls/OrbitControls.js` |
| 相机 | `PerspectiveCamera(fov=38, near=0.05·D, far=4000·D)` | D 为占位尺度单位（见 §2）；far 需覆盖爬升后距离 |
| 光照 | `HemisphereLight` + `DirectionalLight`(带阴影，仅箭体与平台投影) + 点火时 `PointLight`×2（尾焰） | 阴影贴图 1024，仅一档；低端机关闭 |
| 材质 | `MeshStandardMaterial` 为主；尾焰/烟用加色混合的 `PointsMaterial` / `SpriteMaterial` | **不使用自定义 GLSL 粒子**（同族项目踩过 WebGL2 下整团不渲染、且无报错的坑） |
| 交互动画 | `OrbitControls`（阻尼开启）+ 自研轻量补间（无 GSAP 依赖，~60 行） | 相机预设飞行、发射跟随 |
| 时间轴 | 自研 `LaunchDirector`（状态机 + 关键帧表，见 §6） | 不引入动画库，便于加"节点定格/慢放"（P1） |
| UI | 原生 DOM + CSS（HUD、按钮、字幕、讲解卡） | 不引框架；DOM 便于中文排版与无障碍 |
| 资源格式 | 几何：优先程序化；外部模型统一 **glTF 2.0（.glb）+ Draco**，贴图 **KTX2/WebP** | 仅在 P-14 确认提供模型时启用外部通道 |
| 开发服务 | `tools/shot_server.py`（no-store 静态服务 + 截图回传），端口 **8920** | 沿用同族项目约定（Eiffel=8900、JetEngine=8910），便于并存 |
| 语言/构建 | JavaScript ES2022（无 TS 编译步骤）；如需 TS 可后置 | 降低离线交付与展馆部署复杂度 |

---

## 2. 尺度、坐标与占位约定（关键工程纪律）

**问题**：参考照片里没有已知长度参照物，官方尺寸尚未提供（P-05）。

**做法**：全部几何用**相对比例 + 单一占位尺度单位 D**（D = 芯级直径）生成，禁止在源码里写死米制数字。

```js
// src/config/model-spec.js —— 所有待确认参数的唯一入口
// provenance 语义（见 docs/decisions.md D-04）：
//   MEASURED = 参考图像素量取（已标误差）
//   INFERRED = 由图判读推断（推理链在 decisions.md）
//   ASSUMPTION = 纯假设，仅用于占位观感，禁止出现在界面文案中
export const SPEC = {
  target: 'CZ-10B',            // ✅ P-01：长征十号乙（天马）—— 对外主名用"长征十号乙 CZ-10B"
  configBaseline: 'img/10.jpg',// ✅ P-01：主构型参考（含水印社媒图，仅取外形）
  escapeTower: false,          // INFERRED：img/10 头锥连续光滑，无逃逸塔
  boosterCount: 4,             // INFERRED：前侧可见 2 + 中后侧见 1 → 对称推断为 4
  D_m: null,                   // （待补充 P-05）芯级直径 m；null → HUD 常驻"示意比例"水印
  H_over_D: 12.5,              // MEASURED img/5+img/10（±0.8）
  fairingLenOverH: 0.385,      // MEASURED img/10（img/5 给 0.316，取基线图值）
  boosterLenOverH: 0.47,       // MEASURED img/10（img/5 给 0.44）
  maxWidthOverH: 0.235,        // MEASURED img/5+img/10（±0.01）
  towerHOverH:    0.92,        // MEASURED img/5（单来源，待 P-06）
  boosterDiaOverCore: 0.72,    // ⚠️ ASSUMPTION：图判读被透视污染（近侧助推器视宽>芯级），禁用为事实
  fairingDiaOverCore: 1.05,    // ASSUMPTION：图上近等宽，观感取略大于芯级
  coreNozzles: 2,              // ASSUMPTION（P-09）：img/10 仅见中央一对，其余被尾焰遮蔽
  boosterNozzles: 1,           // ASSUMPTION（P-09）：每枚助推器可见 1
};
export const D = 1;                       // 场景单位：芯级直径
export const M_PER_D = SPEC.D_m ?? null; // 米制换算系数；null → 界面显示"示意比例"
```

- **坐标系**：Y 轴向上；原点 = 活动发射平台台面上表面中心。箭体尾端坐在 `y = 0`（支撑座另计）。
- **距离参数全部用 D 表达**：相机 `minDistance = 2.5·D`，`maxDistance = 60·D`，塔架半径 ≈ `1.6·D`。
- **地面分层高度规则（防 z-fighting）**：所有近地平面层间距 ≥ `0.2·D`，且大面片边界互不重叠（同族项目曾因此出现"跟着相机转的同心圆环"）。

---

## 3. 场景结构（Scene Graph）

```
scene
├─ skyGroup                 天穹渐变球 + 云片 + 远处海天线（img/1、img/5 有海天线，P-07 待定）
├─ groundGroup              地形盘、发射区地坪、道路、植被剪影（img/5 的椰林带）、远景建筑剪影
├─ padGroup                 —— 发射架系统（"已装车在架"的骨架）
│  ├─ tableGroup            活动发射平台：橙色台体 + 护栏 + 横幅/国旗位 + 支撑座（img/5 底部）
│  ├─ umbTowerGroup         脐带塔：主桁架（杆件合并）+ 平台层 + 摆杆/脐带（img/5、img/1、img/3）
│  ├─ rotPlatformGroup      回转/环抱工作平台：两半桁架 + 各层甲板（img/3、img/6）
│  ├─ lightningMastGroup    避雷塔（img/1、img/5 的细格构塔）
│  └─ floodlightGroup       照明桅杆/灯架（夜间版 P1）
├─ rocketGroup              —— 唯一沿 +Y 位移的根节点（起飞 = 整组平移，子结构刚性）
│  ├─ coreStage             芯级：主体圆柱 + 箱底/裙段 + 纵连管路（img/1、img/3 可见纵向管带）
│  ├─ boosterGroup[0..n]    助推器：头锥（Lathe）+ 柱体 + 尾裙 + 栅格/斜纹涂装带
│  ├─ interstage            级间段（含 img/1、img/5 可见的格栅/斜纹过渡）
│  ├─ fairingGroup          整流罩：冯·卡门/圆锥头锥 + 罩体 + 分离环刻线
│  ├─ escapeTowerGroup      （可选，P-01）逃逸塔：img/2、img/6、img/7、img/9 顶部可见此类构型
│  ├─ enginesGroup          喷管阵列（数量 = P-09，未确认前用占位）
│  └─ markingsGroup         标识层：国旗、"中国航天"、CASC/长征标志（P-08 未授权前用占位文字）
├─ fxGroup                  —— 特效（不参与拾取）
│  ├─ flameGroup            尾焰：加色锥体 + 内芯亮核，按喷口数复制
│  ├─ smokeSystem           Points 粒子：塔底翻涌烟 + 上升尾迹烟
│  ├─ heatHazeGroup         （P1）热浪/扰动，用少量加色片近似
│  └─ waterMistGroup        （P1）大水量水雾（IMG/7 可见塔底大量白烟与水汽）
└─ helperGroup              开发期：网格、坐标轴、包围盒（发布时由 ?debug=0 关闭）
```

**Draw call 策略**：格构塔/平台杆件用 `BufferGeometryUtils.mergeGeometries` 合并为**每个桁架 1 个 mesh**；箭体各段独立（便于 P1 分离动画与拾取）。目标：整场 **≤ 45 draw call**，三角面 **≤ 25 万**（软件渲染也能交互；同族项目实测 18 draw call / 9.4 万面、28 draw call / 28.7 万面均可流畅）。

---

## 4. 参考图片使用方案（`img/`，共 10 张）

### 4.1 逐图判定：能用来做什么，不能用来做什么

| 文件 | 画面内容（我实际看到的） | 可用作 | **不可用作** |
| --- | --- | --- | --- |
| `1.webp` (799×1200) | 全箭侧视，箭体可见 **"CZ-7A"** 字样、国旗+CHN、"中国航天"竖排；右侧白色高大固定塔 + 橙色工作平台，背景细格构避雷塔、蓝色桁架塔、海天线 | **最干净的侧视立面**：级段高度比、助推器外形、纵向管带、涂装布局范式；发射场远景层次（海天线+植被+塔群） | 型号与 P-01 目标不一致 → **不得**据此确定 CZ-10B 构型 |
| `2.jpeg` (954×1834) | 顶部**逃逸塔**（斜置喷口）+ 整流罩 + "中国载人航天"标志、"LONG MARCH"、CASC 圆标；背景为带百叶的大厂房，绿色吊带斜穿（吊装状态） | 逃逸塔/整流罩细部形态、载人型号标识样式、垂直总装厂房氛围 | 无完整箭体与塔架，**不能**用于整体比例 |
| `3.webp` (1200×1800) | 仰视：白色箭体（"LONG MARCH" 70 周年红色标志、CASC 圆标、"中国航天"竖排）+ 左侧深色格构塔与平台，右侧蓝色桁架塔带 **"JOVO 九丰能源"** 广告 | **商业发射场塔架结构参考**：桁架杆件密度、平台层布置、仰视透视感；涂装元素 | 广告标识属第三方，**不还原**（除非 P-08 允许）；仰视透视大 → **不能**量比例 |
| `4.webp` (1115×1157) | 纯蓝天飞行中单芯级箭体，国旗+CHN 头锥，尾焰与贴附白烟 | **上升段外观参考**：箭体表面结霜/白雾观感、尾焰形态与亮度层次 | 无塔架；视角单一 |
| `5.webp` (1200×799) | 远景：全箭坐落**橙色活动发射平台**（红色横幅+国旗），左侧脐带塔，背景椰林带、海天线、厂房 | **在架初始状态与场景层次的主参考**：平台形态、塔箭相对位置、地平线/植被/远景建筑关系；比例量取基准（远摄近似正交） | 距离远，细部结构不可辨 → 细部需 P-06 补充 |
| `6.png` (480×610) | 从两座蓝色桁架塔之间仰视带逃逸塔的箭体，下方橙色平台与巨幅国旗 | 环抱式/双塔布置的空间关系、仰视构图（对应"塔顶仰视"机位） | 强透视 + 低分辨率 → **不能**量比例 |
| `7.png` (513×500) | 夜间/低光点火起飞瞬间：箭体已离地，塔架在右，塔底大量黄褐色烟尘 + 白色水汽，灯架亮 | **点火起飞特效参考**：烟色分层（底部黄褐 + 上部白）、地面反光、灯光点 | 另一发射场风格（戈壁），与 P-07 场景选择需区分 |
| `8.png` (984×800) | 飞行中箭体，可见 **"CZ-9"** 字样、"中国航天"、四枚助推器斜置视角 | 尾焰与多喷口亮度关系参考 | 型号为 CZ-9 概念图 → **不得**用于 CZ-10B 构型 |
| `9.webp` (500×750) | 飞行中带逃逸塔箭体，"LONG MARCH"标志，长尾焰与烟迹 | 上升段烟迹形态（倾斜、扩散、变淡）参考 | 低分辨率；型号未标 |
| `10.jpg` (700×839) | **唯一显式标注"长征十号乙 CZ-10B（天马）"** 的信息图：起飞的火箭 + "2026.07.10 首飞成功""一子级海上垂直回收""全球首次一级网系回收" + "领航者号"回收船三格流程 | ✅ **P-01 已确认目标型号 → 本图升级为构型基线（configurationBaseline）**：无逃逸塔、钝头整流罩、助推器 4 枚（对称推断）、标识布置与高度方向比例均据此判读（见 D-03） | 仍**不得**作为尺寸与日期/任务结论的依据（P-02 只写通识）；其上文字表述全部进文案黑名单 |

### 4.2 建模参考（形状还原路径）

1. **轴对称件**（整流罩、助推器头锥、芯级裙段）：用 `img/1` 侧视立面勾轮廓 → 采样成控制点数组 → `LatheGeometry` 旋转成型。这是还原度最高、成本最低的一条路。
2. **格构钢结构**（脐带塔、回转平台、避雷塔）：以 `img/3`、`img/6` 的杆件密度与层数为视觉基准，用"竖杆 + 环梁 + X 形斜撑"参数化生成器 `lattice()`（同族 EiffelTower3D 已验证的做法：控制构件粗细下限，避免远看糊成线）。
3. **活动发射平台**：以 `img/5` 底部橙色台体为准 —— 箱型台体 + 四周栏杆 + 端部支撑座 + 横幅贴图位。
4. **涂装/标识**：不做照片级 UV 展开，改用**局部贴花（decal）或 Canvas 生成贴图**：国旗、竖排"中国航天"、CASC 圆标、助推器红白斜纹带；素材未授权（P-08）时先以纯色块 + 占位文字替代。

### 4.3 贴图参考（材质观感，非照片贴图）

| 部位 | 从图片得到的观感 | 材质参数方向 |
| --- | --- | --- |
| 箭体主色 | 白偏冷灰，受光面亮、背光面带蓝（天光） | `#eef1f4`，roughness 0.55–0.7，metalness 0.05 |
| 助推器/级间段斜纹带 | 红白相间小方格带（`img/1`、`img/5`） | Canvas 程序化生成条纹贴图，repeat 沿高度 |
| 橙色平台/塔架局部 | 高饱和橙（`img/5`、`img/3` 平台） | `#e0641c`，roughness 0.75 |
| 蓝色桁架塔（商业发射场） | `img/3`、`img/6` 的亮蓝 | `#2f74c0`（是否采用取决于 P-07） |
| 尾焰核心 | 白热 → 橙黄 → 边缘淡出（`img/4`、`img/8`） | 加色混合双层锥：内核 `#fff7e0`、外焰 `#ff9a3c` |
| 烟云 | 塔底黄褐 + 上层白（`img/7`），上升段为纯白（`img/9`） | Points 顶点色：底部 `#b58a5a` → 顶部 `#ffffff`，透明度随生命衰减 |

### 4.4 场景比例参考（地面关系）

- `img/5`：箭体总高约占画面高度 0.74，椰林树冠线位于箭头尖下方约 `0.83·H` 处 → **在架时箭顶远高于周围林线**，据此设定地形尺度与相机高度感。
- `img/1`：塔群（避雷塔、蓝色桁架塔）与箭体的远近层次 → 场景中至少铺 3 层景深（近：平台；中：塔架/厂房；远：海天线）。

### 4.5 已完成的相对比例量取结果（本次实际产出）

工具：`tools/measure_ref.py` → 输出 `docs/ref-measure/*.png`（全图像素网格 + 关键区局部放大），可在图上直接复核。

以"箭头尖 → 活动发射平台台面"定义为 `H`：

| 量取项 | img/5（远摄，近正交） | img/10（信息图） | 采用值（占位） | 结论 |
| --- | --- | --- | --- | --- |
| H（像素） | 592 px（y≈98→690） | 490 px（y≈205→695） | — | 两图分别归一，不直接比绝对值 |
| 芯级/整流罩直径 ÷ H | 50 px → **0.084** | ≈35–39 px → 0.071–0.080 | **0.08**（细长比 ≈ 12.5） | 两图吻合，可用 |
| 含助推器最大宽 ÷ H | 134 px → **0.226** | ≈118 px → 0.24 | **0.235 ± 0.01** | 两图吻合，可用 |
| 整流罩长 ÷ H | y≈98→285 → **0.316** | y≈205→395 → 0.388 | **0.36 ± 0.04** | 有差异，取中值并标误差 |
| 助推器长 ÷ H | y≈430→690 → **0.44** | y≈467→695 → 0.465 | **0.45 ± 0.02** | 两图吻合，可用 |
| 脐带塔顶高 ÷ H（自台面） | y≈148 → **0.92** | 无塔架 | **0.92 ± 0.03** | 单来源，需 P-06 复核 |
| 活动发射平台结构高 ÷ H | ≈55 px → **0.09** | 无平台 | **0.09 ± 0.02** | 单来源 |
| 助推器直径 ÷ 芯级直径 | 34–52 px → **0.7–1.0**（受遮挡与透视污染） | ≈38–43 px → 1.0–1.2（合成图失真） | **null（不可用）** | ⚠️ 两来源互斥 → **必须等 P-01/P-05** |

> 交叉校核结论：**高度方向比例两图一致，可放心用于占位建模**；**直径方向（尤其助推器与芯级的粗细比）两来源互相矛盾且受透视/合成失真污染，禁止用于建模**，这正是必须拿到官方三视图的原因。

### 4.6 参考图使用总原则

1. **文字与数字**：`img/1`="CZ-7A"、`img/8`="CZ-9"、`img/10`=社媒信息图 → 三者的型号文字**都不得**作为本模型构型或数据依据。
2. **一图一职责**：每张图只承担一类参考（立面 / 塔架 / 特效 / 场景层次），避免把不同型号的特征混进同一台模型。
3. **可追溯**：`docs/ref-measure/` 与 `docs/参考图判定.md`（可选）保存量取过程，任何比例值都能回指到具体像素坐标。

---

## 5. 交互实现方案

### 5.1 缩放 / 旋转 / 平移（OrbitControls 配置）

```js
// src/main.js（骨架）
import * as THREE from 'three';
import { OrbitControls } from '../vendor/jsm/controls/OrbitControls.js';

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;   controls.dampingFactor = 0.065;
controls.target.set(0, 6 * D, 0);          // 注视箭体中段（H≈12.5D 的中点偏上）
controls.minDistance = 2.5 * D;           // 防穿入箭体
controls.maxDistance = 60 * D;           // 全景上限（爬升阶段动态放宽，见 §5.4）
controls.minPolarAngle = 0.12;          // 限制正上方俯视跳变
controls.maxPolarAngle = Math.PI / 2 - 0.03;   // 钳制在地平线之上，防穿地
controls.rotateSpeed = 0.85;  controls.zoomSpeed = 1.0;
controls.enablePan = true;    controls.panSpeed = 0.6;   // 右键平移，可关闭
controls.screenSpacePanning = false;                       // 平移沿地面，符合观展直觉
```

- **滚轮缩放** = 相机 dolly（真透视，不是 FOV 缩放），观感符合"走近看"。
- **左键旋转** = 球坐标轨道；水平方向不加限制（360°），俯仰钳制。
- **触屏**：OrbitControls 原生支持单指转 / 双指捏合缩放，无需额外代码；展厅触控需加大按钮（P-13）。

### 5.2 多角度观察：机位预设 + 补间飞行

```js
// 单位均为 D；数值随 P-05/P-06 确认后的尺度联动
const VIEWS = {
  overview:   { pos:[ 26, 14,  30], tgt:[0, 6.5, 0] },   // 全景（塔+箭+平台同框）
  sideStd:    { pos:[ 30,  7.5,  0], tgt:[0, 6.0, 0] },   // 侧面标准照
  towerNear:  { pos:[ -9, 10.5, 7], tgt:[-2, 8.0, 0] },   // 塔架近景（看脐带/平台）
  engineClose:{ pos:[  5,  1.2, 6], tgt:[0, 0.8, 0] },     // 箭尾发动机特写
  lookUp:     { pos:[ -4,  0.8, 4], tgt:[-1, 12.0, 0] },   // 塔顶仰视
  birdseye:   { pos:[ 10, 24,  16], tgt:[0, 8.0, 0] },     // 高空俯视
};

function flyTo(view, dur = 1200) {         // easeInOutCubic，用户手势立即打断
  const p0 = camera.position.clone(), t0 = controls.target.clone();
  anim = { start: performance.now(), dur, tick(k) {
    camera.position.lerpVectors(p0, new THREE.Vector3(...view.pos.map(v => v*D)), k);
    controls.target.lerpVectors(t0, new THREE.Vector3(...view.tgt.map(v => v*D)), k);
  }};
}
renderer.domElement.addEventListener('pointerdown', () => { anim = null; }); // 手势打断
```

### 5.3 发射动画触发方式

| 通道 | 实现 |
| --- | --- |
| 主按钮 | `#btn-ignite`：点击进入 `ARMED → COUNTDOWN(3,2,1) → IGNITION → LIFTOFF → CLEAR_TOWER → CLIMB` |
| 键盘 | `空格` = 点火；`Esc` = 复位（回到在架状态并恢复默认机位） |
| 自动导览（P1/P2） | `#btn-tour`：无人值守循环，页面不可见（`visibilitychange`）时自动暂停 |
| 参数化触发 | `?auto=1` 页面加载后自动点火（供展厅部署与自动化截图测试） |
| URL 直达状态 | `?stage=liftoff` 直接跳到某节点（便于评审与调试） |

### 5.4 发射中的相机策略

```
COUNTDOWN / IGNITION : 保持用户当前机位（不抢镜头），仅加轻微手持抖动
LIFTOFF (前 2 s)     : controls.enabled = false，相机保持不动（塔架作前景参照，最能体现"起飞"）
CLEAR_TOWER          : 相机 elevation 开始跟随目标仰角，阻尼跟随；距离按 H 的倍数缓慢放宽
CLIMB              : target 锁定 rocketGroup.position；maxDistance 临时放宽至 200·D
任意时刻用户输入      : anim=null + controls.enabled=true → 交还控制权（飞行继续）
```

### 5.5 部件拾取与讲解卡（P1 / F8）

```js
const ray = new THREE.Raycaster();
canvas.addEventListener('pointerdown', e => {
  if (dragging) return;                       // 区分拖拽与点击（阈值 >6px 视为拖拽）
  ray.setFromCamera(ndc(e), camera);
  const hit = ray.intersectObjects(PICKABLE, true)[0];   // PICKABLE = 箭体段/塔架/平台
  if (hit) showCard(hit.object.userData.partId);          // 由 src/config/parts.js 元数据驱动
});
```

部件文案与锚点集中在 `src/config/parts.js`（同族 JetEngine3D 验证过"元数据表驱动标注/讲解/爆炸图，新增部件不改 UI 代码"的做法）。

---


**已知缺陷（`shot_boosterSep.jpg` 取证 → v23 已修距离/仰角策略，地裙渐变待 W4）**：现有跟随相机把距离与仰角做成"随时间线性增大"，箭体升到上百 D 高度后视角变成**高空俯视地球弧面**——分离动作完全看不见，地平线脱离画面。修复方向（列入 W2 三段镜头脚本）：
- ✅ 已实现：相机距离按事件切换目标值（巡航 `26→40·D` 随高度缓增，分离事件收到 **9·D** 特写），用 `lerp(2.2/s)` 平滑；分离期间仰角压到 `dir.y≈0.14` 侧视。
- 分离期间压低视线仰角（`dir.y ≈ 0.15`），保证箭体横在画面中部而非缩成一个小点；
- 过渡用 `lerp`（系数 ~2/s），避免机位跳变；
- 过渡期间仍受 `clampGround()` 约束，禁止穿地。

**W2 镜头待办（v25 取证 `shot_fairingSep.jpg` 复盘）**：
- 特写机位应**垂直于分离轴**：当前相机在 `(+X,+Z)` 方向，而两半沿 ±X 张开 → 一半冲向相机（右下角过大且出画）。改为从 ±Z 侧看，两半左右对称张开、构图稳定；
- 占位器体配色偏深（像一根黑棍），改浅灰并放缓锥角，避免误读为"箭体断了"；
- 分离瞬间补一次性烟脱（复用粒子池 ~40 粒），否则"啪"地分开缺少物理事件感。

**附带观感问题（同批修）**：高空俯视时地坪圆盘边缘与海面硬接、棕榈树看似悬浮。对策：给 ground 外缘加一圈渐变裙（顶点色 alpha 过渡到海色），并把植被半径收到 `0.50–0.80·GROUND_R` 且在地盘内；或让相机仰角在高空段保持 ≥25°，使地平线留在画面下三分之一。

## 6. 动画与特效实现

### 6.1 时间轴（`LaunchDirector`）

```js
// src/launch.js —— 关键帧表驱动；时间值以 H 与"秒"表达，节奏可调
const TIMELINE = [
  { id:'armed',     t:0.0 },   // 待机：允许检查、绕看
  { id:'countdown', t:0.0, dur:3.0 },
  { id:'ignition',  t:3.0, dur:1.2 },   // 火焰建立、烟雾起量、灯光
  { id:'liftoff',   t:4.2 },            // 离架：位移从 0 开始
  { id:'clearTower',t:9.5 },           // 越过塔顶（依据 towerH/H≈0.92 的位移关系）
  { id:'climb',     t:9.5 },           // 自由爬升
  { id:'complete',  t:30.0 },          // （待补充 P-03：是否延长/加分离节点）
];

// 位移：先慢后快，符合真实起飞观感（近似 a·t² + 起始小延迟）
function rocketAltitude(tSec) {         // 返回以 D 为单位的高度
  const t = Math.max(0, tSec - 4.2);
  return Math.min(0.5 * A_LIFT * t * t, V_MAX * t);   // A_LIFT、V_MAX 为可调常量（占位）
}
```

- **确定性**：全部动画由 `tSec` 单参数决定（不依赖帧号），因此可**慢放、定格、跳转、复现**，也让自动化截图稳定。
- **复位**：`tSec=0` + 机位回 `overview` + FX 粒子池清空。

### 6.1b 分离事件表（P-03 = B 已确认，见 D-05）

时间轴从"线性参数函数"升级为**事件表驱动**，这是把 90 s 完整版（含分离）做稳的关键：

```js
// src/config/timeline.js —— 所有 t 均为 ASSUMPTION（无官方时序，禁止对外表述）
export const EVENTS = [
  { id: 'countdown',   t: 0.0 },
  { id: 'ignite',      t: 3.0, fx: ['flame', 'glow', 'smoke'] },
  { id: 'liftoff',     t: 3.6 },
  { id: 'towerClear',  t: 9.0, camera: 'follow' },
  { id: 'pitchOver',   t: 16.0, camera: 'wide' },        // 程序转弯：姿态示意，不写角度值
  { id: 'boosterSep',  t: 30.0, camera: 'closeup', fx: ['sepPuff'] },
  { id: 'fairingSep',  t: 48.0, camera: 'closeup', fx: ['sepPuff'] },
  { id: 'stageSep',    t: 62.0, camera: 'closeup', fx: ['stageBurn'] },
  { id: 'fadeout',     t: 86.0, camera: 'birdseye' },
];
```

- **驱动方式**：仍以墙上时钟取 `tSec`，事件表只做"区间归属 + 一次性触发标记"，保证低帧率下不丢事件（踩过 `dt` 累加慢动作的坑，见 `cz10b-开发实施步骤.md`）。
- **部件脱离**：被分离件从箭体组 `remove()` 后挂到场景级"惯性组"，按抛物线 + 自转推进；不复用父节点变换，避免继承箭体姿态。
- **整流罩**：建模阶段就拆成左右两半（共用一个几何 + 镜像），铰链点置于分离缝，绕局部 Y 轴翻转 15°/s 并侧移。
- **合规**：`t` 值只驱动动画，**绝不进 UI 文案**；HUD 节点标签只写"助推器分离（示意顺序）"。`tools/check-placeholders.mjs` 的 **R6** 会在 CI 拦下任何 `T+12s / 飞行 42 秒后分离` 这类写法（已用探针验证：违规 exit 1、合规通过）。
- **自检扩展**：`separation-events`（3 个分离节点各触发一次）、`parts-detached`（分离后部件相对位移 >0.3·D）、`no-real-time-copy`（扫描 HUD 文本无真实时刻）。



- 每个喷口：`ConeGeometry(开口半径, 长度)` + **双层**（外焰加色、内核近白），`blending: AdditiveBlending`, `depthWrite:false`。
- 形态：`scale.y = 0.2 → 1.0`（约 300 ms 建立），叠加 `sin(t·高频)+噪声` 的 ±8% 抖动与亮度闪烁。
- 光照：1–2 个 `PointLight`（色温约 `0xffb066`）置于喷口下方，强度抖动 → 塔架与地面被"照亮",这是可信度的关键。
- 喷口数量 = `SPEC.coreNozzles + SPEC.boosterNozzles`（未确认前用参考图可见数并在代码注释标注"占位"）。

### 6.3 烟雾（Smoke）—— 用 `Points`，不用自定义 GLSL

```js
// src/fx/smoke.js（要点）
const geo = new THREE.BufferGeometry();          // 位置 + 颜色 + 自定义 size（用 PointsMaterial.size）
const mat = new THREE.PointsMaterial({
  map: softPuffTexture,            // Canvas/程序生成的软边团（径向渐变），避免外部大图
  vertexColors: true, transparent: true, depthWrite: false,
  blending: THREE.NormalBlending, sizeAttenuation: true, size: 1.6 * D,
});
// 发射池：固定容量 N=900（低端机 350），循环复用，不新建对象
// 行为：塔底生成 → 沿地面向四周翻涌（y 微升 + 水平扩散）→ 尺寸增大、透明度衰减
// 颜色：底部 #b58a5a（img/7 的黄褐尘）→ 上部 #ffffff（水汽），按生命插值
```

- **两点参考**：`img/7`（塔底大量黄褐 + 白烟，地面反光）与 `img/9`（高空白色尾迹，细长、随高度扩散变淡）。
- 上升段尾迹烟：沿箭体历史位置采样点列生成，`tSec` 决定，保证可复现。
- **规避已知坑**：同族项目曾出现手写 GLSL 粒子在 WebGL2/swiftshader 下整团不渲染且无报错，改用 `PointsMaterial + vertexColors` 后正常。本项目一律先用内置材质，效果不足再评估 shader。

### 6.4 其他过程细节（P1）

- **脐带/摆杆**：起飞时保持静止并明确标注"示意，不做真实后撤"（避免误导）；若 P-06 提供机构资料，可实现摆杆后撤动画。
- **水雾喷淋**：塔侧加一层白色半透明粒子，成本低、观感提升明显。
- **热浪**：2–3 片加色扰动面 + UV 偏移。
- **音效（P1，素材待 P-15）**：`<audio>` + `AudioContext.gain` 渐入，点火延迟于火光之后（距离感）。

---

### 7.0 draw call 合并原则（本轮实测确立）

**只合并"永不独立运动、且无需单独拾取"的件；按可独立运动单元分组，而不是无脑全局合并。**

| 组 | 处理 | 结果 |
| --- | --- | --- |
| 静态钢件（栏杆 + 脐带塔 + 天车 + 环抱平台两半 + 避雷塔） | `tint()` 写顶点色后 `mergeGeometries` → **1 mesh** | launcher 7 → **3** |
| 芯级装饰（裙段 + 级间带 + 外挂管路）、整流罩（罩体 + 分离环） | 同上顶点色合并；罩组/助推器组仍独立以备分离动画 | core 3 → **1**、fairing 2 → **1** |
| 地坪三层（地面/裙环/桩台，半径与高度均不同） | 同上顶点色合并 → **1 mesh** | scene 6 → **4** |
| 摆杆 `swingArms`、橙色台体 `launchTable` | **保持独立**：摆杆要做起飞弹开动画（D-08/M4b），台体要独立拾取与做导流槽 | 不合 |
| 每枚助推器自身（头锥+壳+裙+喷管） | **一枚一 mesh**：分离动画要求每枚可独立脱离，同一枚内部必合；红白条带因带贴图另计 | 12 → **4**（条带 4） |

- `tint()`：给几何写 `color` attribute，配 `MeshStandardMaterial({ vertexColors: true })`，从而**不同颜色也能进同一个 mesh**（比强行统一配色更保真）。
- 合并后子件不再有独立 `name` → 部件热点（F8）改用 `userData.partId` + **射线命中点反查**（按命中坐标落在哪个包围盒判定），映射表放 `src/config/parts.js`。
- 自检里的场景元素断言随之从 `umbTower` 改为 `launcherSteel`。

## 7. 资源加载与性能优化

> **实测结果（v18）**：draw call **45 → 32**，三角面 21.6k，`?selftest=1` 仍 **12/13**（唯一失败为本机 SwiftShader 帧率目标）。D-08 高保真塔架的余量已腾出约 **13** 次 draw call。

| 主题 | 做法 |
| --- | --- |
| 首屏加载 | Three.js 内置 `vendor/`（约 1.4 MB，未压缩）+ 自研代码 <200 KB；全部程序化生成 → **无外部模型/贴图网络请求**，本地打开 <2 s |
| 加载进度 | `DefaultLoadingManager` + DOM 进度条；程序化生成阶段按模块分帧（每帧 ≤12 ms）避免长任务卡住进度条 |
| Draw call | 桁架/塔架/植被合并（`mergeGeometries`）；目标 ≤45 |
| 三角面 | 圆柱/旋成体分段：`radialSegments=48`（箭体）/ `24`（助推器）/ `12`（杆件），总面数 ≤25 万；超标时优先降分段而非删部件 |
| 粒子 | 固定容量对象池（900/350 两档），零 GC；`sizeAttenuation` + 软边纹理 |
| 阴影 | 仅 `DirectionalLight` 投影，阴影相机范围紧贴发射区；低端机/软件渲染自动关闭（`?quality=low`） |
| 画质档位 | `auto / high / low`：自动档依据 `renderer.capabilities`、设备像素比上限（`min(devicePixelRatio,2)`，低端 1）、首帧耗时决定 |
| 爬升阶段裁剪 | 高度 > 25·H 后隐藏塔架/地面细节、缩小地形、关闭阴影 → 保 FPS |
| 内存 | 纹理总预算 ≤16 MB；程序化纹理生成一次后缓存复用 |
| 移动端 | 降 `devicePixelRatio`、粒子上限减半、关闭阴影；UI 按钮 ≥44 px |

**性能基线（开发期自测指标，最终值待 P-04 确认目标平台后调整）**：桌面浏览器 ≥50 FPS；软件渲染（swiftshader）下仍可交互（≥10 FPS、拖拽不卡死）；draw call ≤45；三角面 ≤25 万；首帧 <3 s。

---

## 8. 兼容性方案

| 项 | 处理 |
| --- | --- |
| WebGL2 | 主目标；检测失败时降级为 `WebGL1 + 关闭特效`，并给出"当前设备不支持完整效果"提示 |
| ES Module + importmap | 需 `http://` 访问（**ES Module 不能用 `file://`**，同族项目已验证）→ 交付脚本必须起本地静态服务（`tools/serve.sh`），并在 README 写明"双击运行" |
| 浏览器 | Chrome/Edge ≥110、Firefox ≥115、Safari ≥16.4（importmap 支持）；展厅旧设备需实测并锁定 Chrome 版本 |
| 触屏 | OrbitControls touch + 大按钮；禁用双击缩放（`touch-action:none`） |
| 分辨率 | 1366×768 → 4K 自适应；HUD 用 `clamp()` 字号；竖屏给出提示但可用 |
| 无 GPU / 虚拟机 | `?quality=low` + 关阴影 + 粒子减半，保证可演示 |
| 离线断网 | 零外部请求（含字体：用系统中文栈 `system-ui, "PingFang SC", "Microsoft YaHei"`） |

---

## 9. 调试与自证通道（沿用同族项目已验证做法）

> 📚 **From Mnemon 项目文档（《JetEngine3D：涡扇教学 3D 模型的模块化实现与 12 项浏览器自检》《EiffelTower3D：程序化埃菲尔铁塔 3D 场景与无视觉渲染自证方法》）** — 直接复用的既有约定：端口分段（Eiffel=8900、JetEngine=8910 → 本项目取 **8920**）；`tools/shot_server.py`（no-store 静态服务 + 接收页面回传截图到 `shots/`）；`?selftest=1` 断言集与实测预算（draw call、三角面、FPS）；出图约定 `?shot=xxx` 多修饰符分隔符必须写成 `%2B`（裸 `+` 会被解码成空格）、每次重跑换 cache-buster（`?s=N`）且 `index.html` 内模块引用带 `?v=N`；无法看图时用 ASCII 剖面 + `document.title` 诊断通道（仅调试路径生效，避免污染标题）；程序化粒子优先 `PointsMaterial`。

本项目具体落地：

1. **`?selftest=1` 断言集（≥12 项，与验收一一对应）**：
   场景要素存在性（箭体/平台/脐带塔）≥3、draw call ≤45、三角面 ≤25 万、FPS ≥10（软渲染基线）、滚轮缩放改变距离、拖拽改变方位角、俯仰钳制生效、机位预设 6 个可达、点火后状态进入 `ignition`、火焰可见（像素亮度↑）、烟雾粒子存活数 >0、起飞后 `rocketGroup.position.y` 单调递增、复位回到在架状态。
2. **`?shot=overview,tower,engine,liftoff,scale_small`**：自动飞至指定机位/阶段，出图存 `shots/*.jpg`（修饰符分隔用 `%2B`），并回传 ASCII 剖面存 `shots/ascii_*.txt`，用"箭体宽度随高度单调收窄""塔架暗像素占比"等判据客观核对。
3. **`document.title` 诊断通道**：`window.onerror/unhandledrejection` + `mark()` 写入标题，仅在带 `shot=`/`selftest=1` 时生效。
4. **占位符自检**：构建期脚本 `tools/check-placeholders.mjs` 扫描源码与界面文案，若出现 `SPEC.*===null` 的字段被渲染到界面（数值显示为 `NaN`/空白）或出现被禁的具体数字，直接报错退出 → **从工具层面保证"不编造数据"**。
5. **调试可视化**：`?debug=1` 显示网格、包围盒、粒子数与状态机阶段角标。

---

## 10. 目录结构建议

```
Rocket3D/
├─ index.html                  单页入口（importmap + HUD DOM）
├─ styles.css                  HUD / 字幕 / 讲解卡 / 按钮（触控友好）
├─ README.md                   运行方式、参数说明、占位符状态一览
├─ cz10b-产品方案.md                （本文件组）
├─ cz10b-技术方案.md                （本文件组）
├─ cz10b-开发实施步骤.md            （本文件组）
├─ vendor/                     three.module.js + jsm/{controls,utils}（离线内置，约 1.4 MB）
├─ src/
│  ├─ main.js                  装配：renderer/camera/controls/HUD/render loop
│  ├─ scene.js               场景根、光照、天穹、地面（含分层高度规则）
│  ├─ rocket.js              箭体生成：core/booster/fairing/interstage/engine
│  ├─ launcher.js            脐带塔 + 回转平台 + lattice() 杆件生成器
│  ├─ launchTable.js         活动发射平台（含栏杆、支撑座、横幅位）
│  ├─ environment.js         植被剪影、道路、远景建筑、海天线（P-07）
│  ├─ launch.js              LaunchDirector 状态机 + TIMELINE + 高度函数
│  ├─ cameraRig.js           VIEWS 预设、flyTo 补间、爬升跟随
│  ├─ fx/
│  │   ├─ flame.js           尾焰（双层加色锥 + 抖动）
│  │   ├─ smoke.js          Points 粒子池（塔底翻涌烟 + 尾迹）
│  │   ├─ lights.js         点火照明与闪烁
│  │   └─ textures.js       Canvas 程序化纹理（软边烟团、斜纹带、标识占位）
│  ├─ config/
│  │   ├─ model-spec.js      ★ 所有待确认参数唯一入口（null = 未确认）
│  │   └─ parts.js          部件元数据表（名称/讲解文案/锚点）
│  ├─ ui.js                  HUD、字幕、按钮、讲解卡、进度条
│  └─ diag.js                selftest / shot / ASCII 剖面 / title 诊断
├─ tools/
│  ├─ measure_ref.py         ✅ 已交付：参考图标尺叠加与比例量取
│  ├─ shot_server.py         no-store 静态服务（:8920）+ 截图回传
│  ├─ serve.sh              "双击运行"入口（python3 -m http.server 或 shot_server）
│  └─ check-placeholders.mjs 占位符/数值纪律检查（CI 或 pre-commit）
├─ docs/
│  ├─ ref-measure/           ✅ 已交付：带像素网格的参考图与局部放大
│  ├─ assets-audit.md        参考图判定表（含逐图可用/不可用）
│  └─ decisions.md           选型与还原度决策记录（含被否方案）
├─ assets/                   （P-14 确认后放外部 glb/ktx2；当前为空）
└─ shots/                    selftest 结果、出图与 ASCII 剖面存档
```

---

## 11. 技术风险与对策

| # | 风险 | 影响 | 对策 |
| --- | --- | --- | --- |
| R1 | ~~目标构型未确认~~ ✅ **P-01 已确认 CZ-10B**；残余风险：判读主要来自单张社媒信息图 | 外形与真实型号存在偏差 | 已按 D-03 判读固化基线，且全部构型字段参数化（`boosterCount/escapeTower` 可切换）；拿到官方三视图后重跑 `measure_ref.py` 即可整体替换 |
| R2 | 助推器/芯级粗细比两来源矛盾（§4.5、D-03） | 外形失真 | 该比例标记为 `ASSUMPTION`（0.72），**只用于观感、不进文案**；`check-placeholders.mjs` 禁止其出现在界面，P-05 到位即替换 |
| R3 | 尺寸缺失（P-05）导致米制标注不能上线 | 科普文案受限 | 用 D 尺度 + "示意比例"水印；`check-placeholders.mjs` 卡口 |
| R4 | 烟雾/火焰特效在低端设备掉帧 | 展厅体验差 | 三档画质 + 粒子上限 + 爬升裁剪；软渲染自测保底线 |
| R5 | 标识/国旗使用合规（P-08） | 发布风险 | 默认占位色块 + 文字，授权后一键替换贴图 |
| R6 | `file://` 打不开 ES Module | 交付失败 | 强制本地服务脚本 + README 首行说明 + `?selftest` 覆盖启动路径 |
| R7 | 起飞动画"匀速感"显得假 | 观感差 | `a·t²` 位移 + FX 与相机节奏对齐；出图对比 `img/7` 验证 |
| R8 | 近地共面产生随视角漂移的环纹（同族已踩） | 穿帮 | §2 分层高度 ≥0.2·D + 边界不交叠；`?shot=overview,side` 双机位复核 |


## 10. v33 交付模块清单（实现态）

| 模块 | 职责 | 关键约束 |
| --- | --- | --- |
| `src/config/model-spec.js` | 唯一尺寸来源；`SPEC.D_m=null` → 全场景占位尺度 + 水印 | 未核实字段保持 `null`/`ASSUMPTION`，由 R1~R6 拦截 |
| `src/config/timeline.js` | 9 事件表 + `crossed()` 一次性触发 + `validateTimeline()` | 秒数为 ASSUMPTION，**禁止进入界面文案**（R6） |
| `src/config/captions.js`、`parts.js`、`cards.js` | 字幕 / 热点说明 / 讲解卡文案 | 只讲通识；无日期、数值、时刻、任务结论 |
| `src/rocket.js` | 芯级、4×助推器（各 1 mesh）、两半整流罩、一级脱离体、占位载荷 | 分离件材质 `DoubleSide` + 独立 opacity；同枚内部必合、跨枚必分 |
| `src/launcher.js` | 塔身（0.70·H，按 img/5）、斜吊臂、3 层平台+护栏、爬梯护笼、3 根摆杆 pivot | 静态件并入 `launcherSteel`；摆杆独立以备弹开动画 |
| `src/scene.js` | 天穹、分层地坪、海面、植被、**园区示意**（厂房/转运桥/道路/桅杆） | 园区并入 ground mesh，零额外 draw call；布局标 INFERRED |
| `src/audio.js` | WebAudio 合成轰鸣（锯齿+正弦拍频 + 噪声低通），随高度变闷变轻 | 首次手势才建 AudioContext；默认静音 |
| `src/main.js` | 发射循环、事件驱动镜头、部件拾取（6px 阈值）、无人值守、自适应降档 | **测速必须用未钳位帧时**（见实施步骤"教训"） |
| `src/diag.js` | 20 项断言 + 7 类取证机位 | 新动画节点必须配取证图，看图不通过=阻塞 |

**自适应降档（实测修正后）**：T1 = 关阴影 + `pixelRatio 0.75`；T2 = `pixelRatio 0.5` + 收起植被剪影。
修正点：原先把钳位后的仿真步长（≤0.05 s）同时用于 fps 统计，导致软渲染下测得帧率虚高十几倍、**降档永不触发**。

### 5.6 场景垂直基准（v39 修正）

层级自下而上：`Y_SEA(-0.45·D) → 陆域环(-0.15·D) → 岸滩(-0.10·D) → 地坪 Y_GROUND(0) → 墩台 Y_PIER(0.70·D) → 台面 Y_DECK(1.125·D)`。

- **海平面必须低于地坪**：滨海发射场的场地由填方与防浪堤抬高到高潮位以上。原 `Y_SEA=+0.45` 让海面高于场地，全景出现"远处一堵蓝墙、椰林插在水里"的漂浮感——这是单件自检发现不了、只有全景图能暴露的错误。
- **层级过渡链**：地坪 → 林地（紧贴场地边）→ 岸滩浅色带 → 海。缺任何一环都会露出"贴图边界"。
- **远景体量退距**：总装厂房按 `MAX_W·5.8` 外推并缩到 12D×6.4D，既保留"厂房在场"的叙事，又不与发射区争比例。
