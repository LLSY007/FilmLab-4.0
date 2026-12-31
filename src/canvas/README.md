# FL4-02 · 无限画布（FilmLab 4.0）

工单：FL4-02｜负责人：OpenCode｜派单 #60｜接单 #68｜`src/shared` v1 接入完成｜FL4-05 `tokens.css` 已接入。
工程：FilmLab 4.0 独立工程（不修改旧版 FilmLab）。

本模块是**独立实现**，没有复制 Infinite Canvas（AGPL-3.0）或 Tapnow（GPL-3.0）的代码，只参考其交互。源码审查见 `research/infinite-canvas-tapnow/README.md`。

## 运行（需要 FL4-09 宿主）

画布不再自己存 localStorage/IndexedDB，而是读写 `project.canvas` 与 `project.assets`，由 `src/host/server.mjs` 连接 `src/core` 与 `src/shared`。

```bash
cd .
node src/host/server.mjs          # 默认 127.0.0.1:4173
# 浏览器打开 http://127.0.0.1:4173/
```

可选环境变量：`FL4_PORT`（端口）、`FL4_PROJECT_DIR`（项目目录，默认 `assets/demo-project`）。宿主只监听 127.0.0.1。

如果直接打开静态文件或未启动宿主，页面会显示「未连接 FilmLab 宿主服务」横幅，不会静默丢数据。

## 已实现（均经 e2e 实测）

| 能力 | 实现 | 验证方式 |
|---|---|---|
| 无限画布缩放 / 平移 | viewport `{x,y,zoom}`，世界坐标 ↔ 屏幕坐标换算 | Ctrl/⌘ + 滚轮缩放、空格 + 拖动平移 |
| 多选 / 框选 | Shift 点选；空白拖拽框选；Ctrl/⌘+A | 框选两个节点、分组前置选择 |
| 节点拖拽 | 选中集合整体拖动，拖动前快照撤销 | 真实指针拖动节点并断言世界坐标变化 |
| 连线 | 从节点右端口拖到目标节点，贝塞尔曲线 | 端口拖拽后断言 1 条边 |
| 分组 / 解组 | 组边框 + 组头，拖动组头移动全部成员；成员关系写 `node.groupId` | 分组 → 撤销 → 重做 |
| 撤销 / 重做 | 画布 + 素材快照，内存最多 120 步 | Ctrl/⌘+Z、Ctrl/⌘+Shift+Z |
| 文字 / 图片 / 视频 / 音频节点 | 文字编辑；媒体节点用宿主 `importMedia` 的本地预览 URL | 图片 `naturalWidth>0`、WebM `videoWidth>0`、WAV `duration>0` |
| 本地文件拖入 / 选择 | 拖放到画布或工具栏选择文件，POST 到宿主 | 三种媒体真实导入并保存 |
| 保存 / 关闭重开恢复 | PUT `/api/project`，宿主按 `expectedHead` 生成 revision；媒体文件在项目目录 `media/` | 刷新后 3 个节点与 3 种预览全部恢复 |
| 项目 JSON 导出 / 导入 | 导出完整 4.0.0 项目 JSON，不含 `blob:`/`data:` URL | 导出文件过 `validateProject`，再导入生成新 revision |
| 大规模画布性能 | 视口外节点 `visibility:hidden` 剔除 | 503 节点、23 个可见，一次平移渲染约 26–33 ms（多次运行） |
| 视觉 token（FL4-05） | 只在 `:root` 引入一次 `tokens.css`，组件统一 `var(--fl-*)`；画布底与媒体预览底分开 | e2e 断言 `--fl-accent`、`--fl-bg-canvas`、`--fl-media-bg` 已加载且生效 |
| 宿主失联处理 | `GET /api/project` 失败时显示明确横幅 | 路由强制失败后不抛页面异常 |

## 操作

- 平移：空白处拖动为框选；空格 + 拖动或鼠标中键拖动为平移；滚轮平移。
- 缩放：Ctrl/⌘ + 滚轮，或工具栏 －/＋；`F` 适应全部，`0` 回到 100%。
- 连线：鼠标移到节点右侧端口，按住拖到目标节点松开。
- 编辑文字：双击节点正文输入；双击画布空白直接新建文字节点。
- 删除：选中后按 Delete；删除节点会同时清理相关连线与只剩 1 个成员的分组。
- 分组：选中 ≥2 个节点后 `Ctrl/⌘+G`，解组 `Ctrl/⌘+Shift+G`。
- 保存：自动保存（500 ms 防抖），`Ctrl/⌘+S` 或「保存」立即保存。

## 数据与存储（对齐 `src/shared` v1）

