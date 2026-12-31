// FilmLab 4.0｜src/core/exporter.mjs
// 时间轴多轨成片导出引擎：使用本地 FFmpeg 将视频/分镜图片段 + 多轨音频/配乐渲染为可播放 MP4（H.264 + AAC）。
// 安全约束：所有媒体路径必须通过 verifyMedia 或限定于 repoRoot/assets/samples/，禁止路径穿越与 blob:/data: URL。

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { verifyMedia } from './media.mjs';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.mkv']);
const AUDIO_EXTS = new Set(['.wav', '.mp3', '.m4a', '.ogg', '.flac']);

export function resolveFfmpegBin() {
  const candidates = [
    process.env.FL4_FFMPEG,
    path.join(os.homedir(), 'video-task-helpers/packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0'),
    '/opt/homebrew/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    'ffmpeg',
  ].filter(Boolean);

  for (const bin of candidates) {
    if (bin === 'ffmpeg') return bin;
    if (fs.existsSync(bin)) return bin;
  }
  return 'ffmpeg';
}

function runFfmpeg(bin, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', (err) => reject(new Error(`无法启动 FFmpeg (${bin}): ${err.message}`)));
    proc.on('close', (code) => {
      if (code === 0) resolve({ stderr });
      else reject(new Error(`FFmpeg 退出码 ${code}: ${stderr.slice(-600)}`));
    });
  });
}

