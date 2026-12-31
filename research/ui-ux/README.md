# FL4-05｜UI/UX 调研记录与证据（v1）

工单：FL4-05｜负责人：Doubao｜派单：#63｜验收：Antigravity
调研日期：2026-12-13｜产出规范：`specs/ui-ux/FL4-05_交互规范_v1.md`

## 0. 证据等级

- **A**：本次实际打开官方文档/手册页面，摘录与结论可当场复核。
- **B**：公开产品的通行做法/本人使用观察，未在本次打开官方文档逐条核。
- **C**：推断或设计取舍，需开发实测或用户测试验证。

## 1. A 级证据（本次实际打开）

### 1.1 Apple Human Interface Guidelines · Toolbars
URL：https://developer.apple.com/design/human-interface-guidelines/toolbars （2026-12-13 访问）

摘录要点：
- 工具栏沿视图上/下缘排列，按功能分成逻辑组；内容分「当前视图标题、导航控件、操作项」三类。
- 位置分三区：**leading**（返回、侧栏开关、标题、文档菜单如复制/重命名/移动/导出）、**center**（常用控件，窗口变窄时自动收进系统溢出菜单）、**trailing**（必须常驻的重要项、打开附近检查器的按钮、搜索、More、主操作如「完成」）。
- 「Choose items deliberately to avoid overcrowding」；组的数量「aim for a maximum of three」。
- 工具栏每一项都应在菜单栏有对应命令，因为用户可能隐藏或自定义工具栏。

用于规范：顶栏三区（2.2）、组数上限 3、所有顶栏命令进命令面板（⌘K）。

### 1.2 Apple Human Interface Guidelines · Sidebars
URL：https://developer.apple.com/design/human-interface-guidelines/sidebars （2026-12-13 访问）

摘录要点：
- 侧栏出现在视图 leading 侧，用于在应用区域或顶层集合之间导航；占用的横纵空间较大，空间紧张时应改用更紧凑的控件。
- 空间不足时可让内容延伸到侧栏下方（背景延伸效果），macOS 可用「显示/隐藏侧栏」按钮或视图菜单命令。
- 不要默认隐藏侧栏（避免不可发现）；侧栏层级「generally no more than two levels」。
- macOS：侧栏行高、文字、字形随整体尺寸（small/medium/large）变化；容器窗口缩小时可自动隐藏/显示侧栏。
- 「Avoid putting critical information or actions at the bottom of a sidebar」——窗口移动可能遮住底边。

用于规范：右属性栏可折叠但不默认隐藏（2.1）、层级 ≤2、底部不放关键动作（4.1 底部只放重置/应用）。

### 1.3 Blackmagic Design · DaVinci Resolve 20 Reference Manual（官方 PDF）
URL：https://documents.blackmagicdesign.com/UserManuals/DaVinci_Resolve_20_Reference_Manual.pdf （2026-12-13 访问，检索片段）

摘录要点：
- **Inspector**：可自定义片段合成、变换、裁切、变速与缩放参数，也编辑转场、字幕、生成器参数；通常与 Source/Timeline Viewer 并排，**在小屏幕上打开 Inspector 会切到单视图模式**（只显示正在检查的片段 + 参数）。
- **Timeline**：分为多条轨道，每条轨道左侧有一组**轨道头控件**（选择目标轨、命名、开关轨等）；时间线外观可从工具栏的 Timeline View Options 调整；一次只能打开一条时间线。
- Cut 页把时间线分为上方总览（Upper Timeline）与下方放大细节（Timeline Editor），两者配合导航与精剪。
- Edit 页：Media Pool（素材池）、Source Viewer、Timeline Viewer、Timeline Toolbar、Timeline 各有固定职责。

用于规范：小屏属性栏改浮层/单视图（2.1）、轨道头 160px 与可见/静音/锁定（5.3）、折叠时间线保留总览+进度（5.1）、时间线工具条放视图选项（5.2）。

### 1.4 项目内既有实现（作为「现状基线」，不是外部证据）
- `src/canvas/README.md`：缩放/平移、多选/框选、连线、分组、撤销 120 步、文字/图片/视频/音频节点、本地拖入、localStorage + IndexedDB 保存恢复、501 节点视口剔除约 26.8ms。
- `src/canvas/js/model.js`：节点字段 `id/type/x/y/w/h/z/text/mediaId/name/mime/size`，默认尺寸 text 240×140、image 360×260、video 400×280、audio 340×120。
- `src/shared/schema.mjs`（Frozen v1）：`canvas.viewport{x,y,zoom}`、`canvas.nodes/edges/groups`、`assets`、`story`、`tasks`、`reviews`、`timeline{collapsed,fps,tracks}`。
- `src/host/server.mjs`（#78）：`GET/PUT /api/project`、`/api/revisions`、`/api/media/import`、`/api/media/<relPath>`，监听 127.0.0.1:4173。

