# src/workflow — FL4-03 影视工作流与任务交接 v1

零依赖 Node 18+。规范见 `specs/workflow/FL4-03_影视工作流与任务交接规范_v1.md`。

- `workflow.mjs`：交接包校验（参考绑定五角色/提示词主干哈希锁定/首尾帧继承）、任务状态机、额度闸门（mock 默认零额度，real 需 approvedBy+budgetSegments+正式执行标记）、幂等提交、mock 执行器（进度事件→L1–L4 结果包→QC 通过/拒绝回修订）、Blender 预演包校验（osc-blender-bridge/v1、cam_ 前缀）。
- `verify-workflow.mjs`：模拟验收 16 项，`node src/workflow/verify-workflow.mjs`（2026-12-13 实测 16/16 PASS，零生成额度）。

未集成：画布 UI、host /api/tasks 落盘、真实厂商适配器（需授权）。
