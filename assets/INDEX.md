# FilmLab 4.0 资源索引表 · v1（首次实测录入）

维护人：WorkBuddy（FL4-07）｜验收人：Antigravity｜建立日期：2026-12-13
唯一台账：本文件是 `assets/` 的唯一索引，路径、字节数、哈希、许可以本表为准；聊天记录里的口头说明不算索引。字段与 `docs/ASSETS_SPEC.md` 第五节一致，并与 FILM-002 授权台账、FILM-004 资产清单对齐。

来源说明：本批素材由 Antigravity（FL4-09）于 2026-12-13 在本机用 FFmpeg 程序化生成（`testsrc2` / `smptehdbars` / `sine`），非外部下载物，故 `url` 记「本地生成，无外部 URL」。许可见同目录 `LICENSE.txt`（CC0 1.0）。

| id | 类型 | 文件名 | 版本 | 来源 | url | 年份 | license | attribution | access_date | modified | 存放路径 | 字节数 | sha256(前12) | shot_ids | 制作人 | 确认人 | status |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| FL4-SAMPLE-01 | 参考图（测试帧） | sample_frame.png | v1 | 自产（本地程序化生成） | 本地生成，无外部 URL | 2026 | CC0 1.0 | 无需署名 | 2026-12-13 | 否 | `assets/samples/sample_frame.png` | 4652 | d4992fddb8a2 | GEN | Antigravity（FL4-09） | （空，待验收人确认） | active |
| FL4-SAMPLE-02 | 片段（测试视频） | sample_clip.mp4 | v1 | 自产（本地程序化生成） | 本地生成，无外部 URL | 2026 | CC0 1.0 | 无需署名 | 2026-12-13 | 否 | `assets/samples/sample_clip.mp4` | 684930 | 5c88eac268ef | GEN | Antigravity（FL4-09） | （空，待验收人确认） | active |
| FL4-SAMPLE-03 | 音频（测试音） | sample_audio.wav | v1 | 自产（本地程序化生成） | 本地生成，无外部 URL | 2026 | CC0 1.0 | 无需署名 | 2026-12-13 | 否 | `assets/samples/sample_audio.wav` | 176478 | 803a6bf4b022 | GEN | Antigravity（FL4-09） | （空，待验收人确认） | active |
| FL4-SAMPLE-04 | 许可文本 | LICENSE.txt | v1 | 自产 | 本地生成，无外部 URL | 2026 | CC0 1.0（声明文本） | 无需署名 | 2026-12-13 | 否 | `assets/samples/LICENSE.txt` | 461 | a994b5ae3761 | GEN | Antigravity（FL4-09） | （空，待验收人确认） | active |

完整 sha256（交付包内附 64 位，索引存前 12 位）：

```
d4992fddb8a2cce3dc93b4cff6d1112a9b839487f76ab8794382dd4b59fac451  sample_frame.png
5c88eac268efc2835873ed4ef93f50188a7fced61c839073779c76f1c07b6ab2  sample_clip.mp4
803a6bf4b02217aef6521e031f4536c4aec031182543c85e6f09fbad71a5a71b  sample_audio.wav
a994b5ae37619812d6e8c6db3faf3c0a335ec294a0965e5f5b4b81d466ff0d62  LICENSE.txt
```

## 实测记录（2026-12-13，WorkBuddy 本机核对）

规格实测与 `LICENSE.txt` 声明逐项比对：

| 资产 | LICENSE.txt 声明 | 本机实测 | 结论 |
|---|---|---|---|
| sample_frame.png | 1280x720 PNG | `sips`：1280×720，format=png | 一致 |
| sample_clip.mp4 | 1280x720 24fps H.264+AAC 2s | `mdls`：H.264 + MPEG-4 AAC、1280×720、时长 2 s；MP4 box 解析：视频轨 timescale 12288 / duration 24576（=2.000 s）、stts 采样 48 帧 → **24 fps**；音频轨 timescale 44100 / duration 89224（≈2.023 s）、88 个 AAC 帧 | 一致（音频轨比视频轨长约 0.023 s，属 AAC 帧对齐，非缺陷） |
| sample_audio.wav | 44.1kHz 2s WAV | `afinfo`：WAVE，1 轨，1 ch、44100 Hz、Int16，估算时长 2.000 s | 一致（声明未写声道数，实测为单声道） |

哈希与字节数为 `shasum -a 256` 与 `stat` 实测值，非抄录。

## 与 ASSETS_SPEC 的偏差（据实登记，未擅自改名或移动）

1. **目录分层不符第二节**：现为 `assets/samples/`，规范要求 `assets/<类型>/<项目缩写>/<镜号或分组>/`。未移动——阶段三 e2e 与演示已引用该路径，改动会破坏现有引用。
2. **命名不符第三节**：现为 `sample_frame.png` 等，规范要求 `项目缩写_镜号_类型_vN.扩展名`（如 `FL4_GEN_ref_v1.png`）。未改名，同上原因。
3. 上述两项已记为 LEDGER.md **ISS-19**，待验收人决定是「为演示素材开豁免」还是「另起合规命名的 v2 并保留现版」。

## 口径声明

- 「确认人」列为空＝尚未经独立复核/验收人确认，**不因文件存在即推定通过**（ASSETS_SPEC 第六节三级判断）。
- 本批为**测试/演示素材**，不是任务书 8.9 所说的「真实素材演示」；`assets/demo-project/` 为项目数据目录，不作为素材登记。
- 归档规则见 ASSETS_SPEC 第四节：验收通过或被新版本取代时才移入 `assets/archive/`，归档区只读。
