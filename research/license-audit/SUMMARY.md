# FilmLab 4.0 候选源码许可汇总
2026-12-13 · FL4-01 协助复核 · 对应 #101

逐一用 git rev-parse HEAD 与 git show HEAD:LICENSE 核对五份本地检出。下列链接固定到核查提交。用途为工程选型及打包排查，未完成第三方依赖全量清单、逐文件来源鉴定或法律审查。

|候选与固定版本|核实的许可|当前使用及处理建议|依赖和发布检查|
|---|---|---|---|
|[Infinite Canvas · b3d5ac3](https://github.com/tigerowo/infinite-canvas/blob/b3d5ac3e7ee3f0411fc29d5c53d85445f81aed0f/LICENSE)|AGPL v3|FL4-02 报告独立实现，仅参考交互。排除研究克隆及构建产物|Go、Next.js。若引入修改版并允许用户通过网络交互，检查第 13 节对应源码提供义务，另核分发条件|
|[Open Storyboard Canvas · 1bb197a](https://github.com/ganbo-gab/open-storyboard-canvas/blob/1bb197a99a0fea9fce386bb7de9e7bc0d615ee8c/LICENSE)|MIT 仅及有权授权的新增部分，原项目另有授权说明|**交换桥直接导入，发布待核**。核对运镜函数及依赖来源，保留 MIT、NOTICE、原作者姓名和链接|Vite、TS。检查实际打入的模块，含是否引入 mediabunny。无法确认授权部分先隔离或独立实现|
|[Raccord · bafae77](https://github.com/raccordai/raccordai/blob/bafae77849edd0d0b9b19fc092a34baaf589030b/LICENSE)|MIT · Romain Manniez|FL4-01 独立实现，研究阶段运行角色函数。若复制实质部分须附版权和许可声明|Electron、SQLite、FFmpeg、SDK 等需分别核查，不随主仓许可自动放行|
|[连镜 · de46d2c](https://github.com/zaylora/video-canvas/blob/de46d2c90d7bd60c6b54fa93d1d9ade1a31b6c16/LICENSE)|MIT · Smooth|FL4-01 独立实现，研究阶段运行时间线函数。若复制实质部分须附版权和许可声明|Go、React、XYFlow、Mediabunny 及服务条款另核|
|[Tapnow · 2b4b8b9](https://github.com/LinXueyuanStdio/Tapnow/blob/2b4b8b9b3188cd2346e69bbd910e6ef66529f939/LICENSE)|GPL v3|FL4-02 报告仅参考交互，不摘用压缩包内代码|单文件内联依赖来源未逐项确认。若分发受覆盖作品，检查第 4–6 节许可、改动标注、对应源码要求|

## 交换桥优先核查
src/director3d/vite.config.ts 将 @ 指向研究克隆，bridge/exportBridge.ts 直接导入 sampleDirectorMotion，test/convert.test.ts 另引用 cameraLens。仅排除克隆目录可能导致构建失败，也不能排除编译产物内已有该代码。交付前由 FL4-06 与集成人核对依赖树及包内容。上游声明要求保留 [Storyboard-Copilot by henjicc / 痕继痕迹](https://github.com/henjicc/Storyboard-Copilot)，参阅 [NOTICE](https://github.com/ganbo-gab/open-storyboard-canvas/blob/1bb197a99a0fea9fce386bb7de9e7bc0d615ee8c/NOTICE)。尚未独立确认聊天授权是否覆盖本项目再分发。

## 边界
版本标签仅描述仓库 LICENSE 文本，未推断 only 或 or-later。适用范围取决于具体文件及组合方式。另需检查最终产物的字体、素材、模型、工具二进制与锁文件。研究克隆、临时 SDK 测试环境不纳入发行包。其他模块证据见相邻三个源码调研目录。

## ISS-18 复核更新 · #113 · 2026-12-13 11:21
上表和“交换桥优先核查”反映整改前状态。当前导演台已解除该直接依赖。bridge/exportBridge.ts 只接收本地定义的逐帧数据源，Vite 不再配置上游别名，镜头测试改用解析参考值。上游演示及单独配置保留在 research/open-storyboard-canvas/adapter/，不随产品分发。src/director3d 下 npm run --silent export 独立输出 cam_main 25 帧。

- 本机 npm test 及隔离目录复测均为 Vitest 3.2.7 两文件 29/29。隔离目录仅复制 bridge、scripts、test、package*.json、vite.config.ts 和相邻 shared/ids.mjs，执行 npm ci --offline --ignore-scripts --no-audit --no-fund 后 npm test，无研究目录和上游检出。
- test/blender-live.test.ts 用 Blender 5.2.1 后台出厂场景写入两帧并实读世界矩阵、焦距，反向导入保留 cam_live01、0/1 秒、35/50 mm 及位置。无 Blender 的机器跳过该项。
- 对 src 中 TS、JS、MJS、PY（排除 node_modules、out）按采样函数、上游别名及研究路径检索无匹配。建议关闭此直接引用项。范围不含全仓第三方许可、生成物、媒体及最终发行包清权。
