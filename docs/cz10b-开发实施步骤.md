# 开发实施步骤 — 长征十号乙（CZ-10B）已装车在架 3D 仿真科普模型

> 目标：按里程碑推进，每步都有**可运行产物 + 客观验收判据**，任何一步结束都能停下来给人看东西。
> 端口约定：本地服务 `http://127.0.0.1:8920/index.html`（同族项目 Eiffel=8900、JetEngine=8910，避免冲突）。
> 工期为单人投入的相对估算（人日），用于排期讨论，不是承诺值。

---

## 里程碑总览

| 阶段 | 名称 | 核心产物 | 估算 |
| --- | --- | --- | --- |
| M0 | 立项与资料确认 | 占位符清单闭环（P-01…P-15 有答复或明确"按占位交付"） | 0.5 d（依赖外部回复） |
| M1 | 参考图整理与建模信息提取 | ✅ 部分完成：标尺叠图集 + 判定表 + 相对比例基准 | 0.5 d（已完成大半） |
| M2 | 基础场景与相机交互骨架 | 可缩放/旋转/预设机位的空场景 | 1 d |
| M3 | 火箭模型（程序化） | `rocketGroup` 完整在架箭体 | 2 d |
| M4 | 发射架模型（脐带塔+工作平台） | `padGroup` 结构件 | 2 d |
| M5 | "已装车在架"初始状态合成 | 首屏即待发态，塔-箭-平台关系正确 | 1 d |
| M6 | 鼠标缩放/旋转/多角度打磨 | F2/F3/F4 全部达标 + selftest 通过 | 1 d |
| M7 | 点火—起飞—升空动画与特效 | F5 达标，可重复播放与复位 | 2.5 d |
| M8 | 科普文案与界面集成 | F6/F8 达标，占位纪律卡口生效 | 1.5 d |
| M9 | 测试、优化与交付 | selftest ≥12/12 + 出图集 + 离线包 + README | 1.5 d |

关键路径：M2 → M3/M4（可并行）→ M5 → M7 → M9。

---

## 执行进度（实际，随开发更新）

| 里程碑 | 状态 | 客观证据 |
| --- | --- | --- |
| M0 | 🟡 部分 | `docs/decisions.md` D-01（CZ-10B）、D-02（只写通识）；P-03…P-15 待答复 |
| M1 | ✅ | `docs/assets-audit.md`、`tools/measure_ref.py`、`docs/ref-measure/`（8 张） |
| M2 | ✅ | `vendor/three.module.js`(r169 离线) + HUD + OrbitControls；`tools/shot_server.py`:8920；标题通道 `LM10B:ready(0.3s)` |
| M3 | 🟢 | 4 助推器/整流罩/级间段/喷管/贴花图集；三角面 21.6k（≤250k）✅；**draw call = 45，已顶到预算上限** → M3 细化或 M7 加特效前，必须先做一轮合并（候选：地坪三层 + 天穹、摆杆与塔身） |
| M4 | 🟢 | `lattice()` 参数化桁架：脐带塔 + 环抱平台×2（合并）+ 避雷塔 + 摆杆；橙色活动发射平台 |
| M5 | 🟢 | `?selftest=1` → `scene-elements PASS`（火箭 + 平台 + 塔架齐备） |
| M6 | 🟢 | `wheel-zoom`、`drag-rotate`、`view-clamp`、`views-6` 全 PASS |
| M7 | 🟢 | `flame-visible`、`smoke-alive>0`、`altitude-monotonic` PASS；确定性时间轴（墙上时钟） |
| M9 部分 | 🟢 | `?shot=` 逐机位出图通道可用（`shots/shot_*.jpg` ×6）；M8 内容与打包待 P-03/P-10/P-11 |

### 开发中踩到并修掉的三个真问题（写进约定，避免复现）

1. **`dt` 钳位会把动画拖成慢动作**：软渲染 ~2 fps 时 `dt=min(0.05,Δ)` 使时间轴每秒只推进 0.1 s。
   → **动画时序一律由墙上时钟驱动**（`tSec=(now-tStart)/1000`），粒子积分才用钳位后的 `dt`。
