# 交付清单与验收状态（v33）

> 生成背景：你要求"先不提供图，按步骤开发全部完成为止"。本文列出**已交付内容、验收证据、仍受素材限制的部分与升档路径**。
> 决策依据：[decisions.md](decisions.md) D-01~D-20；排期与降级条款：[schedule.md](schedule.md)；合规口径：[assets-audit.md](assets-audit.md)。

## 一、可运行交付物

| 项 | 位置 / 命令 |
| --- | --- |
| 入口页面 | `index.html`（需 http，不能 file://） |
| 一键起服务 | `./tools/serve.sh` → `http://localhost:8920/index.html` |
| 源码模块 | `src/`（9 个模块 + 4 个 config）；Three.js r169 已离线内置 `vendor/` |
| 合规卡口 | `node tools/check-placeholders.mjs --copy`（R1~R7，失败 exit 1） |
| 自检 | `http://localhost:8920/index.html?selftest=1`（28 项断言） |
| 取证图 | `?shot=overview+sideStd+towerNear+engineClose+lookUp+birdseye`、`?auto=1&shot=ignition+climb+boosterSep+fairingSep+stageSep` → `shots/` |
| 文档 | `docs/cz10b-产品方案.md`、`docs/cz10b-技术方案.md`、`docs/cz10b-开发实施步骤.md`、其余 `docs/`（决策/排期/文案/素材审计） |

## 二、功能验收状态

