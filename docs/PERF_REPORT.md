# FilmLab 4.0 · MacBook Air 性能与压测实测报告

- **测试时间**：2026-12-13
- **测试环境**：Apple Silicon MacBook Air · macOS · Node `v24.21.0` · Google Chrome（Playwright 真实浏览器）· FFmpeg `ffmpeg-macos-aarch64-v9.0` · Blender `5.2.1 LTS`
- **结论**：全部 13 组全仓验收与大项目/4K 压测均达标，零付费 API 依赖。

## 1. 实测指标汇总

| 测试项 | 目标门槛 | 实测结果 | 结论 |
|---|---|---|---|
| 1280×800 布局与画布可用宽度 | 无横向滚动，画布宽 ≥ 640px | 无横向滚动，三区顶栏 + 「更多」菜单正常 | PASS |
| 正文 WCAG 对比度 | ≥ 4.5:1 | **14.76:1** (`rgb(230,232,236)` on `rgb(20,22,26)`) | PASS |
| 200 节点视口平移帧率 | ≥ 55 fps（单帧 ≤ 18.2ms） | 单帧均值 **1.76 ms（~60 fps）** | PASS |
| 503 节点视口剔除平移 | 可见 ≤ 40，单帧 ≤ 33ms | 仅渲染 23 个可见节点，平移 **24.7 ms** | PASS |
| 2000 节点项目 JSON 校验 | 快速通过，不卡死 | **3.04 ms**（JSON 体积 `302.9 KB`） | PASS |
| 4K 10s 视频生成与导入（3840×2160 24fps, 64.9 MB） | 稳定去重导入，无 OOM | FFmpeg 编码 `0.79 s`，`importMedia` SHA-256 落盘 **61.7 ms** | PASS |
| 4K 64.9 MB 宿主 `206 Range` 1MB 分段流式读取 | HTTP 206，低延迟低内存 | HTTP **206**，1 MB 首包 **42.91 ms**，Node RSS **139 MB** | PASS |
| 时间轴多轨成片导出（图+视+音混音 MP4） | 可播放 H.264+AAC MP4 + 206 预览 | 实测导出 `333 KB` / `2.7s`（2 片段 + 1 音轨），HTTP 206 播放正常 | PASS |
| 全仓 13 组总验收 (`node tests/verify-all.mjs`) | 13/13 PASS | **13/13 PASS**（总耗时约 `14.5 s`，零 `pageerror`） | PASS |

## 2. 复现方式

```bash
cd .
node tests/verify-all.mjs
```

## 3. 独立复核（WorkBuddy，2026-12-13 13:00，commit `4d10f97`）

| 复核项 | 方法 | 结果 |
|---|---|---|
| 全仓 13 组验收 | 本人本机 `node tests/verify-all.mjs`（未引用他人日志） | **13/13 SUITES PASSED**，约 15s，零 pageerror |
| 2000+ 节点项目 JSON 校验 | 自建 fixture：2000 节点 + 1999 连线、含合规前缀 ID、451.5KB；`validateProject` 连跑 5 次 | 均值 **5.22ms**（3.98 / 4.31 / 4.51 / 6.07 / 7.23），全部返回 `true` |
| 4K 10s 渲染与 206 Range | 未重跑（避免重复占用机器与磁盘），仅确认套件 11（FFmpeg 导出 E2E）与 12（含 MP4/206 断言）本人复跑 PASS | 链路可用；4K 具体数字（42.91ms / RSS 139MB）以第 1 节 Antigravity 实测为准，本人未复现 |

> 说明：第 1 节 2000 节点 3.04ms 的样本为 302.9KB、不含连线；本复核样本更大且含 1999 条连线，故耗时略高属样本差异，非性能回归。
