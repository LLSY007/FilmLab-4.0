# FL4-02 · Infinite Canvas / Tapnow 源码审查

- 工单：FL4-02｜负责人：OpenCode｜派单 #60｜接单 #68
- 审查时间：2026-12-13（本机实测，命令与输出见 `evidence/`）
- 约束：不付费、不调收费 API、不上传私人素材、许可证不明代码不合并。

## 结论（先看）

| 项目 | 许可证 | 代码形态 | 结论 | 理由 |
|---|---|---|---|---|
| Infinite Canvas | **AGPL-3.0** | Go 后端 + Next.js 16 前端，完整应用 | **不复用源码**，只参考交互 | AGPL 网络使用条款会波及整个 FilmLab；且它是完整应用不是可嵌入库 |
| Tapnow | **GPL-3.0** | 单文件 `index.html`，1.34 MB，代码压缩混淆 | **不复用源码**，只参考交互 | 无模块边界、无法按需摘取；GPL 传染性 |
| 自研画布 | 本项目自有 | 原生 ES Module，零第三方运行时依赖 | **独立实现**，已接 shared v1 + 宿主 | `src/canvas/`，读写 `project.canvas`/`project.assets`，e2e 通过 |

**没有把任何上游源码复制或合并进 `src/canvas/`。** 上游仅作为交互与数据模型参考；实现、命名、结构均为独立编写。

## 1. Infinite Canvas

- 仓库：https://github.com/tigerowo/infinite-canvas
- 克隆提交：`b3d5ac3e7ee3f0411fc29d5c53d85445f81aed0f`（2026-12-13，`feat(settings): redesign admin settings layout`）
- 版本文件：`VERSION` = `v0.8.6`
- 许可证原文（按提交固定）：https://github.com/tigerowo/infinite-canvas/blob/b3d5ac3e7ee3f0411fc29d5c53d85445f81aed0f/LICENSE
  - 本地核对：`LICENSE` 首行为 `GNU AFFERO GENERAL PUBLIC LICENSE Version 3`。
- 技术栈：Go 1.25（Gin / GORM / SQLite / MySQL / PostgreSQL）+ Next.js 16.2.9 + React 19.2.5；另有 `canvas-agent` 与 ComfyUI bridge。
- 依赖规模：前端 `dependencies` 33 个、`devDependencies` 7 个；`go.mod` 直接/间接依赖 61 行。关键前端依赖：zustand、localforage、mediabunny、antd、@photo-sphere-viewer/core、@xyflow 未使用（画布为自研）。
- 维护证据：浅克隆最近提交为 2026-12-13，`VERSION` 0.8.6，仓库结构完整（README / Docker / CI / CHANGELOG）。本次未统计 star 数，不做未核实声明。
- 可参考的代码路径（只读审查，未复制）：
  - `web/src/app/(user)/canvas/components/infinite-canvas.tsx`：select/pan 工具、指针平移、滚轮缩放、空白点击判定。
  - `web/src/app/(user)/canvas/components/canvas-node.tsx`：节点渲染与交互。
  - `web/src/app/(user)/canvas/components/canvas-connections.tsx`：贝塞尔连线 `M … C …`、`pointerEvents: stroke` 点击命中。
  - `web/src/app/(user)/canvas/components/canvas-mini-map.tsx`、`canvas-zoom-controls.tsx`：小地图与缩放控件。
  - `web/src/app/(user)/canvas/utils/canvas-group.ts`：按节点包围盒分组、拖动吸附。
  - `web/src/app/(user)/canvas/utils/canvas-alignment.ts`、`canvas-export.ts`、`canvas-camera.ts`。
  - `web/src/app/(user)/canvas/stores/use-canvas-store.ts`：项目节点/连线/视口持久化（localforage + 远端 API）。
- Mac 可运行证据：**未实测运行，明确阻塞**。本机 `go` 与 `bun` 均不存在（`evidence/environment.txt`），前端完整运行还依赖后端与数据库配置；本次只完成源码级审查，**不记为已验证可运行**。
- 复用结论：**接口连接也不采用**。它是完整产品，不是库；若未来需要其全景/AI 能力，只能以独立进程 + HTTP 接口方式评估，且必须先过 AGPL 合规评审。

## 2. Tapnow

- 仓库：https://github.com/LinXueyuanStdio/Tapnow
- 克隆提交：`2b4b8b9b3188cd2346e69bbd910e6ef66529f939`（2026-05-20，`chore update 2 files`）
- 许可证原文（按提交固定）：https://github.com/LinXueyuanStdio/Tapnow/blob/2b4b8b9b3188cd2346e69bbd910e6ef66529f939/LICENSE
  - 本地核对：`LICENSE` 首行为 `GNU GENERAL PUBLIC LICENSE Version 3`。
