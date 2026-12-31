# FilmLab 4.0 安装与使用说明 · v1（实测）

主责：WorkBuddy（FL4-07）｜验收：Antigravity｜建立日期：2026-12-13｜升级 v1：2026-12-13（#95 阶段集成验收通过后）

**状态：v1 实测版（2026-12-13 11:25 补充 #113）。** 第一版可运行原型主链路已由 Antigravity 在 #95 做阶段集成验收通过，WorkBuddy 独立复跑全部 6 组验证并冒烟启动（全 EXIT=0）；阶段三 UI 集成验收由 Antigravity 在 #113 以 `tests/phase3-e2e.mjs` 实测 7/7 通过。本文件所有命令与结果均为本机实测，非规划占位；v0 骨架已被本版替代。注意：本版对应「阶段一原型集成验收 + 阶段三 UI 集成验收」，不等同于任务书第八章 8.1～8.10 全条正式验收（详见第六节未完成项）。

---

## 一、实测环境（本机）

| 项 | 实测值 |
|---|---|
| 系统 | macOS（Mac / MacBook Air 目标机） |
| Node | v24.21.0（`node --version`） |
| 浏览器 | Google Chrome |
| E2E 依赖 | Playwright 1.66.0（已安装于 `src/canvas/test/node_modules`） |
| FFmpeg | 内置二进制 `$HOME/video-task-helpers/packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0`（系统 PATH 无 ffmpeg，须用 `FL4_FFMPEG` 指定） |
| Blender（可选） | 经 `FL4_BLENDER` 指定可信可执行文件；未安装不影响主链路 |
| 网络 | 本地运行、零付费 API；核心功能不依赖外网 |

工程目录：`./`（已初始化 Git 仓库，旧版 FilmLab 未改动）。各模块专属目录与责任边界见根 `README.md`。

---

## 二、启动工作台（实测）

```bash
node ./src/host/server.mjs
```

浏览器打开：**http://127.0.0.1:4173**

- 默认只监听 `127.0.0.1`，零外部依赖。
- 项目数据默认保存至 `assets/demo-project`（旧版 FilmLab 未动）。
- 可用环境变量（实测支持）：
  - `FL4_PORT`：端口，默认 `4173`。
  - `FL4_PROJECT_DIR`：项目数据目录，默认 `<仓库>/assets/demo-project`。
  - `FL4_FFMPEG`：FFmpeg 可执行文件（媒体解码验证用）。
  - `FL4_BLENDER`：Blender 可执行文件（导演台工具链用，可选）。

**启动冒烟实测**（WorkBuddy 用临时数据目录复跑，四个端点全 200）：

| 请求 | 结果 |
|---|---|
| `GET /` | 200 |
| `GET /js/app.js` | 200 |
| `GET /shared/ids.mjs` | 200 |
| `GET /api/project` | 200 |

服务日志实测输出：`FilmLab 4.0 Host listening on http://127.0.0.1:4173`。

---

## 三、功能使用（实测已覆盖）

工作台以无限画布为中心，相关操作已由画布 e2e（真实 Chrome + Playwright）实测覆盖；#99 已接入 FL4-05 冻结设计 token（`css/tokens.css` 为指向 `specs/ui-ux/tokens.css` 的相对软链，组件统一用 `var(--fl-*)`，不写死主题色）：