2. **OrbitControls 阻尼残量污染下一次补间**：上一次拖拽的残余方位角（实测约 −0.27 rad）会在预设补间结束后继续泄漏，机位停不准。
   → `flyTo()` 开始时 `enableDamping=false` + `update()` flush 一次；结束帧强制吸附到目标位，再恢复阻尼。
3. **只给入口 HTML 加 `?v=` 不够**：浏览器会复用旧的站内模块，改动看似未生效（曾出现两次完全相同的自检数值）。
   → **每个站内 import 都要带版本参数**（`./rocket.js?v=N`），并在 `document.title` 打构建号。

4. **特效必须挂对父节点**：尾焰最初挂在世界原点，于是整条羽流埋在发射台与地坪之下（`Y_DECK ≈ 1.1·D`），画面里"点不着火"。
   → `flameGroup.position.y = rocketGroup.position.y`（贴箭尾），烟雾留世界坐标在塔底；羽流长度按"台面到地面只有 ~1.1·D"来定，另加一层压扁的加色锥表现贴地导流气浪。
5. **出图通道的等待不能只看补间标志**：`__dbg.tweenActive` 每帧才刷新，低帧率下 `flyTo()` 之后立刻读到的还是上一帧的 `false`，于是两个机位拍出同一张图。
   → 出图前必须"等到补间开始 → 再等它结束 → 复核到位误差 <0.6·D"；`?shot=` 支持 `ignition`（卡离架后 T+0.7 s，镜头跟随之前）与 `climb`（T+7 s 拖尾）。
6. **静态服务的日志函数也会打崩连接**：`log_message(fmt, *args)` 的 `args[0]` 可能是 `HTTPStatus` 枚举，对它做 `in` 判断抛异常 → 浏览器收到 `ERR_EMPTY_RESPONSE`、画面全黑。
   → 记录前先 `str()`，并把 `favicon`/`/save` 噪声过滤掉。

另记：本机 WebGL renderer 为 `ANGLE (Vulkan SwiftShader)`（CPU 软渲染），故 `fps>=10` 在本机不可达；自适应降档（关阴影 → pixelRatio 1 → 0.62 + 收植被）已实现并通过兜底断言，真实独显需复测。

---

## M0 立项与资料确认 🟡 P-01~P-10 已确认并落档 D-01~D-12；**剩 P-11~P-15 待答复，另新增两个阻塞项 P-16（塔架高清图）/P-17（场地平面图）**

**任务**
1. 把 `cz10b-产品方案.md` §5 的 P-01…P-15 发给需求方，逐条要求回答或明确"暂缺，按占位交付"。
2. 特别强调 **P-01（目标构型）** 与 **P-02（`img/10.jpg` 的信息图能否作为对外文案依据）**：这两条决定还原度口径和合规口径。
3. 在 `docs/decisions.md` 记录每个答复、日期与影响范围。

**产物**：`docs/decisions.md`（含未答复项的默认决策，例如"P-01 无回复 → 按 img/5+img/10 共同轮廓做构型 A，界面标注示意"）。
**验收**：P-01…P-15 每条状态为 `已确认 / 默认占位（含理由）`，无"悬空未答"。

---

## M1 整理参考图片并提取建模信息 ✅（本次已交付大部分）

**已完成**
1. 通读 `img/` 全部 10 张，逐图判定可用/不可用 → 见 `cz10b-技术方案.md` §4.1 与 `docs/assets-audit.md`。
2. 交付量取工具并运行：

```bash
cd /home/huangaf/projects/Rocket3D && python3 tools/measure_ref.py
# 输出 docs/ref-measure/{1,5,10}_*.png（全图 50px 网格 + 关键区 10px 放大）
```

3. 量得并交叉校核相对比例（`cz10b-技术方案.md` §4.5）：高度方向 4 项两图一致可用；**助推器/芯级直径比两来源互斥 → 判为不可用**。