- 代码形态：`index.html` 单文件 1,343,104 字节，压缩混淆的 bundle；无构建脚本、无模块边界；README 自述为 AI 原生单文件实验项目。
- 内联依赖（从 bundle 字符串可见，均为宽松许可，但受整体 GPL-3.0 约束）：JSZip（MIT）、pako（MIT）、marked（MIT）、i18next（MIT）。
- 功能证据（对 bundle 字符串统计，非功能验证）：`pan` 349、`group` 96、`connection` 53、`zoom` 49、`localStorage` 109、`IndexedDB`/`indexedDB` 13、`audio` 10、`undo` 3、`marquee` 1。
- Mac 可运行证据：**已实测可加载**。
  - 方式：`python3 -m http.server 8791` 于 `upstream-tapnow/`，Playwright 驱动本机 Google Chrome 打开 `http://127.0.0.1:8791/index.html`。
  - 结果：页面标题 `Tapnow Studio`；渲染出 21 个按钮、22 个 SVG；`evidence/tapnow-probe.json`。
  - 控制台 2 条错误：一条 `ERR_CONNECTION_REFUSED`（bundle 尝试连接其默认模型服务）、一条 404（资源缺失）。**只验证「能打开」，未验证生成/保存等业务流程。**
  - 截图：`evidence/tapnow-load.png`。
- 复用结论：**仅参考交互，不复用代码**。压缩单文件无法安全摘取模块，且 GPL-3.0 与 FilmLab 的交付方式冲突。

## 3. 对自研画布的取舍

从两者吸收的是「做什么」，不是「怎么写」：

- 无限缩放/平移、空白框选、多选、节点拖拽、贝塞尔连线、分组、撤销/重做、本地媒体预览、项目持久化。
- 未采用其代码的原因：AGPL/GPL 传染、上游是完整应用而非库、bundle 不可维护。
- 自研实现为原生 ES Module，零第三方运行时依赖，已接入冻结的 `src/shared` v1 与 `src/host/server.mjs`：读写 `project.canvas.{viewport,nodes,edges,groups}`，媒体经宿主 `importMedia` 落项目内 `media/`，不持久化 `blob:`/`data:` URL。实测结果见 `../../src/canvas/README.md` 与 `evidence/filmlab-canvas-e2e.log`。

## 4. 证据清单

| 文件 | 内容 |
|---|---|
| `evidence/environment.txt` | macOS/Node/Go/Bun 版本、两仓提交、依赖数量、bundle 大小 |
| `evidence/probe.mjs` | Tapnow 加载探针（Playwright + 本机 Chrome） |
| `evidence/tapnow-probe.json` | 探针输出：标题、DOM 计数、控制台错误 |
| `evidence/tapnow-load.png` | Tapnow 加载截图 |
| `evidence/filmlab-canvas-e2e.log` | 自研画布对真实宿主的 19 项 e2e 输出（含 FL4-05 tokens、503 节点性能与 409 冲突） |
| `evidence/filmlab-canvas-final.png` | 自研画布最终截图（图片 / 视频 / 音频 3 个媒体节点） |
| `upstream-infinite-canvas/`、`upstream-tapnow/` | 浅克隆源码（已被 `.gitignore` 排除，可用上述提交哈希复现） |

复现：

```bash
git clone --depth 1 https://github.com/tigerowo/infinite-canvas upstream-infinite-canvas
git clone --depth 1 https://github.com/LinXueyuanStdio/Tapnow upstream-tapnow
git -C upstream-infinite-canvas rev-parse HEAD   # b3d5ac3e…
git -C upstream-tapnow rev-parse HEAD            # 2b4b8b9b…
```

## 5. 尚未完成 / 风险

1. Infinite Canvas 未实跑：缺 Go 1.25 与 bun，且需要后端/数据库；如需验证，应另开环境，不能在本机擅自安装系统级工具链。
2. Tapnow 只验证加载，未验证其保存、恢复、媒体预览；其默认模型服务未配置，连接错误属预期。
3. 两仓的许可证页只核对了克隆内 `LICENSE` 原文与提交哈希，未逐项审计其全部传递依赖；正式合并前需 FL4-08 独立复核。
4. 未评估两仓的商标、素材与示例图片授权；本报告只覆盖代码许可证。
