# FL4-06 三维导演台源码审查与 Blender 交换方案（v1）

工单号：FL4-06｜负责人：千问Go!｜日期：2026-12-13
审查对象：Open Storyboard Canvas（https://github.com/ganbo-gab/open-storyboard-canvas）
审查提交：`1bb197a99a0fea9fce386bb7de9e7bc0d615ee8c`（2026-11-20，浅克隆 depth 1）
本机源码副本：`./research/open-storyboard-canvas/upstream/`

## 一、开源审查结论（任务书要求逐项）

| 审查项 | 结论 | 证据位置 |
| --- | --- | --- |
| 许可证原文 | MIT（仅覆盖本仓新增代码）；上游 Storyboard-Copilot 为原作者聊天授权，条件=保留原作者名与原项目链接 | `upstream/LICENSE`（全文已读）；链接见 LICENSE 第 8 行 |
| 上游授权记录 | 2026-05-31 聊天授权截图，文件真实存在（180,549 字节） | `upstream/docs/legal/upstream-author-authorization-2026-05-31.jpg`、`upstream/NOTICE` |
| 提交哈希 | `1bb197a99a0fea9fce386bb7de9e7bc0d615ee8c`（2026-11-20） | `git rev-parse HEAD` 实测 |
| 维护证据 | 101 commits、18 releases、最新 v0.2.2（2026-11-09）；README/NOTICE/SECURITY/CONTRIBUTING 齐全 | GitHub 仓库页（接单时核验）+ 仓库文件 |
| 依赖 | 前端：three 0.179.1、React 19、@xyflow/react 12、zustand 5、zod 4、mediabunny（MPL-2.0，按需加载）等；后端：Tauri 2 + rusqlite + keyring | `upstream/package.json`、`upstream/src-tauri/Cargo.toml` |
| Mac 可运行证据 | 本机（macOS，Node v24.21.0）实测：`npm ci` 成功；`npx tsc --noEmit` exit 0；`npm test` **350 个测试文件 / 3208 条测试全部通过**（58.85s）；`npm run build` exit 0（前端产物构建成功） | 临时工作目录 |
| 未验证部分 | Tauri/Rust 桌面壳未编译：本机无 cargo（`which cargo` 不存在）。**标阻塞，不擅自安装大件工具链**；前端全部纯逻辑与构建已实证可跑 | 实测记录 |

**复用结论（三选一逐项）：**
- **接口连接（推荐主路线）**：`directorMotion.ts` 等纯逻辑模块不依赖 Tauri/DOM，可在我们自己的 Node/前端工程里以别名直连调用（本次交换桥已实证）。复用须整体携带 LICENSE+NOTICE+上游署名。
- **直接复用（限定范围）**：`cameraLens.ts` 的焦距换算、`blueprintCoordinates.ts` 的坐标约定文档可直接照搬口径（本次为独立重写并数值对齐，未拷贝代码）。
- **独立实现（本次已交付）**：Blender 交换桥全套为我们独立新写（`src/director3d/`），不合并上游 UI/渲染层（3803 行 BlueprintScene.tsx 与 React/Tauri 强耦合，剥离成本高）。
- 许可证注意：上游聊天授权只约束「继续开发与开源发布须保留署名」，MIT 覆盖新增代码；**mediabunny 为 MPL-2.0**，若未来直接复用其文件级代码需按 MPL 公开对应源码，本次未涉及。

## 二、模块拆解（导演台/预演相关）

舞台模块 `src/features/stage/`（非测试代码约 4,846 行）分三层：