async function resolveSafeMediaPath(projectDir, repoRoot, relPath) {
  if (!relPath || typeof relPath !== 'string') return null;
  if (/^(blob:|data:|https?:)/i.test(relPath)) {
    throw new Error(`导出拒绝非法媒体 URL: ${relPath}`);
  }
  // 1. 优先在项目目录 media/ 中校验
  try {
    return await verifyMedia(projectDir, relPath);
  } catch {
    // fallback below
  }
  // 2. 允许项目内置 CC0 示例素材（仅限定 assets/samples/）
  if (repoRoot) {
    const samplesRoot = path.resolve(repoRoot, 'assets/samples');
    const clean = relPath.replace(/^\/+/, '');
    const candidate = clean.startsWith('assets/samples/')
      ? path.resolve(repoRoot, clean)
      : path.resolve(samplesRoot, path.basename(clean));
    if (candidate.startsWith(samplesRoot + path.sep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function collectDefaultClips(project) {
  const tracks = project?.timeline?.tracks || [];
  const clips = [];
  for (const t of tracks) {
    if (t.kind === 'audio' || t.type === 'audio') continue;
    for (const c of t.clips || []) {
      const asset = c.assetId ? project?.assets?.[c.assetId] : null;
      clips.push({
        id: c.id || `clip_${clips.length + 1}`,
        title: c.title || c.label || `镜头 ${clips.length + 1}`,
        path: c.path || asset?.path || null,
        durationSec: Number(c.durationSec || c.duration || 2.5),
        trimStartSec: Number(c.trimStartSec || c.inSec || 0),
      });
    }
  }
  if (!clips.length) {
    // 从画布节点自动收集包含媒体的节点或前 3 个镜头节点作为动态故事板
    const nodes = Object.values(project?.nodes || {});
    for (const n of nodes) {
      const assetId = n.assetId || n.data?.assetId || n.meta?.assetId;
      const asset = assetId ? project?.assets?.[assetId] : null;
      if (asset && (asset.kind === 'video' || asset.kind === 'image')) {
        clips.push({
          id: n.id,
          title: n.title || n.id,
          path: asset.path,
          durationSec: Number(n.meta?.durationSec || 2.5),
          trimStartSec: 0,
        });
      }
    }
  }
  if (!clips.length) {
    clips.push({
      id: 'slate_1',
      title: project?.name || 'FilmLab 4.0 Animatic',
      path: 'assets/samples/sample_frame.png',
      durationSec: 2.0,
      trimStartSec: 0,
    });
  }
  return clips;
}

function collectDefaultAudioTracks(project) {
  const tracks = project?.timeline?.tracks || [];
  const audio = [];
  for (const t of tracks) {
    if (t.kind !== 'audio' && t.type !== 'audio') continue;
    for (const c of t.clips || []) {
      const asset = c.assetId ? project?.assets?.[c.assetId] : null;
      audio.push({
        id: c.id || `aud_${audio.length + 1}`,
        name: c.title || t.name || `音轨 ${audio.length + 1}`,
        path: c.path || asset?.path || null,
        volume: typeof c.volume === 'number' ? c.volume : (typeof t.volume === 'number' ? t.volume : 0.8),
        muted: Boolean(c.muted || t.muted),
        startSec: Number(c.startSec || 0),
      });
    }
  }
  return audio;
}

export async function exportTimeline({
  projectDir,
  repoRoot,
  project,
  clips: inputClips,
  audioTracks: inputAudio,
  outputName,
  width = 1280,
  height = 720,
  fps = 24,
} = {}) {
  if (!projectDir) throw new Error('exportTimeline 需要 projectDir');
  const ffmpegBin = resolveFfmpegBin();
  const safeW = Math.max(320, Math.min(3840, Math.round(Number(width) / 2) * 2));
  const safeH = Math.max(240, Math.min(2160, Math.round(Number(height) / 2) * 2));
  const safeFps = Math.max(12, Math.min(60, Number(fps) || 24));

  const clips = Array.isArray(inputClips) && inputClips.length ? inputClips : collectDefaultClips(project);
  const audioTracks = Array.isArray(inputAudio) ? inputAudio : collectDefaultAudioTracks(project);

  const exportsDir = path.join(projectDir, 'exports');
  await fsp.mkdir(exportsDir, { recursive: true });
  const baseName = (outputName || `filmlab_export_${Date.now()}`).replace(/[^\w.\-\u4e00-\u9fa5]/g, '_');
  const finalName = baseName.endsWith('.mp4') ? baseName : `${baseName}.mp4`;
  const finalAbs = path.join(exportsDir, finalName);

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'fl4-export-'));
  try {
    const segmentFiles = [];
    let totalDuration = 0;

    for (let i = 0; i < clips.length; i++) {
      const clip = clips[i];
      const dur = Math.max(0.5, Math.min(60, Number(clip.durationSec || 2.5)));
      const trim = Math.max(0, Number(clip.trimStartSec || 0));
      const absMedia = await resolveSafeMediaPath(projectDir, repoRoot, clip.path);
      const ext = absMedia ? path.extname(absMedia).toLowerCase() : '';
      const segPath = path.join(tmpDir, `seg_${String(i).padStart(3, '0')}.mp4`);
      const scaleFilter = `scale=${safeW}:${safeH}:force_original_aspect_ratio=decrease,pad=${safeW}:${safeH}:(ow-iw)/2:(oh-ih)/2:color=#11141c,fps=${safeFps},format=yuv420p`;

      let args;
      if (absMedia && VIDEO_EXTS.has(ext)) {
        args = [
          '-y',
          ...(trim > 0 ? ['-ss', String(trim)] : []),
          '-i', absMedia,
          '-t', String(dur),
          '-an',
          '-vf', scaleFilter,
          '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
          segPath,
        ];
      } else if (absMedia && IMAGE_EXTS.has(ext)) {
        args = [
          '-y',
          '-loop', '1',
          '-i', absMedia,
          '-t', String(dur),
          '-vf', scaleFilter,
          '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
          segPath,
        ];
      } else {
        // 无绑定素材时生成标准暗色故事板色卡，确保零报错导出
        args = [
          '-y',
          '-f', 'lavfi',
          '-i', `color=c=#181f2e:s=${safeW}x${safeH}:r=${safeFps}:d=${dur}`,
          '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
          segPath,
        ];
      }
      await runFfmpeg(ffmpegBin, args);
      segmentFiles.push(segPath);
      totalDuration += dur;
    }

    // 拼接所有视频分段
    const concatList = path.join(tmpDir, 'concat.txt');
    await fsp.writeFile(
      concatList,
      segmentFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'),
      'utf8'
    );
    const videoOnly = path.join(tmpDir, 'video_only.mp4');
    await runFfmpeg(ffmpegBin, [
      '-y', '-f', 'concat', '-safe', '0', '-i', concatList,
      '-c', 'copy', videoOnly,
    ]);

    // 收集有效且未静音的音轨
    const activeAudio = [];
    for (const tr of audioTracks) {
      if (tr.muted || Number(tr.volume ?? 1) <= 0) continue;
      const absAudio = await resolveSafeMediaPath(projectDir, repoRoot, tr.path);
      if (absAudio && AUDIO_EXTS.has(path.extname(absAudio).toLowerCase())) {
        activeAudio.push({
          absPath: absAudio,
          volume: Math.max(0, Math.min(2, Number(tr.volume ?? 0.8))),
          startMs: Math.max(0, Math.round(Number(tr.startSec || 0) * 1000)),
        });
      }
    }

    if (activeAudio.length > 0) {
      const args = ['-y', '-i', videoOnly];
      for (const a of activeAudio) args.push('-i', a.absPath);
      const filterParts = [];
      const mixLabels = [];
      activeAudio.forEach((a, idx) => {
        const label = `a${idx}`;
        const delayPart = a.startMs > 0 ? `,adelay=${a.startMs}|${a.startMs}` : '';
        filterParts.push(`[${idx + 1}:a]volume=${a.volume}${delayPart}[${label}]`);
        mixLabels.push(`[${label}]`);
      });
      if (mixLabels.length > 1) {
        filterParts.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=longest:dropout_transition=2[aout]`);
      } else {
        filterParts.push(`${mixLabels[0]}anull[aout]`);
      }
      args.push(
        '-filter_complex', filterParts.join(';'),
        '-map', '0:v:0',
        '-map', '[aout]',
        '-c:v', 'copy',
        '-c:a', 'aac', '-b:a', '128k',
        '-t', String(totalDuration),
        '-movflags', '+faststart',
        finalAbs
      );
      await runFfmpeg(ffmpegBin, args);
    } else {
      // 合成静音音轨以确保播放器与后续剪辑软件兼容性
      await runFfmpeg(ffmpegBin, [
        '-y',
        '-i', videoOnly,
        '-f', 'lavfi', '-i', `anullsrc=channel_layout=stereo:sample_rate=44100`,
        '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k',
        '-t', String(totalDuration),
        '-movflags', '+faststart',
        finalAbs,
      ]);
    }

    const stat = await fsp.stat(finalAbs);
    return {
      outputPath: `exports/${finalName}`,
      bytes: stat.size,
      durationSec: Number(totalDuration.toFixed(2)),
      width: safeW,
      height: safeH,
      fps: safeFps,
      clipCount: clips.length,
      audioTrackCount: activeAudio.length,
      ffmpegBin,
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
}
