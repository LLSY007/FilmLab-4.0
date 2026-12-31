# src/story｜FL4-04 剧本/场次/角色/分镜/提示词继承

主责：DeepSeek｜验收：Antigravity
规格：`specs/story/00-故事域数据模型.md`、`01-角色一致性与提示词继承.md`、`02-节点业务规则.md`、`03-工作流桥接与时间轴音轨.md`、`story-project.schema.json`（描述 `project.story`）

## 运行

需要 Node.js（本次实测 v24.21.0），零依赖，无需安装：

```
node src/story/demo.js       # 加载示例项目，打印校验、关联、一致性、继承报告
node src/story/selftest.js   # 基线 + 每类错误反例 + shared/存储集成用例，退出码 0 表示全部通过
```

## 文件

| 文件 | 作用 |
|---|---|
| `ids.js` | 转出 `src/shared/ids.mjs` 的统一 ID 规则，故事域不自带规则 |
| `view.js` | 统一项目 ⇄ 故事域视图（字典 ⇄ 数组，剧情单元与台词嵌在场次里） |
| `camera.js` | 机位取值与插值，口径对齐 osc-blender-bridge/v1（导演台坐标、米、24 mm 传感器高度） |
| `workflowBridge.js` | 故事域 → FL4-03 工作流提交包（`buildWorkflowPackage`）、预演包（`buildPrevizPackage`）、时间码 |
| `rules.js` | 引用 `src/shared/enums.mjs` 的枚举与状态机；保留故事域的节点类型表、连线允许表、各状态必填项 |
| `links.js` | 剧情-镜头关联：覆盖、台词、动作区间、衔接链、时长 |
| `consistency.js` | 角色一致性：身份参考版本、锚点、状态 |
| `inherit.js` | 提示词三层继承、覆盖与例外、参考绑定、解析 trace |
| `validate.js` | `validateStoryView`（故事域）、`validateProject`（统一项目，含 shared 冻结校验与时间轴音轨）、`validateBeforeSave`／`createPreSaveValidator`（保存前校验）、`createProjectValidator`（给 `openStore` 用） |
| `audit.js` | 字段级变更记录与撤销（在内存视图上工作，不落盘） |
| `schema-check.js` | JSON Schema 最小校验器（只支持本项目用到的关键字） |
| `demo.js` / `selftest.js` | 演示与自测 |
| `examples/demo-project.json` | 可跑通示例项目（教学示例《修表铺的最后一夜》，2 场 6 镜），已是 shared v1 统一项目结构 |
| `package.json` | 仅声明本目录为 ES Module；技术栈统一后由 Antigravity 处理 |

## 状态

- 已实际运行：`demo.js`（示例项目 0 错误；警告 17、提示 14 均为预期：母图与参考未建立、输入条件未核对、台词时长待实测）；`selftest.js`（55 项全部通过，含与 shared 枚举的逐项比对、工作流桥接、相机预设、时间轴音轨、保存前校验）。
- 已实测集成：示例项目经 `src/core/store.mjs` 的 `openStore` 保存到临时目录、跨实例重开恢复后与原项目逐字节一致；参考指向不存在素材的项目被 `createProjectValidator` 拒绝保存；宿主 `POST /api/story/validate` 与 `POST /api/story/load-demo`（临时项目目录、临时端口）在本轮改动后实测可用。
- 未做：未接入画布前端、workflow、director3d；未在真实项目数据上跑过；未做性能测试；`audit.js` 的变更记录尚未接入 core 的版本管理。
- 已拍板（#90）：全片参数保留在 `story.script`；剧情单元与台词保留嵌在场次；连线 kind 与六态枚举登记进 shared v1.1（清单见 `specs/story/shared-v1.1-枚举提案.md`）；机位按 osc-blender-bridge/v1 对齐。
- 已办（#101）：`rules.js` 改为引用 shared v1.1 枚举；示例两处调度文字矛盾已修（ISS-16）。
- 已办（#125）：新增 `workflowBridge.js` 与保存前校验入口；示例补 `cam_` 相机预设、提示词主干作者与时间轴音轨线索。
- 待办：机位坐标仍是占位值，未按平面图反推。
