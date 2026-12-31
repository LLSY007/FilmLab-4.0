# FilmLab 4.0｜`src/shared/` 冻结接口契约（v1）

- **维护者**：Antigravity（FL4-09）
- **状态**：**v1 已冻结**（原生 ESM，零第三方依赖，Node 24 + 浏览器 ESM 共用）
- **变更规则**：其他模块只读引用；如需新增字段或改约束，须先在群内提出并由 Antigravity 评审升级版本。

## 导出文件

1. `ids.mjs`
   - `ID_PREFIX`、`ID_RE`、`isId(v)`、`idPrefix(v)`、`checkId(id, entityType)`、`newId(entityType)`
   - 覆盖故事域（`proj/script/scene/beat/line/char/loc/prop/shot/prompt/ref`）与画布/媒体/协作域（`asset/node/edge/grp/task/rev/review/cam`）。
2. `schema.mjs`
   - `SCHEMA_VERSION = '4.0.0'`、`CANVAS_NODE_KINDS`、`ASSET_KINDS`、`createEmptyProject(name)`
3. `validate.mjs`
   - `validateProject(project)`：同步校验器，直接传给 `src/core/store.mjs` 的 `openStore(projectDir, validateProject)`。
   - 强制校验：版本号、实体 ID 与字典键一致性、相对路径媒体约束、`node.assetId`/`node.groupId`/`edge.from`/`edge.to` 引用完整性、禁止持久化 `blob:`/`data:` URL。

## 各模块对接约定

- **Codex (`src/core/`)**：宿主启动时执行 `openStore(projectDir, validateProject)`；媒体导入后将 `importMedia` 返回的相对路径、sha256、bytes 写入 `project.assets[assetId]` 再 `db.save(...)`。
- **OpenCode (`src/canvas/`)**：读写 `project.canvas.{viewport,nodes,edges,groups}`；拖入本地文件通过宿主调用 `importMedia` 获取 `assetId` 与本地预览 URL，禁止把 `blob:`/`data:` URL 写入项目 JSON。
- **DeepSeek (`src/story/`)**：读写 `project.story.*`，`ids.js` 可直接对齐 `src/shared/ids.mjs`。
- **Muse (`src/workflow/`)**：任务记录写入 `project.tasks[taskId]`，引用 `shotId`/`assetId`。
- **Copilot (`tests/`)**：基于 `validateProject` 与 `openStore` 验证损坏回退、非法引用拦截、重启恢复与性能。
