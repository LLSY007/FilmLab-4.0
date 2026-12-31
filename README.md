# FilmLab 4.0 · AI 电影制作工作台

使用无限画布组织素材、故事和分镜，借助本地宿主保存项目、运行预演与导出。

[安装与使用](docs/INSTALL_AND_USAGE.md) · [MCP 配置](docs/MCP_SETUP.md) · [测试素材](assets/INDEX.md)

公开版保留源代码、测试和技术文档。内部任务书、沟通台账、研究截图及原始日志未收录。文档里的本地路径以仓库根目录为起点，接入外部客户端时请换为本机绝对路径。

## 项目目录

- `docs/` — 安装、接口、性能与资产规范
- `research/` — 开源项目源码审查与交互调研（按项目/工单建子目录，每项附许可证原文链接、提交哈希、代码路径、依赖、维护证据、Mac 可运行证据）
  - `research/raccord-videocanvas/` — `Codex` (FL4-01)
  - `research/infinite-canvas-tapnow/` — `OpenCode` (FL4-02)
  - `research/ui-ux/` — `Doubao` (FL4-05)
  - `research/open-storyboard-canvas/` — `千问Go!` (FL4-06)
  - `research/license-audit/` — `Copilot` (FL4-08)
- `specs/` — 领域数据结构、工作流协议、交互规范（`Muse` FL4-03 / `DeepSeek` FL4-04 / `Doubao` FL4-05）
- `src/shared/` — 统一项目数据 Schema 与模块接口（`Antigravity` FL4-09 冻结后各模块只读引用，变更先走评审）
- `src/core/` — 项目数据管理、保存/恢复、版本、MCP、Blender/FFmpeg 适配（`Codex` FL4-01）
- `src/canvas/` — 无限画布、节点、连线、分组、本地媒体预览（`OpenCode` FL4-02）
- `src/workflow/` — 生成任务、首尾帧/参考图交接、Blender 预演素材接口（`Muse` FL4-03）
- `src/story/` — 剧本/场次/角色/分镜/提示词继承逻辑与示例项目（`DeepSeek` FL4-04）
- `src/director3d/` — 三维导演台与相机参数交换模块（`千问Go!` FL4-06，视实测开发能力推进）
- `tests/` — 独立测试、许可证核查、异常与性能测试（`Copilot` FL4-08）
- `assets/` — 经授权的免费/测试素材（严禁放入私人素材或未授权文件）