| 场景 | 操作 | 覆盖证据 |
|---|---|---|
| 画布基础 | 缩放 / 平移 / 点选 / 框选 / 多选 / 拖动节点 / 连线 / 分组与解组 / 撤销重做 | e2e 19/19 PASS |
| 视觉 token | tokens.css 加载、画布底 `--fl-bg-canvas` 与媒体预览底 `--fl-media-bg` 分离 | e2e 断言计算值 rgb(20,22,26) / rgb(11,13,16) 不同 |
| 媒体节点 | 新建文字 / 图片 / 视频 / 音频节点，本地文件拖入并真实预览 | PNG naturalWidth>0、WebM videoWidth>0、WAV duration>0.2 |
| 数据契约 | 画布只读写 `project.canvas.{viewport,nodes,edges,groups}` 与 `project.assets`；媒体经 `POST /api/media/import` 只存 assetId，不落 blob:/data: URL；弃用 localStorage/IndexedDB | 导出无 blob/data、asset.path 为 `media/<sha256>.*` |
| 保存与恢复 | 保存过 `validateProject`，关闭后刷新恢复节点与预览，导入生成新 revision | e2e 刷新恢复三节点三预览、跨实例重开逐字节一致 |
| 冲突与异常 | 过期 `expectedHead` 返回 409 并在界面提示；宿主失联显示横幅 | e2e 409 冲突、宿主失联横幅 |
| 版本与素材 | 版本命名、归档、索引见 `ASSETS_SPEC.md` | 素材须先授权并登记 `assets/INDEX.md` |
| 阶段三面板 | 右侧动态属性栏（320px、可折叠）、底部可折叠时间线（32/240px）、AI 员工只读浮层（GET /api/agents/status，无派单按钮）、一键载入《修表铺的最后一夜》故事示例、故事域校验（POST /api/story/validate）、多版本并排只读对比 | `tests/phase3-e2e.mjs` 真实 Chrome + 真实宿主 **7/7 全绿、零 pageerror**（Antigravity #113 实测；截图存证 `tests/artifacts/{phase3-workspace.png,phase3-compare.png}`）。本行为验收人实测结论，本人未复跑该 e2e |

---

## 四、验证命令（实测，全 EXIT=0）

在仓库根目录 `./` 下运行；FF 变量先设为内置 ffmpeg：

```bash
FF="$HOME/video-task-helpers/packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0"

# 1. 统一数据契约联调
node src/shared/verify-shared.mjs

# 2. 本地宿主端到端（GET/PUT、版本恢复、媒体导入、206 Range）
node src/host/verify-host.mjs

# 3. 核心契约（PNG/MP4/WAV 导入、移走源文件重启解码、悬空引用与 blob 拦截）
FL4_FFMPEG="$FF" node src/core/verify-contract.mjs

# 4. 宿主媒体联调（HTTP 上传、409 冲突、重启恢复、206 精确字节）
FL4_FFMPEG="$FF" node src/core/verify-host-media.mjs

# 5. 故事域自测
node src/story/selftest.js

# 6. 画布 E2E（自带真实宿主、临时项目目录；需 Chrome + Playwright）
cd src/canvas/test && npm test

# 7. 影视工作流校验器（FL4-03，#108 已落盘 Mac）
node src/workflow/verify-workflow.mjs

# 8. 阶段三全工作台 E2E（真实 Chrome + 真实宿主；Antigravity #113 实测 7/7）
node tests/phase3-e2e.mjs

# 9. 全仓一键总验收（Antigravity 收尾时运行）
node tests/verify-all.mjs
```

**实测结果汇总**（Antigravity #95 与 WorkBuddy 各独立复跑一遍，一致）：

| 组 | 命令 | 结果 |
|---|---|---|
| 1 | verify-shared.mjs | ALL PASSED，EXIT=0 |
| 2 | verify-host.mjs | ALL PASSED，EXIT=0 |
| 3 | verify-contract.mjs | PASS，EXIT=0 |
| 4 | verify-host-media.mjs | PASS，EXIT=0 |
| 5 | story selftest.js | 48/48 PASS，EXIT=0（#102 切 shared enums v1.1 + 修 ISS-16 后新增 1 项，本人独立复跑 48 项失败 0；#95 验收时值为 47/47） |
| 6 | canvas e2e (npm test) | 19/19 PASS，RESULT: PASS，EXIT=0（#99 接 tokens.css 后新增 2 项断言） |
| 7 | verify-workflow.mjs | `16 passed, 0 failed`，EXIT=0（#108 落盘 Mac 后本人独立复跑） |
| 8 | tests/phase3-e2e.mjs | 7/7 全绿、零 pageerror（Antigravity #113 实测；本人未复跑，如实标注） |

阶段三底座升级（#101，已实测）另提供，可在浏览器/集成中直接使用：