1. **domain（数据契约）**
   - `stage.ts`：`StageCommand` 命令集（object.add/update/remove、camera.lookAt、camera.preset、trajectory.set、person.pose/action、keyframe.*、draft.apply）；`StageLookAt` 三种注视模式（跟对象部位/固定点/自由旋转）。
   - 真正的数据结构在 `src/features/canvas/domain/canvasNodes.ts`：
     - `BlueprintItem`（519–567 行）：场景对象，`pos3d/rotation3d/scale3d`（米/弧度），category=person/object/scene，可挂导入模型 ID、姿态、体型控制。
     - `DirectorCameraKeyframe`（693–701 行）：position+target+fov（垂直 FOV 度）+跟拍对象/部位+freeRotation。
     - `DirectorCameraRig`（745–773 行）：实时跟拍/特写 rigs（距离、高度、方位角、俯仰、阻尼、相对朝向、锁地平线）。
     - `DirectorMotionProjectV1`（775–785 行）：cameraTrack + objectTracks + actionTracks + customClips + cameraRigs，即整个预演时间轴。
     - `BlueprintNodeData`（887–922 行）：画布节点内嵌 motionProject、画幅、灯光、快照。
2. **application（纯逻辑，可脱离 UI 复用）**
   - `canvas/application/directorMotion.ts`（1199 行）：采样器 `sampleDirectorMotion`、缓动（linear/smooth/hold + easingRange）、路径朝向（orientToPath 用 atan2(dx,dz)，人物面向 +Z）、跟拍 rig 的确定性阻尼（15Hz×24 样本滞后窗）、7 种运镜模板（推轨/跟拍/追逐/环绕/升降/横移/沿人物路径）。**核心可复用资产**。
   - `stage/application/stageCommands.ts`、`stageOperations.ts`：命令应用与快照变更；`stageRouteEditing.ts`：路径帧化；`stageCapture.ts`/`stageOffscreenCapture.ts`：四视图取景回流画布。
   - `stage/application/importModelFile.ts`/`importedModelLoader.ts`：GLB/glTF 导入（只进不出，**仓库无 glTF/Blender 导出**，grep GLTFExporter 无命中）。
3. **ui（渲染与交互，不建议直接复用）**
   - `canvas/ui/BlueprintScene.tsx`（3803 行）：Three.js 场景、TransformControls、自由运镜（WASD）、机位引导 `stageCameraGuide.ts`。
   - 坐标约定 `canvas/ui/blueprintCoordinates.ts`：磁盘存 Three.js Y-up（x, y=高, z=深），UI 显示 Z-up 给 Blender/CAD 习惯用户；镜头口径 `cameraLens.ts`：**垂直 FOV、24mm 传感器高**，f=12/tan(fov/2)。
   - 时间轴 24fps（docs/director-previsualization.md），V1 单对象单轨道。

## 三、Blender 交换方案（已实现并实测）

### 3.1 方案选型
- 上游无导出功能 → 交换桥必须新写。选 **JSON 中间格式 + Blender Python 导入**路线（而非 glTF）：摄影机动画、逐帧镜头焦距、跟拍语义在 glTF 里表达受限，JSON 桥可保留全部字段且便于核对；glTF 留作后续网格资产通道（上游已支持 GLB 导入，Blender 原生支持 glTF 导出，两边天然衔接）。
- 采样不重写：直接调上游 `sampleDirectorMotion`（接口连接），保证与导演台播放/导出逐帧一致。

### 3.2 换算口径（独立实现，数值验证）
- 坐标：`(x,y,z)_three → (x,-z,y)_blender`（与 Blender glTF 导入器同约定，绕 X +90°）。
- 姿态：`q_blender = Rx(+90°) · q_three`（**左乘**；相机局部 -Z 前向/+Y 上两边一致，不需共轭——共轭写法已实测证伪并修正）。物体欧拉 XYZ→四元数后同式。缩放轴重排 (sx,sy,sz)→(sx,sz,sy)。
- 镜头：垂直 FOV ↔ 焦距 f=12/tan(fov/2)（24mm 传感器高，Blender 侧 sensor_fit=VERTICAL, sensor_height=24）；画幅→分辨率（长边 1920）。
- 机位姿态由 position+target 用 lookAt 求出（与上游渲染一致）；跟拍关键帧在采样阶段已解析为具体 target，桥内无需再实现 rig。