**待补做（拿到更多资料后）**
4. 若获得官方三视图/尺寸：重跑 `measure_ref.py`（把新图加入 `DEFAULT_SHEET`），把比例写入 `src/config/model-spec.js`，并把 `D_m` 填成官方直径。
5. 补拍/补充角度需求清单：箭体背面（脐带连接面）、塔架顶部、平台底部导流、喷口特写 —— 写入 `docs/decisions.md`。

**验收**：每个用于建模的比例值都能回指到 `docs/ref-measure/` 里某张图的像素坐标；不可用项在配置中为 `null`。

---

## M2 建立基础 3D 场景（骨架可跑）✅ 已交付并自检通过

**任务**
1. `vendor/`：从同族项目复制 `three.module.js`(r169) 与 `jsm/controls/OrbitControls.js`、`jsm/utils/BufferGeometryUtils.js`（或 `npm i three@0.169 && cp`）。
2. `tools/shot_server.py`：no-store 静态服务（:8920）+ `POST /shot` 接收截图写入 `shots/`。
3. `index.html`：importmap → `./vendor/three.module.js`；HUD DOM（标题、操作提示、按钮组、字幕条、进度条）。
4. `src/main.js`：renderer（antialias、pixelRatio 上限 2）、camera、OrbitControls（照 `cz10b-技术方案.md` §5.1 参数）、render loop、resize。
5. `src/scene.js`：天穹渐变球 + 地面盘（**分层高度 ≥0.2·D**）+ Hemisphere/Directional 光 + 阴影相机紧贴原点。
6. `src/diag.js`：`document.title` 诊断通道（仅 `shot=`/`selftest=1` 生效）+ `?debug=1` 网格与坐标轴。
7. `tools/serve.sh`：双击即开（起服务 + 打开浏览器）。

**验收命令与判据**
```bash
cd /home/huangaf/projects/Rocket3D && bash tools/serve.sh &      # 或 python3 tools/shot_server.py
# 浏览器打开 http://127.0.0.1:8920/index.html
# 断言：无 console 错误；滚轮可推拉；左键可转；?debug=1 可见网格与地面分层
```

---

## M3 制作火箭模型（程序化，参数驱动）🟢 主体已交付（贴花图集/喷管待细化）

**任务**
1. `src/config/model-spec.js`：按 `cz10b-技术方案.md` §2 建立占位尺度与比例常量（未确认项一律 `null`）。
2. `src/rocket.js` 生成器：
   - `latheProfile(points, segs)`：由侧视立面控制点生成旋成体（头锥、整流罩、助推器头锥）——轮廓取自 `docs/ref-measure/1_side_elevation_grid.png`；
   - `coreStage()`：主柱 + 箱底裙 + 纵向管带（细圆柱沿圆周布置）；
   - `booster(i, n)`：头锥 + 柱体 + 尾裙 + 斜纹涂装带（Canvas 条纹贴图）；数量 `SPEC.boosterCount ?? 2`，注释标注"占位（P-01）"；
   - `fairing()`：头锥 + 罩体 + 分离环刻线（细圆环，避免与罩面共面）；
   - `engines()`：喷管阵列（数量 = P-09，占位实现）。
3. `src/fx/textures.js`：Canvas 生成国旗色块、竖排"中国航天"占位文字、CASC 圆标占位（P-08 未授权前不还原真实标志）。
4. 组装 `rocketGroup`，尾端落在 `y=0`（平台台面），并输出包围盒高度自检 = `H_over_D·D`。

**验收**
- `?shot=sideStd,engineClose` 出图：轮廓与 `img/5` 的相对比例目视一致；
- 程序断言：箭体最大宽度 ÷ 总高 ∈ `[0.22, 0.25]`；整流罩长 ÷ 总高 ∈ `[0.32, 0.40]`；
- 箭体各段为独立 mesh（后续分离动画与拾取的前提）。

---

## M4 制作发射架模型 🟢 主体已交付（导流槽/脐带摆杆细节待 P-06）

**任务**
1. `src/launcher.js`：
   - `lattice({w, d, h, levels, barR, brace:'X'})`：参数化桁架生成器（竖杆 + 环梁 + X 斜撑），**内部 `mergeGeometries` 合并为单 mesh**；杆件半径设下限（≥0.02·D）避免远看消失；
   - `umbTower()`：主桁架 + 若干工作平台层 + 靠向箭体的摆杆（圆柱 + 关节球）；高度 = `SPEC.towerHOverH·H`；
   - `rotPlatform()`：两半环抱桁架 + 甲板（参考 `img/3`、`img/6`）；