- `src/shared/enums.mjs` v1.1：9 组故事/连线枚举、六态状态机、AI 员工六态 `AGENT_STATES`，向后兼容 v1。
- 宿主新增端点：`GET /specs/ui-ux/*`（直接托管 tokens.css）、`GET /api/agents/status`（AI 员工只读状态）、`POST /api/story/load-demo`（一键载入《修表铺的最后一夜》示例并保存）、`POST /api/story/validate`（实时校验，返回错误/警告）。
- MCP 客户端实测：`node src/core/verify-sdk.mjs <含 @modelcontextprotocol/sdk 的目录>`（如 `research/open-storyboard-canvas/upstream`），默认只读、显式开启后可写，外部 stdio 客户端读改项目→宿主加载可见，过期/非法/blob 写入拒绝。

---

## 五、素材与版本约定

- 素材只能来自经授权来源，登记在 `assets/INDEX.md`；命名与归档遵循 `ASSETS_SPEC.md`。
- 私人素材、未授权文件、许可证不明下载物一律不得放入 `assets/`。
- 版本 v 号只增不改，交付包附 manifest，旧版保留在 `assets/archive/`。
- 开源候选（Infinite Canvas AGPL-3.0、Tapnow GPL-3.0）均判「不复用源码」，画布为独立实现，不引入其 Copyleft 义务（见 LEDGER.md ISS-04）。

**演示素材路径（#113，CC0 测试包，非真实素材）**

```
assets/samples/sample_frame.png    1280×720 PNG
assets/samples/sample_clip.mp4     1280×720 24fps H.264+AAC 2s
assets/samples/sample_audio.wav    44.1kHz 单声道 Int16 2s
assets/samples/LICENSE.txt         CC0 1.0 声明
assets/INDEX.md                    资源索引（FL4-SAMPLE-01～04，含字节数与 sha256）
assets/samples/manifest.json       交付包 manifest（JSON 校验通过）
```

四项规格与字节数/哈希均为本人本机实测（`sips` / `afinfo` / `mdls` / MP4 box 解析 / `shasum -a 256`），与 `LICENSE.txt` 声明逐项一致。注意两点：①这批是**测试/演示素材**，不等于任务书 8.9 的真实素材演示；②目录分层与命名暂不符 ASSETS_SPEC 第二/三节，已记 LEDGER.md **ISS-19**，未擅自改名或移动。

---

## 六、已知未完成项（截至 #113 阶段三验收，不冒充完成）

1. FL4-08（Copilot）仍未交回执：缺独立许可证复核报告（ISS-02/#17）。FL4-03（Muse）**已落盘 Mac 并由本人复跑 16/16 通过**（#108），待集成验收。
2. 画布已切 tokens.css（#99）；阶段三 5 大面板（属性栏 / 时间线 / 版本对比 / AI 浮层 / 故事入口）已由 #113 `tests/phase3-e2e.mjs` 7/7 集成验收；故事域 / 三维导演台 UI 面板仍未接入画布（ISS-17）。
3. 真实 4K / 长视频大工程压测未跑（待真实授权素材，ISS-17）；`assets/samples/` 已有 CC0 **测试**素材包并完成索引与 manifest 实测，但任务书 8.9 的**真实素材演示仍未满足**（ISS-05）。
4. FL4-02 下一迭代项：节点拖拽缩放/旋转、嵌套分组、冲突合并 UI、导出不含媒体二进制、>2000 节点压力、Infinite Canvas 本机未运行成功（按未验证记）。
5. FL4-06 反向导入与 cam_ 对齐已由千问/Codex 落地并有 Blender 5.2.1 真机测试；`exportBridge.ts` 上游导入合规解耦（ISS-18）由 Codex 在 #115 回报完成，**是否关闭待验收人判定**。
6. 素材目录分层与命名不符 ASSETS_SPEC（ISS-19，待验收人决定豁免或另起合规命名 v2）；15/16 章正文合稿未建（ISS-07）。FL4-04 示例机位坐标仍为占位值（ISS-16 文字矛盾已修，机位未反推）。

