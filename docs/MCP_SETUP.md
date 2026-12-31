# FilmLab 4.0 · MCP 接入与安全配置指南

FilmLab 4.0 内置符合 **MCP `2025-06-18`** 协议的本地 `stdio` 服务端（`src/core/mcp.mjs`），可由 Antigravity、Claude Desktop、Cursor、Codex 等外部智能体直接调用，无需任何云端中转或付费 API。

## 1. 安全边界（默认只读）

- **单项目目录隔离**：启动时必须显式传入一个本地项目目录路径，服务端仅读写该目录内的原子快照（`fl4-N.json`）。
- **默认只读**：不带额外参数启动时，仅暴露只读工具；任何修改必须显式添加 `--write-enabled`；版本回滚必须显式添加 `--restore-enabled`。
- **乐观锁防覆盖**：所有写入工具必须传入当前 `head` 修订号，遇到并发修改直接拒绝（409 / stale head），不静默覆盖。
- **数据合约拦截**：写入前强制经过 `src/shared/validate.mjs`，拒绝 `blob:` / `data:` URL、悬空引用及非法字段。

## 2. 工具清单

| 工具名 | 启用条件 | 说明 |
|---|---|---|
| `project_info` | 默认启用（只读） | 查看当前 `head`、所有修订号与跳过损坏记录 |
| `project_summary` | 默认启用（只读） | 查看当前项目名称及节点/连线/分组/素材计数摘要 |
| `project_read` | 默认启用（只读） | 读取指定修订号的完整项目快照 |
| `node_read` | 默认启用（只读） | 读取指定修订号下的单个节点详情 |
| `project_rename` | `--write-enabled` | 另存新修订并修改项目名称 |
| `node_create_text` | `--write-enabled` | 在指定坐标新增文本节点 |
| `node_set_text` | `--write-enabled` | 更新指定文本节点正文 |
| `node_move` | `--write-enabled` | 移动现有节点坐标 |
| `edge_create` | `--write-enabled` | 连接两个现有节点并创建连线 |
| `node_delete` | `--write-enabled` | 删除指定节点及其关联连线 |
| `project_restore` | `--restore-enabled` | 将指定历史修订另存为最新修订（保留历史） |

## 3. 客户端配置示例（Antigravity / Claude Desktop / Cursor）

### 3.1 只读模式（推荐日常审阅）

```json
{
  "mcpServers": {
    "filmlab-local": {
      "command": "node",
      "args": [
        "./src/core/mcp.mjs",
        "./assets/demo-project"
      ]
    }
  }
}
```

### 3.2 允许自然语言编辑画布（显式开启写入）

```json
{
  "mcpServers": {
    "filmlab-local-rw": {
      "command": "node",
      "args": [
        "./src/core/mcp.mjs",
        "./assets/demo-project",
        "--write-enabled",
        "--restore-enabled"
      ]
    }
  }
}
```

## 4. 自检命令

```bash
cd .
node src/core/verify-sdk.mjs research/open-storyboard-canvas/upstream
```