2. `src/launchTable.js`：橙色箱型活动发射平台 + 四周栏杆（细管合并）+ 端部支撑座 + 横幅位（红色面 + 占位文字，参考 `img/5`）。
3. `src/environment.js`：避雷塔（细格构，参考 `img/1`）、照明桅杆、椰林剪影（billboard 阵列或简化锥体）、远景建筑剪影、海天线（P-07）。
4. 所有结构件 `castShadow/receiveShadow` 按需设置，避免全场景投影。

**验收**
- `?shot=towerNear,overview`：塔架杆件层次清楚、无穿模进箭体；
- 断言：塔顶高度 ÷ H ≈ `0.92 ± 0.03`；`padGroup` draw call ≤ 12。

---

## M5 完成"火箭装车在发射架上"的初始状态 🟢 已成（自检 scene-elements PASS）

**任务**
1. `src/main.js` 装配：`padGroup` 就位 → `rocketGroup` 坐入平台中心 → 摆杆/工作平台**合拢靠向箭体**（间距 0.05–0.1·D，留可视缝隙避免 z-fighting）。
2. 建立"在架检查表"函数 `verifyOnPad()`：箭体垂直（rotation≈0）、尾端与台面接触、脐带连接点落在箭体表面附近、塔架在箭体一侧且高度合理。
3. 默认机位 = `VIEWS.overview`，首屏构图对齐 `img/5`（箭居中偏左、塔在左后、海天线背景）。
4. 首屏水印：若 `SPEC.D_m === null` → HUD 显示"示意比例，非官方尺寸"。

**验收（F1）**
- `?shot=overview` 截图同时含火箭、活动发射平台、脐带塔三要素，无缺件；
- `verifyOnPad()` 全项通过；
- 首屏 <3 s，无 console 错误。

---

## M6 实现鼠标缩放、旋转与多角度观察 🟢 已成（wheel/drag/6 预设均 PASS）

**任务**
1. OrbitControls 参数落地并调手感：`dampingFactor≈0.065`、`rotateSpeed 0.85`、软限位（接近端点减速）。
2. 俯仰钳制 `maxPolarAngle = π/2 − 0.03`，并加**地面高度钳制**（相机 y ≥ 0.1·D）。
3. `src/cameraRig.js`：6 个机位预设 + `flyTo` 补间（easeInOutCubic）+ 手势打断。
4. 点击/拖拽区分：位移 >6 px 记为拖拽（为 M8 拾取做准备）。
5. `src/diag.js` 增加交互回归：模拟滚轮 N 次断言距离变化、改 `azimuthalAngle` 断言 Δ、越界钳制断言。

**验收（F2/F3/F4）**：`?selftest=1` 中"缩放/旋转/钳制/6 预设可达"四项全绿；人工绕场一周无穿模、无地面穿越。

---

## M7 实现点火发射升空动画 🟢 雏形已成（火焰/烟雾/时序 PASS，热浪与音画待做）

**任务**
1. `src/launch.js`：`LaunchDirector` 状态机 + `TIMELINE`（见 `cz10b-技术方案.md` §6.1）+ 确定性高度函数；提供 `ignite()/reset()/seek(tSec)/setRate(x)`。
2. `src/fx/flame.js`：双层加色锥 + 建立期 scale ramp + 抖动；按喷口数复制。
3. `src/fx/lights.js`：尾焰 `PointLight`（暖橙）强度抖动，照亮塔架与平台底面。
4. `src/fx/smoke.js`：`PointsMaterial + vertexColors` 粒子池（900/350 两档）；塔底翻涌（黄褐→白，沿地面扩散、size↑ alpha↓）+ 上升尾迹；**零运行时 new**。
5. `src/cameraRig.js` 发射跟随：离架前不动 → 出塔开始仰角跟随 → 爬升放宽 `maxDistance`；用户输入立即交还控制权。
6. HUD：倒计时大字、阶段字幕（"T+0 点火""T+4.2 离架""已出塔""爬升中"）、`复位`按钮激活态。
7. 参数标定：用 `?shot=liftoff%2Bsmoke`（注意 `%2B`）出图与 `img/7` 对比烟色与亮度；调 `A_LIFT/V_MAX` 直到"先慢后快"节奏自然。
8. 稳定性：连续点火—复位 **10 次**，粒子池无泄漏、状态机不死锁、FPS 不衰减。