| # | 能力 | 状态 | 证据 |
| --- | --- | --- | --- |
| 1 | 鼠标缩放 / 旋转 / 平移 / 全角度机位 | ✅ | `drag-rotate`、`wheel-zoom`、`views-N` 断言 + `shots/shot_*.jpg` 逐机位 |
| 2 | 7 个预设机位（全景/侧面/塔架/箭尾/仰视/俯视/**臂架**） | ✅ | `views-7` 断言；`shot_overview / sideStd / towerNear / engineClose / lookUp / birdseye / armClose`（臂架=脐带摆杆特写，v60 加，用来直接证明杆端焊接） |
| 3 | 点火 → 离架 → 爬升全流程（约 90 s） | ✅ | `timeline-events`、`launch-ignite`、`climb-altitude` 断言 + `shot_ignition / climb` |
| 4 | 助推器分离（4 枚独立 + 示意弹道 + 烟脱） | ✅ | `booster-split`（min 径向 1.35D）+ `shot_boosterSep` |
| 5 | 整流罩两半分离 + 载荷露出 | ✅ | `fairing-split`（Δx=2.30D）+ `shot_fairingSep` |
| 6 | 级间分离 + 二级点火闪光 | ✅ | `stage-split` + `shot_stageSep` |
| 7 | 事件驱动镜头（特写距离/仰角/方位，垂直分离轴） | ✅ | 巡航段拉远、分离段拉近压低；对比 `shot_climb` 与 `shot_boosterSep` |
| 8 | 发射塔架三件套（服务塔 / 脐带塔 / 避雷塔）按 img/11、img/12 判读 + 摆杆弹开与缆束脱离 | ✅（P-16 到位，[D-21](decisions.md) 升档） | `swing-arms`(3)、`umbTower-lowerThanRocket`(0.80)、`mainTower-tallerThanRocket`(1.13) + `shot_towerNear / sideStd` |
| 8b | 发射特效：贴地翻滚烟、高压水雾、分离烟脱、老烟浮力衰减 | ✅ | `shot_ignition`、`shot_boosterSep`；热浪折射未做（帧率优先） |
| 9 | 园区示意环境（厂房/转运桥/道路/桅杆）+ 陆域岸线层级 + 大气透视 | ✅（降级：P-17 无图） | `shot_overview`、`shot_birdseye`；零额外 draw call；v57 修：桥墩铺满跨度、桅杆改锥形格构、`THREE.Fog` 收掉远处陆缘硬边；垂直基准见 [cz10b-技术方案.md](cz10b-技术方案.md) §5.6 |
| 10 | 部件点选讲解（Raycaster，6px 点/拖阈值） | ✅ | `part-picking`（hit=core）+ `src/config/parts.js` |
| 11 | 无人值守（P-13）：**默认关闭**——复位后停住不再循环；轮播需显式 `?loop=1` 或点「🔁 循环开」（D-22） | ✅ | `no-auto-loop`（默认）/ `auto-loop`（loop=1，含"复位瞬间不自燃"）两条断言二选一生效；`?idle=15` 可缩短验证 |
| 12 | 音效：分层合成轰鸣（棕噪翻滚 + 带通轰鸣 + 粉噪嘶声，LFO 抖动、软削波压缩、混响与随高度增长的距离延迟），另有点火瞬态与三类分离事件音；默认静音（P-15） | ✅ | `🔊 音效`按钮（点击才建 AudioContext，规避自动播放策略）；`src/audio.js` |
| 13 | HUD 事件字幕 + 分段进度条（无时刻数字） | ✅ | `shot_ignition / climb`；文案 `src/config/captions.js` |
| 14 | 讲解卡抽屉（5 张通识卡 + 常驻脚注） | ✅ 文案待终审 | `src/config/cards.js`、[copy-draft.md](copy-draft.md) |
| 15 | 自适应降档（软渲染兜底） | ✅ | `adaptive-degrade` PASS，tier=1、pixelRatio 0.75 |
| 16 | draw call / 三角面预算（≤45） | ✅ | `drawcall<=45`、`triangles<=250k` |
| 17 | 数据纪律合规（R1~R7 + `--copy`） | ✅ | 扫描通过；null=`D_m`，ASSUMPTION=4；R7 拦内部编号外显 |
| 18 | GPU ≥30 fps（独显）/ ≥10 fps（一般 GPU） | ⛔ 本机无法测 | 本机 GL=`ANGLE (Vulkan SwiftShader Device)`＝CPU 软渲染；需真机复测 |

## 三、受素材限制未完成的三项（以及补料后怎么做）

| 编号 | 缺什么 | 现在的处理 | 你提供后 |
| --- | --- | --- | --- |
| **P-05** | 8 项尺寸（全长/芯级直径/助推器长径/整流罩长径/塔高/台面高） | `SPEC.D_m=null`，全场景按占位比例并常驻水印；比例已用 img/05、img/10 交叉核对 | 填 `model-spec.js` → 跑 `tools/measure_ref.py` 比对；偏差 >5% 会报出，确认后把 ASSUMPTION 升为 MEASURED、水印自动消失 |
| **P-16** | 脐带塔近景照片组（≥4 张） | ✅ **已提供**（img/11、img/12）→ [D-21](decisions.md) 升档：塔架形态按照片判读，端面短轴仍 `INFERRED`；界面口径改为"依据现场照片判读（非官方尺寸）" | 若再补更多角度/层间细节，调 `launcher.js` 的 `mainTower*OverH`、`levels`、平台与摆杆参数即可继续收敛 |
| **P-17** | 场地平面图或正射图 | D-20：园区为示意布局，界面挂"非实测"脚注 | 按图改 `scene.js` 的厂房/转运桥坐标与体量 |

## 四、需要你方拍板的收尾事项

1. **文案终审**：`docs/copy-draft.md` 的 5 张讲解卡 + 脚注（含术语口径、是否要英文版）。
2. **真机帧率**：请在目标展项设备打开 `?selftest=1`，把首行结果与 `GL=` 字段回传，我据此定档（30/15 fps）。
3. **镜头节奏**：分离特写的拉近幅度与停留时长是否需要加长（现按"看得清分离动作"取值）。
4. **是否要单文件 HTML**：P-11=A 选了"源码+脚本"，若展项现场只允许单文件投放，我再补一个打包脚本。

## 5. 视觉验收（三轮看图纪律）

- [x] `?selftest=1` 断言 **46/46**（软渲染下 fps 项靠降档兜底；v57 拆塔架断言，v59 加"默认不循环"，v60 加"焊接反探"，v62 加"分离拉开 + 全程无异常"，v75 加"植被成带"，v78 加"树完整落地"，v86 加"树干连续·相邻段对位"，v87~v90 加"节点顺序因果 / 俯仰压角 / 高度领先航程 / 分离后二级持续推力 / 箭体不跑出画面"，v91 加"关机先于星箭分离 / 飞船真的脱离上面级"，v92~v93 加"倒计时从 T-10 起"并把全程扩到 120s，v94 加"逐秒读秒不重不漏"，v95~v96 加"oMLX 人声通道可用或明确降级"，v97~v100 加"读秒落在开着的输出总线"）
- [x] **场地有文昌的样子**：`veg-belt(椰林成带·不侵入净空·画得出来)` —— 椰树 ≥100 株（tier=2 截枝后）/最近距离落在 20~95·D、成片率 ≥50%、灌木草斑 ≥60 段并入地面 mesh，并用 `info.reset()` + 开关 visible 的三角面差确认"真的画出来了"（D-26）
- [x] **树没被埋**：`veg-intact(树完整落地·不被地坪构件掩埋)` —— 地面 mesh 扣除植被色后的抬升顶点，水平半径 p75 ≤26·D（v75 之前发射台台面盘是 ~45·D，把外围地面连树脚一起埋掉），椰树单体几何 y 从 0.00·D 起、顶到 ≥5·D（见 D-27）
- [x] **树干没断节**：`trunk-continuous(树干纵向连续·相邻段对位)` —— 分层 ≥8、最大层间距 ≤0.75·D（缺一段会 ≥2）、最低层 y ≤0.9·D，加上构造级 `__dbg.trunkSeam ≤0.02`（相邻段圆心对位；轴向符号写反时质心横移 0.204·D，现在归零）；三段同心 + 半径单调递减 + 倾角逐段加大，见 D-28
- [x] **发射节点顺序符合因果**：`launch-sequence(节点顺序符合流程因果)` —— 12 节点 倒计时→点火→摆杆前抛→离架→出塔→程序转弯→助推器分离→整流罩分离→二级点火→级间分离→飞船分离→爬升淡出；硬约束：摆杆先于离架（余量 0.8s）、点火→离架 ≥1.5s（推力建立 2.4s）、二级起推早于解锁 0.5s（热分离），见 D-29
- [x] **转弯真的发生、且高度领先航程**：`gravity-turn(俯仰程序真的压角)` 出塔 2.0°→助推分离 24.6°→飞船分离顶格 41.3°（离架后先垂直爬升 4s）；`flight-path(低空段高度领先水平航程)` 助推分离处 93·D / 23·D（≥1.6×）。俯仰曲线定标三轮见 D-29，v92 因全程扩到 120s 按锚点重解一次见 D-31
- [x] **中国元素涂装（布置按甲方参考图 `img/13.png`，见 D-36）**：五星红旗按《国旗制法说明》网格构造（大星 (5,5)r=3、四小星 r=1 且角尖正对大星，偏差<1°）**烘在整流罩 +X 半壳自身 UV**（零额外 draw call、随罩脱落不悬空）+ 整流罩/助推器锥底深蓝环带 +「中国航天」竖排大字（h=1.70·D）+ CASC 圆标 + 一级段型号字；**默认开启**（P-08→C，2026-11-16 授权），`?nomarks=1` 回退占位色带；贴花按宿主分组（一级段随 stageOne 脱离不悬空）、弧心 u=0.25 朝正面机位、曲面比例复算≈1.50；两态各 45/45，draw call 41→44（≤45），见 D-35
- [x] **整流罩两半轴向与分离冲量同轴**：`fairing-halves-axis` 实测 (+0.616,0)/(−0.616,0)，与半壳解析值 (±2/π,0) 一致（旧版写反为 (0,±0.637)，导致两半朝切缝面互挤）
- [x] **读秒独立输出总线**：`voiceBus`（0.9，直连 destination）不经 `setRumble()` 驱动的轰鸣总线——倒计时阶段 `master.gain≈0`，挂那里必静音；播报路径带总线标记（omlx@voice/beep@master/tts-zh@system），断言 `voice-audible` 量总线电平与 ctx 状态；端点候选 `/tts`→`:8920/tts`（跨端口 CORS 已加）；点「🔊 音效」即试听一句"十"，预取就绪后按钮显示「🔊 oMLX 音效」，见 D-34
- [x] **oMLX 人声读秒**：`Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit`（音色 serena）经 `tools/shot_server.py` 的 `GET /tts` 反代接入；**密钥只在服务端解析**（env `OMLX_API_KEY` → 回退 `~/.opencodex/config.json`），源码/仓库/浏览器网络面板零密钥；音效开启即并发预取十条并解码（实测 10/10），合成缓存 `tools/.tts_cache/` 不入库；上游不可用自动降级系统 TTS／提示音，见 D-33
- [x] **倒计时读秒**：T-10→T-1 逐秒播报，优先系统中文 TTS（末三秒提速升调），无音色/引擎缺失自动降级 WebAudio 提示音；受「🔊 音效」开关约束、复位清空 TTS 队列；判据 `countdown-voice` 真实播放满 10s 要求序列恰为 [10..1]，本机 `引擎=beep`，见 D-32
- [x] **节奏给足**：倒计时从 T-10 起（`countdown-from-10` 读 HUD=10）；全程 86s→**120s**，相邻节点间隔 7.5~23s，只有"二级点火→级间分离 0.5s"（热分离）与"二级关机→飞船分离 0.8s"（先停车再放船）两对因果动作保持贴紧
- [x] **扩时长后派生量已重定标**：俯仰曲线按锚点反解（出塔 2.0°／助推分离 24.6°／顶格 41.3°，垂直段 2.4s→4.0s）、雾远界 720·D→900·D（否则末段箭体在淡出前就整块消失）、HUD 文案按 倒计时／点火推建／事件名 三段切，见 D-31
- [x] **星箭分离像航天器**：新增 `secCutOff`（二级关机，早于飞船分离 0.8s）；分离参数改为沿轴轻推（`vx 0.12·D / vz 0.04·D`）、`spin: 0`（靠 GNC 定姿，不翻滚）、`grav 0.006·D/s²`（近乎同轨不下坠）；判据 `craft-sep-visible` 量得分离后载荷与箭体相距 2.35·D（阈值 ≥0.8），见 D-30
- [x] **启停成对且防误杀**：`tools/shot_stop.sh` 补齐（此前 `shot_start.sh` 注释里承诺了该文件却不存在），按 pidfile + argv/cwd 自证 kill，**不用 `pkill -f`**（会杀自身 shell，也会误杀本机另一项目 Landmark3D 的同名 `shot_server.py :8900`）；端口→PID 反查在本机（非 root+沙箱）实测全部不可用，故不依赖
- [x] **取证通道本身可用**：`tools/shot_start.sh` 的探活改成 `POST /save` 探针（曾有一个 `python3 -m http.server` 抢占 :8920，GET 正常、POST 501，自检跑完不落盘却读到上一轮的旧结果——任何"写文件自证"都要先验证那条写路径）
- [x] **分离后仍有动力、镜头跟得住**：`stage-burn-after(分离后二级持续推力可见)` scaleY=0.93（此前只闪 1.6s 便无火滑行）；`camera-tracks-rocket(飞行中箭体不跑出画面)` 五节点抽测箭体 NDC |x|,|y|<0.8
- [x] **分离动作真的看得见**：`sep-visible(三次分离都拉开)` 量箭体与各脱落体的世界距离（一级 ≥1.2·D、助推器/整流罩 ≥0.8·D）并查坐标有限性；`stage-split` 另在静止态验证脱离机制
- [x] **一次异常不许静默**：帧内 try/catch 写进 `__dbg.frameErr`，`no-frame-error(全程无异常)` 收集 error/unhandledrejection 与帧内抛错（曾因 TDZ 让演示冻结在半程而断言全绿）
- [x] **杆端焊到构件**：`welded-nodes` 反探 **11** 个关键节点（臂根锚固座、平台柱脚、护笼立杆、管廊墩顶、台侧管线架、登台楼梯梯脚），要求四向里 ≥3 向被实体夹持；反探期间材质临时切 `DoubleSide`（默认 FrontSide 探不到出射面，会把埋在体积里的节点误判为悬空）
- [x] **自动行为能自己停下来**：不带 `?loop` 时，演示跑完复位即停住，不会再次起飞（D-22）
- [x] canvas 取证图 **12** 帧全部落盘（`shots/shot_*.jpg`，含三次分离瞬间）
- [x] **整屏 HUD 截图**（看标题/脚注可读性、按钮排布、飞行中字幕与进度条）——v57 起纳入验收：正是它暴露了"标题板加托底后与脚注重叠 5px、而旧断言仍绿"的问题（见 defect-list Q5）。留档：`shots/hud_pad_v58.jpg`（在架态）、`shots/hud_flight_v58.jpg`（飞行中带"级间分离·示意时序"字幕）
- [x] HUD 对比度复核：标题深色托底 + 双层投影；脚注 `top:110px` 与标题板底（101px）留 9px；倒计时补深色硬投影
- [x] `node tools/check-placeholders.mjs --copy` 通过（R1~R7，含 HTML 可见文本）
- [ ] 真实 GPU 上的帧率与降档表现（本机 SwiftShader 无法判定）