用于规范：快捷键沿用 F/0/空格/⌘Z/⌘G/Delete，不推翻已有实现；只补属性栏、时间线、版本对比、AI 面板与保存接线。

## 2. B 级观察（未逐页核官方文档）

| 产品 | 观察到的做法 | 对本项目的取舍 |
|---|---|---|
| Figma | 左图层/页面、右属性面板、顶部工具条；属性随选择变化；多选显示混合值；⌘Z/⌘G/Shift 多选 | 采纳「选中即上下文」与混合值；不采纳其营销式空状态与卡片 |
| Miro / tldraw | 无限画布空白拖动=框选、空格=平移、滚轮=平移、⌘+滚轮=缩放；缩放有下限防迷失 | 采纳手势分工与 10% 下限；小地图 v2 |
| DaVinci Resolve / Premiere / Final Cut | 深色界面、左右面板+中间查看器+底部时间线、时间码逐帧、J/K/L 与 I/O | 采纳深色 token、时间码与 J/K/L；不照搬多页签工作区 |
| Nuke / Houdini | 节点图 + 右侧参数面板；节点有明确输入/输出端口；连接非法时拒绝并提示 | 采纳右端口出、目标高亮、非法连接说明 |
| Notion / Linear | 命令面板（⌘K）、状态点+简短文案、克制的动效 | 采纳 ⌘K 与状态点；不做庆祝动画 |

## 3. 对比矩阵（与任务书第六节逐条对应）

| 任务书要求 | 可借鉴做法 | 规范落点 |
|---|---|---|
| 无限画布为中心 | Figma/Miro 的画布优先、面板可折叠 | 2.1、3 |
| 任意素材自由摆放 | tldraw 的拖入即节点、真实预览 | 3.6、5.5 |
| 节点真实数据关联 | Nuke 端口语义、Raccord 的版本/回滚 | 3.4、6.4 |
| 双击进专业模式 | Resolve 双击片段进 Inspector/页面切换 | 3.6 |
| 右侧属性栏动态变化 | Figma 右栏、Resolve Inspector | 4 |
| 底部时间线可折叠 | Resolve Cut 页总览+细节、轨道头 | 5 |
| 多版本并排比较 | Resolve 版本/画廊式并排（观察） | 6 |
| AI 员工状态 | Linear 状态点、任务卡（观察） | 7 |
| 可撤销可恢复可追溯 | HIG 的撤销预期 + 项目 revisions | 3.8、4.5、6.4 |
| 中文优先、专业术语 | 术语表统一 | 9 |
| 参考 Apple/Google/Figma | HIG Toolbars/Sidebars（A 级） | 2.2、4.1 |
| 少按钮少装饰高密度 | HIG「避免拥挤」、Linear 克制 | 1、8.5 |
| MacBook Air 低资源 | 视口剔除、lazy 缩略图、播放上限 | 3.9、5.5 |
| 不依赖付费 API | 纯本地 host + 本地素材 | 10 验收 20 |

## 4. 八条可执行结论

1. 顶栏只做三组（左项目/中模式/右动作），组内按钮 28px，超宽收进「更多」；所有命令在 ⌘K 可搜（A）。
2. 右侧属性栏默认常显、可折叠到 0，宽度 280–420 记忆；小屏改浮层，绝不挤压画布到 640px 以下（A/B）。
3. 面板底部不放关键动作；关键动作在栏头与顶栏（A）。
4. 画布手势分工固定：滚轮平移、⌘+滚轮缩放、空格拖拽平移、空白拖拽框选；缩放 10%–800%（B，且与现有实现一致）。
5. 属性栏三态（0 选/单选/多选）必须都有内容；多选显示混合值，只改共有字段（B）。
6. 时间线折叠 32px 仍要能看进度、拖播放头；展开后轨道头固定 160px，时间码 HH:MM:SS:FF（A/B）。
7. 版本对比 2–4 列等分、同步缩放与播放；回滚必须二次确认且旧版保留（B/C）。
8. AI 员工只做只读状态展示，不弹 toast 打断；blocked/failed 才提示；派单仍走 Pachat（C，产品取舍）。

## 5. 未能核实/待验

- Figma 官方帮助页（Zoom and pan）本次访问返回不可用，Figma 相关条目按 B 级记。
- Resolve 只读官方手册片段，未在本机安装实测交互；引用的是手册描述，不是截图实测。
- M3 navigation rail 规格页为脚本渲染，未取到可引用正文，故未采用其 80dp 数值。
- 颜色对比度、性能预算需 FL4-02/FL4-08 用工具与实机复测。
- 未做用户测试，密度与字号偏好需老板试用后校准。