**验收（F5）**：倒计时→火焰烟雾→离架→出塔→爬升完整；`position.y` 单调递增；复位回在架且可重复；软渲染 ≥10 FPS。

---

## M4b 高保真塔架（P-06=C 新增，+4~6 人日；**前置 P-16 素材**）

0. **强制前置**：`tools/merge_audit.mjs`（或手工统计）确认 draw call ≤30 再开始加细节 —— 当前 **45/45 已顶格**。
1. 按 P-16 图集加密杆件：主弦杆截面形式、斜撑交叉密度（分层变化）、平台层板与护栏、爬梯护笼。
2. 液压摆杆：两段式（固定臂 + 摆动头），起飞时按角度曲线弹开，复用 `flyTo` 的缓动函数。
3. 电缆束：沿塔身的合并管束 + 关键节点"接头盒"，起飞瞬间随摆杆脱离。
4. 若 P-16 只到 B 档：上述 2、3 项按工程常识实现，并在 `docs/assets-audit.md` 标 `INFERRED`。

## M2c 园区环境（P-07=B 新增，+3 人日；**前置 P-17 平面依据**）

1. `src/environment.js`：垂直总装测试厂房（体块 + 大门+轨道）、转运道路带（含转弯半径）、海岸线曲线与浅滩色带。
2. 建筑相对位置**只按 P-17 依据摆放**；无依据时界面脚注加"场地布局为示意"。
3. 植被沿用现有棕榈 InstancedMesh；新增件全部合并，控制在 +2~3 draw call。

---

## M7b 分离动画（P-03=B；W1 部分已完成）

✅ **已交付**：`src/config/timeline.js`（9 事件 + `T.BOOSTER_SEP/FAIRING_SEP/STAGE_SEP`）、HUD 相位由事件表驱动、**整流罩两半分离**（`fairingPlusX/MinusX`，脱离时 `inertGroup.attach()` 保世界位姿 → 侧飞 + 重力下坠 + 自转 + 淡出；`reset()` 可完整归位）、自检项 `fairing-split`。
⏳ **待做（W2）**：助推器分离（尾翼外张 + 后坠轨迹 + 烟脱）、级间分离与二级点火闪光、三段镜头脚本（含"特写机位垂直于分离轴"，见cz10b-技术方案.md §5.4）、90 s 全流程串通、分离一次性烟脱。
✅ **取证已固化**：`?auto=1&shot=boosterSep%2BfairingSep%2BstageSep`；`auto / selftest / shot` 已互斥或串行，避免污染断言环境。
取证机位已加：`?auto=1&shot=boosterSep%2BfairingSep%2BstageSep`（分别等 31.5 / 49.5 / 63.5 s，墙上时钟驱动，软渲染下同样准确）。

## M7b 分离动画（P-03=B 新增，+5.5 人日）

**前置**：M7 已有确定性时间轴；本里程碑把它从"线性参数"升级为**事件表驱动**。