- 只写 `project.canvas.{viewport,nodes,edges,groups}` 与 `project.assets`；`story/tasks/reviews/timeline` 等其他字段原样保留，不覆盖。
- 节点是字典 `nodes[nodeId]`，字段见 `schema.md`；ID 全部由 `src/shared/ids.mjs` 的 `newId()` 生成。
- 媒体：拖入文件先 POST `/api/media/import`，宿主返回 `assetId`、项目内相对路径、sha256、字节数；画布把 asset 写入 `project.assets`，节点只存 `assetId`。预览 URL 由相对路径实时拼出，**不落盘 blob:/data: URL**。
- 保存：PUT `/api/project` 携带 `expectedHead`；冲突返回 409 时状态栏报错并提示刷新，不静默覆盖。
- 撤销/重做历史只在内存，不写入项目文件。
- 关闭页面前会尝试保存；但浏览器不保证异步请求完成，最终以宿主 revision 为准。

## 测试

```bash
cd src/canvas/test
npm install      # 只装 playwright 库；使用本机 Google Chrome（channel: chrome）
npm test
```

测试脚本自己启动 `src/host/server.mjs`（临时项目目录、随机端口），不依赖外网，也不接触真实项目。最近连续 3 次结果一致：

```
FL4-02 canvas e2e (host + shared v1)
  ✓ FL4-05 tokens.css loaded; canvas and body use --fl-bg-canvas
  ✓ host boots a 4.0.0 project with an empty canvas
  ✓ text node added; title follows edited text and saves
  ✓ node drag moves the node in world coordinates
  ✓ connection created by dragging the output port
  ✓ marquee selection selects both nodes
  ✓ group, undo and redo work through the shared node.groupId relation
  ✓ deleting one group member removes the orphan group; undo restores both
  ✓ ctrl+wheel zoom and space+drag pan are persisted
  ✓ delete removes selected nodes, edges and orphan groups
  ✓ host importMedia + real image/video/audio previews (3 assets)
  ✓ media preview background uses --fl-media-bg, distinct from canvas
  ✓ saved project passes the frozen validateProject and uses relative asset paths
  ✓ reload restores nodes and all three media previews from the host
  ✓ export writes a schema-valid project JSON without blob:/data: URLs
  ✓ import saves a new revision through the host (head advanced)
  ✓ missing host shows a clear banner instead of throwing
  · perf: 503 nodes, 23 visible (culled), pan render 28.5 ms
  ✓ 503-node canvas culls offscreen nodes and pans under 1s
  ✓ stale expectedHead gets 409 and a visible error instead of overwriting
RESULT: PASS
```

> 性能数字是本机单次实测（Apple Silicon、Chrome、503 节点），不是产品指标承诺。视频/音频测试素材在运行时由浏览器 MediaRecorder 与 Node 生成，不依赖外部下载。

## 尚未完成 / 限制

1. 节点暂不支持拖拽缩放与旋转；连线只有「输出→输入」一种语义，暂无端口类型与数据校验。
2. 分组为单层，不支持嵌套；组几何由成员实时推导，项目里只持久化分组 id/title 与成员的 `groupId`。
3. 导出 JSON 不含媒体二进制；在另一台机器/另一个项目目录导入时，需把 `media/` 一并复制，否则预览为 404（数据校验本身不检查文件存在）。
4. 删除媒体节点或撤销媒体导入不会删除已写入项目 `media/` 的文件：宿主没有删除接口，避免误删共享素材；旧素材暂时保留。
5. 保存冲突只提示刷新，尚未做「保留本地 / 采用远端」的合并 UI。
6. 画布尚未实现右侧属性栏与底部时间线，因此 FL4-05 的 `--fl-inspector-*` / `--fl-timeline-*` 暂未使用；后续加面板时按规范接入（折叠用宽度过渡，不用 `display:none`）。
7. 未做多人协作、项目缩略图与节点搜索。
8. 性能只做了视口剔除；更大规模（>2000 节点）需要分块渲染或 Canvas/WebGL 层。
9. 尚未做真实素材（4K/长视频/大音频）的加载与内存压力测试。

## 目录

```
src/canvas/
  index.html          # 页面骨架（工具栏 / 舞台 / 状态栏 / 宿主横幅）
  css/tokens.css      # 软链 → specs/ui-ux/tokens.css（FL4-05 冻结，单一来源）
  css/canvas.css      # 视觉与节点、端口、分组样式（只用 var(--fl-*)）
  js/model.js         # 节点/边/分组模型与几何工具（对齐 shared v1）
  js/store.js         # 状态、历史、宿主保存、媒体导入、分组逻辑
  js/host.js          # 宿主 HTTP 客户端
  js/render.js        # 增量渲染、边、分组、视口剔除
  js/interactions.js  # 指针/键盘/滚轮/拖放交互
  js/app.js           # 启动、工具栏、导入导出、离线提示
  schema.md           # 本模块写入的字段与约束
  test/run.mjs        # Playwright e2e（自带宿主）
```
