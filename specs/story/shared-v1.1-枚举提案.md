# shared v1.1 枚举提案（FL4-04）

主责：DeepSeek｜提交：Antigravity（FL4-09）｜依据：#90 拍板「连线 kind 语义与镜头/提示词六态枚举登记进后续 shared v1.1 共享枚举」
状态：已落地。Antigravity 已在 `src/shared/enums.mjs` 冻结 v1.1（#101），九组枚举与六态状态机全部采用本提案；`src/story/rules.js` 已改为引用 shared，自测里有一项逐项比对，防止再次分叉。

## 1. 建议登记的枚举

| 枚举 | 取值 | 用在哪些字段 |
|---|---|---|
| `EDGE_KINDS` | 包含、出场、使用、绑定、继承、衔接、备注 | `canvas.edges[].kind`（故事域语义，shared v1 目前只约束 id/from/to） |
| `FLOW_STATUS` | 草案、自检通过、待生成、已生成待检、技术验收、导演采用 | `story.shots[].status`、`story.prompts[].status` |
| `DOC_STATUS` | 草案、自检通过、已验收 | `story.script.status`、`story.scenes[].status` |
| `REF_USES` | 身份、材质、空间、首帧、尾帧 | `story.refs[].kind`、`story.shots[].refs[].use` |
| `REF_STATUS` | 已测试、用户确认、未试、未建立 | `story.refs[].status`、`story.shots[].refs[].status`、`story.characters[].masterRef.status` |
| `CHARACTER_STATUS` | 定版、暂定、仅参考 | `story.characters[].status` |
| `BEAT_TYPES` | 进入信息、冲突、动作、揭示、离开信息 | `story.scenes[].beats[].type` |
| `PROMPT_MODULES` | 身份、肢体、空间、自然物理、服饰、摄影、灯光、历史、群体、道具、声音 | `story.prompts[].modules[]`（每镜最多 4 个） |
| `CAMERA_MOVES` | 固定、平移、旋转、变焦、复合 | `story.shots[].camera.move` |

## 2. 状态机（建议与枚举一起登记）

`FLOW_STATUS` 的合法迁移：草案 → 自检通过 → 待生成 → 已生成待检 → 技术验收 → 导演采用；除导演采用外，任一状态可退回草案；导演采用后只能新建版本修订。

各状态的必填项由故事域校验（`src/story/rules.js` 的 `missingForStatus`），不在 shared 里重复定义，避免两套口径。

## 3. 引用方式（已执行）

`src/story/rules.js` 按名引入 shared 的枚举并转出，故事域内部沿用的别名（`REF_STATUSES`、`CHARACTER_STATUSES`、`DOC_STATUSES`、`STATUS_ORDER`、`STATUS_FLOW`）只是转发；`canTransition` 直接调用 shared 的 `canTransitionFlow`。各状态必填项（`missingForStatus`）仍留在故事域，未进 shared。

## 4. 不建议放进 shared 的

- 校验码（STR／REF／LINK／CONS／INH／NODE／STATE／CAM）是故事域内部口径。
- 剧情-镜头关联规则、提示词继承规则属于故事域业务，不进 shared。
