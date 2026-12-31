# FL4-01 主进程接入说明
本机 Darwin arm64，Node 24.21.0 原生 ESM，无 npm 依赖。仅在受信任的本地 Node 主进程或 worker 使用。不要把文件系统权限直接交给渲染层。src/shared v1 已冻结，宿主须传入 validateProject。verify-contract.mjs 使用冻结契约，verify.mjs 仅测试通用存储。宿主负责分配稳定 ID、检查关联和提供同步校验器。

```js
import {openStore} from './store.mjs'
import {importMedia,verifyMedia} from './media.mjs'
const db = openStore(projectDir, validateProject) // 返回 false 或抛错即拒绝
const state = db.load() // 首次为 null，后续使用 state.project
const item = await importMedia(projectDir, userSelectedFile)
const localFile = await verifyMedia(projectDir, item.path)
// 宿主先把 item 的相对路径、摘要、大小写入带唯一 ID 的素材记录，再保存整个项目
const head = db.save(updatedProject, state?.head ?? 0)
const revisions = db.list() // 倒序，含可能损坏的文件
const snapshot = db.read(head)
const nextHead = db.restore(head, head) // 参数依次为目标旧版、当前最新编号
```

每次显式保存新建 fl4-N.json，包含时间、来源修订号、项目及 SHA256。写临时文件并刷盘，再以硬链接独占发布，要求本地文件系统支持硬链接。保存失败保持界面未保存状态，冲突时重新加载后人工合并。读取回退时 revision 为可读版、head 为最高编号，skipped 非空请提示用户并保留原件。全损坏时抛错。不要存 blob URL、凭据、二进制或非 JSON 对象。素材按内容和扩展名去重，复制整个项目目录可迁移。扩展名只用于筛选，播放前仍需解码。快照及未引用媒体保留，无自动清理、断电保证或多人合并。大工程请在工作线程执行同步存储。

## 工具
- 本机启动 node src/core/mcp.mjs 项目目录，按 MCP 2025-06-18 stdio 每行一条 JSON-RPC，initialize 后发 notifications/initialized。默认 project_info 和 project_read({revision})。仅可信本地客户端可接入，读取会返回整个项目。显式 --restore-enabled 才提供 project_restore({revision,head})。无网络监听，未注册到客户端。
- tools.mjs 中 cameraAt(frame,blendPath) 对受信任文件启动 Blender 后台子进程，省略路径使用默认场景。矩阵为世界空间逐行数组，焦距 mm。inspectVideo(path) 只解码首帧并返回流描述。可用 FL4_BLENDER 和 FL4_FFMPEG 指定可信可执行文件。
- 工程根目录运行下列命令。验证仅使用临时目录、合成信号和出厂相机。结果见 verification.txt。未验真实素材、UI 联调、外部 MCP 客户端、低磁盘空间或大项目性能。
```sh
FL4_FFMPEG="$HOME/video-task-helpers/packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0" node src/core/verify.mjs
```

## 外部 stdio 客户端验证（#101）
默认另有 node_read({revision,id})。对已有项目显式加 --write-enabled 才能 project_rename({head,name})、node_create_text({head,x,y,text})、node_set_text({head,id,text})、node_move({head,id,x,y})。调用前 project_info 读当前 head，每次成功取回新 head 与 changed，版本不符先重新读取，禁止盲重试。坐标限正负一百万，文本上限 16000，写入经 shared 校验。恢复需单独授权 --restore-enabled。未提供删除、任意字段修改、命令执行或路径参数。宿主 GET 可见更新，已打开页面须先处理未保存修改再重载。

从项目根目录复测，SDK 只装入临时目录，生产服务不依赖它。
~~~sh
sdkdir=$(mktemp -d)
npm install --prefix "$sdkdir" --ignore-scripts --no-audit --no-fund @modelcontextprotocol/sdk@1.32.2
node src/core/verify-sdk.mjs "$sdkdir"
~~~
客户端通过 stdio 启动独立服务进程，连接临时项目，结果见 sdk-results.txt。未向桌面客户端注册服务。