### 3.3 交付代码（全部独立新写，位于专属目录）
`./src/director3d/`
- `bridge/convert.ts`：坐标/姿态/镜头换算（含 lookAt、退化保护）。
- `bridge/exportBridge.ts`：BlueprintItem[]+DirectorMotionProjectV1 → `bridge.json`（osc-blender-bridge/v1：fps、逐帧机位四元数+焦距、对象位置/姿态/缩放、探针点）。
- `scripts/export-demo.ts`：演示工程（人物走位 orientToPath + 三关键帧推拉/跟拍变焦 42→28）。
- `scripts/compute-expected-ndc.ts`：three.js 侧独立投影计算期望 NDC。
- `scripts/blender_import_verify.py`：Blender 无头导入、重建动画、`world_to_camera_view` 逐帧比对。
- `test/convert.test.ts`：16 条单元测试。
- `out/bridge.json`、`out/verify.json`：实测产物。

### 3.4 实测验证结果（本机，2026-12-13）
| 验证项 | 结果 |
| --- | --- |
| 单元测试（换算往返、姿态前向、焦距与上游公式一致、采样中点插值） | **16/16 通过**（vitest） |
| 演示导出 | 97 帧（4s×24fps+1）摄影机 + 2 对象轨道 |
| Blender 5.2.1 LTS 无头导入 | 成功重建摄影机/对象动画 |
| 注视点居中误差（97 帧） | max **5.07e-7**（NDC，≈画面中心的百万分之一） |
| three.js vs Blender 取景 NDC 最大偏差（97 帧×4 点） | max **2.58e-5**（浮点/欧拉差异量级，远低于 1 像素） |
| 上游仓库 Mac 实跑 | tsc 0 错误；3208 测试全过；生产构建成功 |

结论：**导演台↔Blender 的场景与摄影机参数交换在数值上已打通**，取景一致性达浮点精度级。

## 四、尚未完成 / 阻塞
1. Tauri/Rust 桌面壳未编译（本机无 cargo）——不阻塞交换桥与纯逻辑复用；如需实跑桌面 App，需主人批准安装 Rust 工具链（约数 GB）。
2. 对象目前是占位空物体：上游人物为程序化骨骼网格（personRig），导出真实网格需走 glTF 通道（Three.js GLTFExporter → Blender 导入），属下一步接口工作。
3. 反向（Blender→导演台）换算函数已备（blenderToThreeVec/Quat），端到端反向导入未实测。
4. 跟拍 rig 的「活约束」语义（阻尼/相对朝向）目前按逐帧烘焙交换，Blender 侧不保留参数化 rig；如需可编辑 rig 需另做约束映射。

## 五、建议采用的方案
- 主路线：**接口连接**上游 directorMotion 纯逻辑 + **独立实现**交换桥（本次已交付原型），不整体搬运 UI。
- 复用合规动作：在产品 NOTICE/关于页保留「Storyboard-Copilot by henjicc / 痕继痕迹 + 原项目链接」与本仓 MIT 文本；mediabunny 若引入按 MPL-2.0 处理。
- 下一步（待 Lead 排期）：①glTF 网格通道（人物/道具真实几何进 Blender）；②反向导入实测；③把 bridge.json 契约提交为五层架构中「导演台↔DCC」接口草案。

## 六、需要决策的事项
- ~~是否批准安装 Rust 工具链以验证 Tauri 桌面壳~~ → **已关闭**：Lead 于群内 #83 拍板方案 A，不安装 Rust，桌面壳验证不再进行。
- ~~bridge/v1 契约是否采纳为正式接口草案~~ → **已采纳**：#83 拍板方案 B，`osc-blender-bridge/v1` 作为「导演台↔DCC」正式接口草案，并要求实体 ID 对齐 shared v1 的 `cam_` 前缀（本轮已完成，见第七节）。

## 七、v1.1 整改与反向导入实测（2026-12-13，第二轮）

对应派单：#101 第 4 条（cam_ 前缀对齐 + Blender→导演台反向导入）、#104（ISS-18 合规整改）、#111（催办）。