1. ✅ **已完成** `src/config/timeline.js`（9 事件 + `T`/`eventAt`/`crossed`/`resetFired`/`validateTimeline`，node 侧可离线自检）：节点数组 `[{id:'ignite',t:3.0},{id:'liftoff',t:3.6},{id:'towerClear'},{id:'pitch'},{id:'boosterSep'},{id:'fairingSep'},{id:'stageSep'},{id:'fade'}]`，**所有 `t` 标 ASSUMPTION**；提供 `seek(t)`、`at(t)`。
2. 整流罩分两半：`fairing.js` 拆分剖面（绕 +Y 轴铰链翻转 + 缓慢自转 + 淡出）。
3. 助推器分离：尾翼外张（绕铰链旋转）→ 沿轨迹后坠 + 侧向漂移 + 小 puff 烟脱。
4. 级间分离：级间段下坠 + 二级点火闪光（复用 `flameGroup`，短脉冲）。
5. 镜头脚本：分离点用 `flyTo` 给特写（每段 ≤6 s），末端拉远至鸟瞰并淡出到星空底色。
6. HUD：节点标签 + 分段进度条；**文案只写"示意顺序"**（R6 卡口强制）。✅ 部分完成：相位标签已改为 `${eventAt(tSec).label} · 示意时序`。
7. 自检扩展：`separation-events`（4 个节点均触发）、`parts-detached`（分离后部件位移 >0.3·D）、`no-real-time-copy`（扫描 HUD 文本无 `T+数字`/`xx秒`）。

> ✅ **W1-B 已开工**：事件表 + HUD 相位标签接入完成，新增自检项 `timeline-events`（9/单调 PASS）。
> **工期提示**：本节 +5.5 人日使总盘 ~15 → ~21；P-12 需在"4–5 周"或"分阶段交付（一期不含分离）"之间裁决。

---

## M8 科普文案与界面说明集成

**任务**
1. `src/config/parts.js`：8–12 条部件元数据（`id, zh, role 讲解正文, anchor, note`），文案只写可核实通识（见 `cz10b-产品方案.md` §6.2）；具体数字一律不写，改为"（待补充：…）"。
2. `src/ui.js`：标题与副标题、操作提示（3 s 自动淡出）、图例、部件讲解卡（P1/F8）、阶段字幕、"示意比例"水印。
3. 无障碍与展厅：按钮 ≥44 px、`aria-label`、键盘可达（空格点火 / Esc 复位 / 数字键切机位）、高对比字幕底条。
4. `tools/check-placeholders.mjs`：扫描界面文案与渲染值，出现 `NaN/undefined`、被禁数字（日期、尺寸、推力）或"首飞成功"等未核实结论 → 非零退出。
5. `README.md`：运行方式、快捷键、画质档位、**当前占位符状态一览（哪些是示意）**。

**验收（F6）**：界面零未替换占位数值；`check-placeholders.mjs` 通过；讲解卡文案与画面部件对得上。

---

## M9 测试、优化与交付

**任务**
1. **功能回归**：`?selftest=1` 断言 ≥12/12（清单见 `cz10b-技术方案.md` §9.1），结果写入 `shots/selftest.txt`。
2. **出图存档**：`?shot=overview%2BsideStd%2BtowerNear%2BengineClose%2Bliftoff` → `shots/*.jpg`，另存 ASCII 剖面 `shots/ascii_*.txt`；每次重跑递增 cache-buster（`?s=N`）。
3. **性能优化闭环**：若 draw call >45 → 合并桁架；三角面 >25 万 → 降 `radialSegments`（先降助推器/裙段，不删部件）；FPS 不足 → 检查粒子容量、阴影范围、爬升裁剪是否生效。
4. **画面纪律复查**：绕场一圈找"随视角漂移的环纹/扇纹"（z-fighting 征兆），按 `cz10b-技术方案.md` §2 分层规则修正。
5. **兼容性实测**：Chrome/Edge/Firefox/Safari + 至少一台无独显设备（`?quality=low`）；断网实测离线。
6. **交付物**：源码目录 + `vendor/`（自包含）+ `tools/serve.sh` + `shots/` 证据 + README；如需单文件版，用打包脚本内联（P-11）。
7. 更新 `docs/decisions.md`：记录"用了哪张图得到什么结论、哪些仍是占位"。

**交付验收（对应cz10b-产品方案.md §7）**：8 条 P0 全通过 + `shots/` 有图有 selftest 结果 + README 能让接手人 5 分钟跑起来。

---

## 附：并行与复用建议

