# FL4-01 源码审查 · 2026-12-13
以 mac.txt 中浅克隆 HEAD、提交日期、主题和 LICENSE 的 SHA256 为准。两仓均为 MIT，若复制须保留版权与许可声明。未全面清查传递依赖、模型、媒体或服务条款。本次均选独立实现，未合并上游代码。单次提交仅说明观察到的维护活动。

## Raccord
[MIT 原文](https://github.com/raccordai/raccordai/blob/bafae77849edd0d0b9b19fc092a34baaf589030b/LICENSE) · [源码](https://github.com/raccordai/raccordai/tree/bafae77849edd0d0b9b19fc092a34baaf589030b) · 9 月 3 日调整额度展示。package.json 与 pnpm-lock.yaml 涉及 Electron、React、MCP SDK、Drizzle、better-sqlite3、ffmpeg-static，完整启动还涉及原生依赖。
- src/main/mcp/server.ts 每请求创建无状态 Streamable HTTP 传输，registry/{casting,timeline,generation}.ts 分工具。FilmLab 仅走本机 stdio，避免开放端口。
- src/shared/timeline.ts 处理排序和片段裁切，src/main/services/timelineInfo.ts 结合探测和选中输出。src/shared/casting.ts 区分角色身份与参考图。generationLifecycle.ts（src/main/services）处理失败和取消。
- 同目录 graphHistory.ts 用图前后差异撤销，栈驻内存，删除的媒体不能随图还原。采用持久快照，媒体独立保留。

## 连镜
[MIT 原文](https://github.com/zaylora/video-canvas/blob/de46d2c90d7bd60c6b54fa93d1d9ade1a31b6c16/LICENSE) · [源码](https://github.com/zaylora/video-canvas/tree/de46d2c90d7bd60c6b54fa93d1d9ade1a31b6c16) · 12 月 12 日合并脚本导入截断修复 #209。backend/go.mod 指定 Go 1.27，涉及 Gin、GORM，web/package.json 含 React、XYFlow、Mediabunny。未确认独立 MCP 服务。
- backend/internal/drama/timeline_validate.go 检查轨道、归属、重叠；web/src/components/timeline-editor/model.ts 用毫秒纯函数。backend/internal/canvasdoc/characters.go 按主图、补图收集去重 ID。
- backend/internal/model/generation_task.go 区分排队、执行及终态。backend/internal/repository/canvas_collaboration_undo.go 通过操作 ID、代次及字段版本约束撤销。单机先用项目修订号拒绝过期写入，不引入协作服务。

## Mac 验证范围
两个仓库分别检出 mac.txt 对应提交，运行 node smoke.mjs Raccord目录 连镜目录。仅测试上游角色语句和时间线长度函数，未启动整套 Electron、Web 或后端，本机 PATH 未找到 Go。不能据此认定两套应用可打包运行。