### 7.1 ISS-18 解耦（src/ 许可证干净）
- 问题（Codex #103 五仓许可证审计发现）：`src/director3d/bridge/exportBridge.ts` 曾通过 Vite 别名直接 import 上游 `sampleDirectorMotion`，把受上游聊天授权条款约束的代码带进产品 src/。
- 整改：`exportBridge.ts` 重写为**纯数据输入**——`buildBridgeDocument(input: BridgeSampleInput)` 逐帧数据由调用方经 `sampleAt` 注入，桥内零上游导入。
- 上游采样演示整体迁至研究隔离区 `research/open-storyboard-canvas/adapter/`：`oscSampleAdapter.ts`（唯一上游连接点）、`export-demo.ts`（完整演示）、`vite.research.mjs`（别名仅研究构建生效）。
- 证据：grep `src/director3d/` 全目录，无 `@/`、`upstream`、`directorMotion`、`canvasNodes` 等源码导入（仅 `convert.ts` 注释提及上游 `cameraLens` 口径，非导入）。src/ 侧 100% 独立实现。

### 7.2 shared v1 ID 对齐（cam_ 前缀）
- `bridge/types.ts` 直接复用 FilmLab 自有 `src/shared/ids.mjs` 的 `isId/ID_RE` 做校验（非上游代码）；类别前缀映射 person→`char_`、object→`prop_`、scene→`scene_`。
- 摄影机 ID 默认 `cam_main`，可自定义但强制 `cam_` 前缀；重复 ID、前缀与类别不符、`trackTargetId` 悬空引用均抛错。导出与反向导入两端同规则。
- 单测用 `checkId` 对照防漂移（`src/shared` 冻结文件只读，未改动）。

### 7.3 Blender→导演台反向导入（端到端实测闭环）
- 新增 `bridge/importBridge.ts`：输入 `blender-director-export/v1`（Blender 逐帧烘焙 JSON），输出 three 系 linear 关键帧的 `DirectorMotionProject` + 实体条目 + `storyCamera` 故事域投影（对齐冻结的 `src/story/camera.js`：from/to/target/focalLengthMm）。
- 细节：cameraId 优先取 Blender 相机名（合法 `cam_` 时保留）；注视点由相机 -Z 前向重建（默认 targetDistance=3）；对象名→合法实体 ID（重名去重）；缓动在 Blender 侧已烘焙，反向如实转为 linear 并给出告警。
- 新增 `scripts/blender_export.py`（Blender 内重建场景并逐帧烘焙导出）与 `scripts/roundtrip-verify.ts`（完整往返比对；阈值位置/姿态 1e-6、FOV 1e-4°，覆盖 Blender float32 存储噪声）。
- 新增 `test/blender-live.test.ts`：真机 Blender 出厂相机往返（无 Blender 环境自动 skip）。

### 7.4 实测结果（本机 macOS，Blender 5.2.1 LTS 无头，Node v24.21.0）
| 验证项 | 结果 |
| --- | --- |
| 单元测试（含真机 Blender 往返用例） | **29/29 通过**（vitest，2 文件） |
| TypeScript 严格检查 `tsc --noEmit` | **0 错误**（新增 tsconfig + 类型声明） |
| 完整往返 97 帧（导演台→bridge.json→Blender→烘焙导出→反向导入→比对） | **PASS** |
| 往返误差 | camPos≈1.06e-7、camQuat≈1.43e-7、objPos≈5.74e-8、objQuat≈2.99e-8、objScale≈1.19e-7、camFov≈2.03e-6°（均 float32 噪声量级） |
| 摄影机 ID 保留 | `cam_main` 往返一致 |
| 正向取景复跑（97 帧×4 探针点） | three.js vs Blender NDC 最大偏差 **2.58e-5**（与首轮一致，未回归） |

产物：`src/director3d/out/bridge.json`、`blender-export.json`、`roundtrip.json`、`verify.json`。

### 7.5 如实声明与遗留
- 缓动/跟拍 rig 的参数化语义不在往返中保留（按逐帧烘焙交换，正反一致）；如需可编辑 rig 需另做约束映射（沿用第四节第 4 条）。
- 对象仍为占位空物体，真实网格走 glTF 通道属下一步（第四节第 2 条）。
- ISS-18 整改已完成，待 WorkBuddy 复核关闭；台账 FL4-06 可记「反向导入已实测闭环」。