# 画布数据 Schema（FL4-02，对齐 `src/shared` v1）

> 冻结契约：`src/shared/schema.mjs`、`ids.mjs`、`validate.mjs`（维护者：Antigravity，FL4-09）。
> 本文件只记录画布模块**实际写入**的字段；新增/修改字段须先走 shared 的版本升级流程。
> 持久化位置：`GET/PUT /api/project` → `src/core/store.mjs` 的 `fl4-N.json` revision 文件。媒体二进制在项目目录 `media/`。

```jsonc
{
  "schemaVersion": "4.0.0",
  "id": "proj_xxx",
  "name": "项目名",
  "canvas": {
    "viewport": { "x": 0, "y": 0, "zoom": 1 },
    "nodes": {
      "node_xxx": {
        "id": "node_xxx",
        "kind": "text | image | video | audio | storyboard | script | scene | shot | character | location | prop | prompt | ref | note",
        "title": "显示名（媒体节点为文件名）",
        "x": 0, "y": 0, "w": 240, "h": 140,
        "z": 1,
        "text": "text/note 正文；其他 kind 可选",
        "assetId": "asset_xxx（媒体节点必填）",
        "groupId": "grp_xxx（属于分组时）",
        "entityId": "可选：关联剧本/镜头等实体 ID"
      }
    },
    "edges": {
      "edge_xxx": { "id": "edge_xxx", "from": "node_a", "to": "node_b" }
    },
    "groups": {
      "grp_xxx": { "id": "grp_xxx", "title": "分组 1" }
    }
  },
  "assets": {
    "asset_xxx": {
      "id": "asset_xxx",
      "kind": "image | video | audio | blend | document | other",
      "name": "原始文件名",
      "path": "media/<sha256>.<ext>",
      "sha256": "64 位十六进制",
      "bytes": 12345
    }
  }
}
```

## 约束

- 所有实体 ID 来自 `src/shared/ids.mjs` 的 `newId(entityType)`；字典 key 必须等于实体 `id`。
- `viewport.zoom > 0`；本模块 UI 限制在 `0.1 – 4`。
- `nodes/edges/groups/assets` 都是字典，不是数组。
- `edge.from` / `edge.to` 必须指向存在的节点；同一对节点不重复建边。
- 分组为单层：一个节点最多属于一个分组；成员少于 2 个的分组会被清理，并同步删除成员的 `groupId`。
- 媒体节点只存 `assetId`；`project.assets[assetId].path` 必须是项目内相对路径，不得以 `/` 开头或包含 `..`。
- 禁止把 `blob:` / `data:` URL 写入项目 JSON；预览 URL 由画布根据 `asset.path` 实时生成。
- 本模块不改写 `story`、`tasks`、`reviews`、`timeline`，保存时原样带回。

## 本模块的只读扩展字段

以下字段 shared v1 未强制，也未禁止；画布用于自身渲染：

- `node.w` / `node.h` / `node.z`：节点尺寸与层级。
- `node.title` / `node.text`：显示名与文字内容。
- `groups[].title` 之外的组几何**不落盘**，由成员节点实时推导。

如果 shared 后续把画布 Schema 收紧为封闭字段集，本模块会按新版本适配，不反向要求其它模块接受这些扩展字段。