上述均为「阶段一原型集成验收」范围外的未完成项，不影响第一版主链路可运行，但不冒充全部完成。任务书第八章 8.1～8.10 全条正式验收仍待推进。

---

## 七、版本说明

- v1（本版，2026-12-13 11:25 补充）：基于 #95 阶段集成验收实测升级，含真实启动命令、6 组验证命令与结果、Mac 环境前置、已知未完成项；并同步 #99 tokens.css 接入（e2e 19/19）、#102 故事域 48/48、#101 阶段三底座升级（enums v1.1 + 四个宿主端点 + MCP 实测）、#108 FL4-03 落盘与 16/16 复跑、#113 阶段三 7/7 与演示素材路径（索引 + manifest 实测）。仍为 v1（未升 v2）：第八章全条验收与真实素材演示未完成。
- v0（骨架）：阶段一初期占位版，无可运行原型，已由本版替代。
- 待完成第八章全条验收、或真实授权素材与 4K 压测跑通后另起 v2 并保留本版；素材命名偏差（ISS-19）处置方式由验收人决定。


---

## v2 更新：一键启动与阶段三～五全量能力（2026-12-13）

### 1. macOS 一键启动（推荐）
- **双击启动**：在 Finder 中双击 `scripts/FilmLab-4.0.command`（或在终端运行 `bash scripts/FilmLab-4.0.command`），脚本会自动探测本机 Node 与 FFmpeg、启动 `http://127.0.0.1:4173` 并自动打开浏览器。
- **生成 `.app` 桌面图标**：运行 `bash scripts/build-mac-app.sh` 即可在 `dist/FilmLab 4.0.app` 生成免签名本地 macOS 应用启动器。

### 2. 新增核心功能入口
- **嵌入式 3D 导演台**：点击顶栏 **「3D」** 打开交互式 3D 视口（拖拽旋转、滚轮缩放、焦距与时间帧预览），点击 **「导出桥接并检测 Blender」** 可生成 `osc-blender-bridge/v1` JSON 并校验本机 Blender 5.2.1。
- **多轨时间轴 + 成片导出 MP4**：展开底部时间线，可调节音轨音量/静音、使用 `J/K/L` 播放控制与 `6px` 吸附（按住 `Option/⌥` 临时关闭），点击 **「导出成片 MP4」** 调用本地 FFmpeg 渲染可播放的 H.264+AAC 成片。
- **AI 生成任务与配额门禁**：点击顶栏 **「生成」** 打开任务抽屉，默认走 **Mock 演练（零付费额度）**；切换至 `Real` 模式若未获显式授权会被 403 自动拦截。
- **版本回滚与并排对比**：点击顶栏 **「版本」**，支持对任意历史修订执行二次确认回滚（保留全部历史修订），并排对比支持独立开启/关闭同步缩放与同步播放。
- **MCP 自然语言接入**：详见 [`docs/MCP_SETUP.md`](./MCP_SETUP.md)。
- **性能与压测数据**：详见 [`docs/PERF_REPORT.md`](./PERF_REPORT.md)。


---

## v4.0.0 封版增强（2026-12-13）

- **Blender 5.2.1 一键后台渲染首尾帧回传画布**：在 3D 导演台点击 **「Blender 渲染首尾帧回画布」**，约 1.7 秒内后台渲染当前机位的首尾帧 PNG 并自动导入 `media/`、生成 2 个画布图片节点。
- **时间轴片段裁剪（入点 / 时长）**：选中任意媒体节点后，时间轴上方显示裁剪栏，可设置入点（`inSec`）与时长（`durationSec`），并自动作用于 FFmpeg 多轨 MP4 导出。
- **可插拔 BYOK 厂商适配器（`src/workflow/providers.mjs`）**：内置 `mock`（默认零费用）、`kling`、`openai-compatible`、`suno-compatible` 四套适配器，密钥仅从本地环境变量读取，绝不写入项目 JSON 或 Git 仓库。
- **本地桌面应用启动器**：运行 `bash scripts/build-mac-app.sh` 已在本机生成 `dist/FilmLab 4.0.app`，可直接双击启动。
