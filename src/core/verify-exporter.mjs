// FilmLab 4.0｜src/core/verify-exporter.mjs
// 实测时间轴多轨成片导出（图片 + 视频 + 音轨混音 + 非法路径拦截）

import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportTimeline } from './exporter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');

const tmpProject = await fsp.mkdtemp(path.join(os.tmpdir(), 'fl4-exporter-test-'));
try {
  // 1. 导出多段视频 + 图片 + 音频混音
  const res = await exportTimeline({
    projectDir: tmpProject,
    repoRoot: REPO_ROOT,
    project: { name: '导出实测' },
    clips: [
      { id: 'c1', title: '定场画面', path: 'assets/samples/sample_frame.png', durationSec: 1.2 },
      { id: 'c2', title: '实拍片段', path: 'assets/samples/sample_clip.mp4', durationSec: 1.5, trimStartSec: 0 },
    ],
    audioTracks: [
      { id: 'a1', name: '配乐轨', path: 'assets/samples/sample_audio.wav', volume: 0.75, muted: false, startSec: 0 },
      { id: 'a2', name: '静音轨', path: 'assets/samples/sample_audio.wav', volume: 0.5, muted: true, startSec: 0.5 },
    ],
    outputName: 'test_cut.mp4',
    width: 640,
    height: 360,
    fps: 24,
  });

  const outAbs = path.join(tmpProject, res.outputPath);
  assert.equal(fs.existsSync(outAbs), true, '导出 MP4 必须存在');
  assert.ok(res.bytes > 5000, `导出 MP4 体积过小: ${res.bytes}`);
  assert.equal(res.clipCount, 2);
  assert.equal(res.audioTrackCount, 1, '静音音轨不应计入混音');
  assert.equal(res.durationSec, 2.7);

  // 2. 验证 blob: URL 拦截
  let rejected = false;
  try {
    await exportTimeline({
      projectDir: tmpProject,
      repoRoot: REPO_ROOT,
      project: { name: '非法测试' },
      clips: [{ id: 'bad', path: 'blob:http://localhost/evil', durationSec: 1 }],
    });
  } catch (err) {
    rejected = /拒绝非法媒体/.test(err.message);
  }
  assert.equal(rejected, true, '必须拒绝 blob: URL 导出');

  console.log(`EXPORTER VERIFIED PASS: ${res.outputPath} (${res.bytes} bytes, ${res.durationSec}s, ${res.clipCount} clips, ${res.audioTrackCount} audio)`);
} finally {
  await fsp.rm(tmpProject, { recursive: true, force: true });
}