- **M3（火箭）与 M4（发射架）可双人并行**，接口只有 `model-spec.js` 里的尺度常量与"台面 y=0"约定。
- **直接复用同族工程资产**：`shot_server.py`、`diag.js` 的 title/ASCII 通道、`lattice()` + `mergeGeometries` 手法、"元数据表驱动讲解卡"模式 —— 可省约 1.5–2 人日。
- **不要一开始就追求特效**：先让"在架状态 + 交互查看"（M2–M6）稳定可用，这部分本身就是 P0 的主要价值；特效（M7）在稳定骨架上做，返工风险最低。


## 本轮新增教训（M7b 开工即发现的合规漏洞）

- **R6 曾漏检模板字符串**：HUD 里 `` `T+${(tSec-LIFTOFF_T).toFixed(1)}s 离架` `` 因为数字来自插值、字面量里没有"T+数字"，绕过了旧正则。**修法**：把规则改成"`T+` 出现在任何字符串里即违规"（倒计时用 `T-`，不受影响），并同时改掉 HUD——现在显示"离架 · 示意时序"。
- **探针要覆盖三种写法**：字面数字（`飞行 42 秒后分离`）、概数（`约 30 秒后…`）、模板插值（`` `T+${n}s …` ``）。只测第一种，卡口等于没做。
- **红线要落到"显示层"**：数据标了 ASSUMPTION 还不够，只要界面把它换算成秒显示出去，事实上的"编造时刻"就已经发生。


## 本轮新增教训（截图取证发现的三个"断言抓不到"的问题）

`fairing-split` 断言 PASS（Δx=2.30D）的同时，截图里却是错的——**断言只验证数值关系，不验证观感**。三处必须靠看图才发现的问题：

1. **openEnded 壳单面渲染**：整流罩右半从内侧看只剩一条弧（背面被剔除）。→ 分离件的材质必须 `side: DoubleSide`。
2. **整流罩飞走后端面露黑洞**：芯级是 `openEnded` 圆柱，罩内原本没有东西。→ 加占位器体（载荷/上级示意），分离后自然露出。
3. **跟随相机在高空变成"俯视地球弧面"**：距离与仰角随时间线性增长，分离动作完全看不见；同时植被看似悬浮海面。→ 距离/仰角改为**按事件切换 + lerp 平滑**，植被半径收进地盘。

> 结论：**每个新动画节点都要配一张取证图**，并把"看图不通过"当作与断言失败同级的阻塞项。


## 本轮（W2~W7）新增教训

- **测速不能用钳位后的仿真步长**：`dt = min(0.05, clock.getDelta())` 是为物理稳定做的钳位，若同一变量再用于统计帧率，慢设备上会算出虚高十几倍的 fps——自适应降档因此**从未触发过**（表现为"tier 恒为 0"）。修法是分离 `dtRaw`（测速）与 `dt`（步进）。这类 bug 只有"看 tier/pixelRatio 的实际值"才能发现，单看 fps 数字会被自己骗。
- **几何加密要当场量帧率**：塔架 B 档细部让三角面 +18%、软渲染掉到 1.8fps，触发兜底断言；随后按"斜撑层数→护栏立柱→爬梯踏杆"顺序减负，配合修正后的降档回到阈值之上。
- **一次导航不要混跑多模式**：`auto + selftest + shot` 同开会互相打断（已改为互斥/串行）。

- **内部编号不外显**：`?marks=0` 的默认贴花曾写"标识位 · 待授权（P-08）"，观众会在箭体上看到我们的流程编号。文档里的编号不等于界面上的文案——新增 R7 规则扫 `src/` 显示字符串，默认占位改为无文字色带。

- **比例问题只有全景图能看出来**：塔架按 0.70·H 改完后单看塔架特写没问题，但全景图暴露三处失真——脐带塔过粗（1.7D→1.15D 才像 img/5 的细长度）、环抱平台与脐带塔争高度（压到塔身一半以下并外移）、总装厂房贴得离工位太近（体量再大也必须退到远景）。
- **场景"漂浮感"来自缺少陆域**：地坪盘直接压在半径 1600D 的海面上，树像插在水里。补一圈发射场陆域环（地坪→岸滩→林地→海）后，硬边消失、比例关系成立。**层级过渡比单体细节更能决定"像不像真的"**。
