// FilmLab 4.0｜src/host/server.mjs
// 本地零依赖 Node 24 HTTP 宿主服务：连接 src/core (store/media) + src/shared (schema/validate) + src/canvas 静态前端。
// 仅监听 127.0.0.1（无外网暴露），严禁把文件系统权限交给渲染层。

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { openStore } from '../core/store.mjs';
import { importMedia, verifyMedia } from '../core/media.mjs';
import { newId } from '../shared/ids.mjs';
import { createEmptyProject, nowIso } from '../shared/schema.mjs';
import { validateProject } from '../shared/validate.mjs';
import { Workflow, sha256 as workflowSha256 } from '../workflow/workflow.mjs';
import { listProviders, dispatchRealProvider } from '../workflow/providers.mjs';
import { renderBlenderPreviz } from '../core/blender-previz.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_CANVAS_DIR = path.join(REPO_ROOT, 'src/canvas');
const DEFAULT_SHARED_DIR = path.join(REPO_ROOT, 'src/shared');
const DEFAULT_SPECS_UI_DIR = path.join(REPO_ROOT, 'specs/ui-ux');
const DEFAULT_STORY_DEMO = path.join(REPO_ROOT, 'src/story/examples/demo-project.json');

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
};

function guessAssetKind(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext)) return 'image';
  if (['.mp4', '.webm', '.mov', '.mkv'].includes(ext)) return 'video';
  if (['.mp3', '.wav', '.m4a', '.ogg', '.flac'].includes(ext)) return 'audio';
  if (ext === '.blend') return 'blend';
  if (['.md', '.txt', '.pdf', '.json'].includes(ext)) return 'document';
  return 'other';
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 20 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw Object.assign(new Error('请求体过大'), { status: 413 });
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

async function streamFile(req, res, absPath, contentType) {
  const stat = await fsp.stat(absPath);
  const size = stat.size;
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    const start = m[1] ? Number(m[1]) : 0;
    const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    res.writeHead(206, {
      'Content-Type': contentType,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
    });
    fs.createReadStream(absPath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': size,
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(absPath).pipe(res);
  }
}

export function createHostServer({
  projectDir,
  canvasDir = DEFAULT_CANVAS_DIR,
  sharedDir = DEFAULT_SHARED_DIR,
} = {}) {
  if (!projectDir) throw new Error('必须指定 projectDir');
  fs.mkdirSync(projectDir, { recursive: true });
  const db = openStore(projectDir, validateProject);
  const workflowEngine = new Workflow();

  function buildDirector3dScene(project) {
    const nodes = Object.values(project?.nodes || {});
    const cameras = [];
    const actors = [];
    for (const node of nodes) {
      const meta = node?.meta || node?.data || {};
      if (meta.camera || node.type === 'camera' || (node.type === 'shot' && meta.lensMm)) {
        const cam = meta.camera || {};
        const idx = cameras.length;
        cameras.push({
          camId: cam.camId || `cam_${String(node.id || idx + 1).replace(/^cam_/, '')}`,
          name: node.title || `机位 ${idx + 1}`,
          nodeId: node.id,
          lensMm: Number(cam.lensMm || meta.lensMm || 35),
          position: Array.isArray(cam.position) ? cam.position : [idx * 2.4 - 2.4, 1.65, 5.2],
          target: Array.isArray(cam.target) ? cam.target : [0, 1.2, 0],
          fovDeg: Number(cam.fovDeg || 39.6),
          keyframes: Array.isArray(cam.keyframes) && cam.keyframes.length
            ? cam.keyframes
            : [
                { frame: 1, position: [idx * 2.4 - 2.4, 1.65, 5.2], target: [0, 1.2, 0], lensMm: Number(cam.lensMm || meta.lensMm || 35) },
                { frame: 48, position: [idx * 2.4 - 1.6, 1.55, 4.1], target: [0, 1.25, 0], lensMm: Number(cam.lensMm || meta.lensMm || 35) },
              ],
        });
      }
      if (node.type === 'character') {
        const idx = actors.length;
        actors.push({
          id: node.id,
          name: node.title || `角色 ${idx + 1}`,
          position: [idx * 1.4 - 0.7, 0, 0],
          heightM: 1.72,
          color: idx % 2 === 0 ? '#6aa9ff' : '#f0b86e',
        });
      }
    }
    if (!cameras.length) {
      cameras.push(
        {
          camId: 'cam_master_01',
          name: '主镜 · 35mm',
          nodeId: null,
          lensMm: 35,
          position: [-2.8, 1.65, 5.2],
          target: [0, 1.2, 0],
          fovDeg: 39.6,
          keyframes: [
            { frame: 1, position: [-2.8, 1.65, 5.2], target: [0, 1.2, 0], lensMm: 35 },
            { frame: 48, position: [-1.8, 1.55, 4.2], target: [0, 1.2, 0], lensMm: 35 },
          ],
        },
        {
          camId: 'cam_closeup_02',
          name: '特写 · 85mm',
          nodeId: null,
          lensMm: 85,
          position: [1.6, 1.55, 2.8],
          target: [0, 1.45, 0],
          fovDeg: 18.9,
          keyframes: [
            { frame: 1, position: [1.6, 1.55, 2.8], target: [0, 1.45, 0], lensMm: 85 },
            { frame: 48, position: [1.2, 1.52, 2.4], target: [0, 1.45, 0], lensMm: 85 },
          ],
        }
      );
    }
    if (!actors.length) {
      actors.push(
        { id: 'actor_a', name: '修表匠（主角）', position: [-0.6, 0, 0], heightM: 1.74, color: '#6aa9ff' },
        { id: 'actor_b', name: '访客', position: [0.8, 0, -0.4], heightM: 1.68, color: '#f0b86e' }
      );
    }
    return {
      bridge: 'osc-blender-bridge/v1',
      fps: 24,
      frameRange: [1, 48],
      cameras,
      actors,
    };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = decodeURIComponent(url.pathname);

      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, projectDir, schemaVersion: '4.0.0' });
      }

      if (req.method === 'GET' && pathname === '/api/project') {
        const state = db.load();
        if (!state) {
          const project = createEmptyProject('FilmLab 4.0 新项目');
          return sendJson(res, 200, { head: 0, revision: 0, project, skipped: [], isNew: true });
        }
        return sendJson(res, 200, {
          head: state.head,
          revision: state.revision,
          project: state.project,
          skipped: state.skipped || [],
          isNew: false,
        });
      }

      if (req.method === 'PUT' && pathname === '/api/project') {
        const body = await readJsonBody(req);
        const { project, expectedHead } = body;
        if (typeof expectedHead !== 'number') {
          return sendJson(res, 400, { error: '缺少数值型 expectedHead' });
        }
        project.updatedAt = nowIso();
        try {
          const head = db.save(project, expectedHead);
          return sendJson(res, 200, { ok: true, head, project });
        } catch (err) {
          const msg = err?.message || String(err);
          const status = /head|conflict|stale|revision|已更新|冲突/i.test(msg) ? 409 : 400;
          return sendJson(res, status, { error: msg });
        }
      }

      if (req.method === 'GET' && pathname === '/api/revisions') {
        const revs = db.list();
        const details = revs.map((rev) => {
          try {
            const snap = db.read(rev);
            return {
              revision: rev,
              savedAt: snap.savedAt || null,
              restoredFrom: snap.restoredFrom ?? null,
              nodeCount: Object.keys(snap.project?.nodes || {}).length,
              edgeCount: Object.keys(snap.project?.edges || {}).length,
              title: snap.project?.name || snap.project?.title || '',
            };
          } catch {
            return { revision: rev, corrupt: true };
          }
        });
        return sendJson(res, 200, { revisions: revs, details });
      }

      if (req.method === 'GET' && /^\/api\/revisions\/(\d+)$/.test(pathname)) {
        const rev = Number(pathname.slice('/api/revisions/'.length));
        try {
          const snap = db.read(rev);
          return sendJson(res, 200, {
            ok: true,
            revision: snap.revision,
            savedAt: snap.savedAt || null,
            restoredFrom: snap.restoredFrom ?? null,
            project: snap.project,
          });
        } catch (err) {
          return sendJson(res, 404, { error: err?.message || `版本 ${rev} 不存在` });
        }
      }

      if (req.method === 'POST' && pathname === '/api/revisions/restore') {
        const body = await readJsonBody(req);
        const { revision, expectedHead } = body;
        if (typeof revision !== 'number' || typeof expectedHead !== 'number') {
          return sendJson(res, 400, { error: '需要数值型 revision 与 expectedHead' });
        }
        try {
          const head = db.restore(revision, expectedHead);
          const state = db.load();
          return sendJson(res, 200, { ok: true, head, restoredFrom: revision, project: state.project });
        } catch (err) {
          const status = err?.status || (/conflict|stale|head/i.test(err?.message || '') ? 409 : 400);
          return sendJson(res, status, { error: err?.message || String(err) });
        }
      }

      if (req.method === 'POST' && pathname === '/api/media/import') {
        const rawName = req.headers['x-filename'] ? decodeURIComponent(String(req.headers['x-filename'])) : 'upload.bin';
        const safeBase = path.basename(rawName).replace(/[^\w.\-\u4e00-\u9fa5]/g, '_') || 'upload.bin';
        const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'fl4-upload-'));
        const tmpFile = path.join(tmpDir, safeBase);
        try {
          const ws = fs.createWriteStream(tmpFile);
          await new Promise((resolve, reject) => {
            req.pipe(ws);
            ws.on('finish', resolve);
            ws.on('error', reject);
            req.on('error', reject);
          });
          const item = await importMedia(projectDir, tmpFile);
          const assetId = newId('asset');
          const kind = guessAssetKind(safeBase);
          const relPath = item.path.replace(/\\/g, '/');
          return sendJson(res, 200, {
            ok: true,
            asset: {
              id: assetId,
              kind,
              name: safeBase,
              path: relPath,
              sha256: item.sha256,
              bytes: item.size ?? item.bytes,
            },
            previewUrl: `/api/media/${relPath.split('/').map(encodeURIComponent).join('/')}`,
          });
        } finally {
          await fsp.rm(tmpDir, { recursive: true, force: true });
        }
      }

      if (req.method === 'GET' && pathname.startsWith('/api/media/')) {
        const relPath = pathname.slice('/api/media/'.length);
        const absPath = await verifyMedia(projectDir, relPath);
        const ext = path.extname(absPath).toLowerCase();
        return await streamFile(req, res, absPath, MIME_MAP[ext] || 'application/octet-stream');
      }

      // 提供 /specs/ui-ux/* 给前端直接 @import "/specs/ui-ux/tokens.css"
      if (req.method === 'GET' && pathname.startsWith('/specs/ui-ux/')) {
        const rel = pathname.slice('/specs/ui-ux/'.length);
        const abs = path.resolve(DEFAULT_SPECS_UI_DIR, rel);
        if (!abs.startsWith(DEFAULT_SPECS_UI_DIR) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
          return sendJson(res, 404, { error: 'Not found' });
        }
        const ext = path.extname(abs).toLowerCase();
        return await streamFile(req, res, abs, MIME_MAP[ext] || 'text/plain; charset=utf-8');
      }

      // AI 员工只读状态接口（供 UI 浮层只读展示）
      if (req.method === 'GET' && pathname === '/api/agents/status') {
        const state = db.load();
        const tasks = state?.project?.tasks || {};
        const agents = [
          { id: 'antigravity', name: 'Antigravity', role: '技术总负责 / 宿主与集成', state: 'running' },
          { id: 'codex', name: 'Codex', role: '核心存储 / MCP / 工具适配', state: 'done' },
          { id: 'opencode', name: 'OpenCode', role: '无限画布与前端工程', state: 'running' },
          { id: 'deepseek', name: 'DeepSeek', role: '剧本 / 分镜 / 提示词', state: 'done' },
          { id: 'doubao', name: '豆包', role: '中文交互与视觉规范', state: 'done' },
          { id: 'qwen', name: '千问Go!', role: '三维导演台与 Blender 桥', state: 'running' },
          { id: 'workbuddy', name: 'WorkBuddy', role: '台账 / 资产与使用文档', state: 'running' },
          { id: 'muse', name: 'Muse', role: '工作流与素材交接', state: 'idle' },
          { id: 'copilot', name: 'Copilot', role: '独立许可证与质量测试', state: 'idle' },
        ];
        return sendJson(res, 200, { ok: true, readOnly: true, agents, tasks });
      }

      // 一键载入故事域示例项目《修表铺的最后一夜》
      if (req.method === 'POST' && pathname === '/api/story/load-demo') {
        if (!fs.existsSync(DEFAULT_STORY_DEMO)) {
          return sendJson(res, 404, { error: '示例项目不存在' });
        }
        const raw = await fsp.readFile(DEFAULT_STORY_DEMO, 'utf8');
        const demoProj = JSON.parse(raw);
        demoProj.updatedAt = nowIso();
        const current = db.load();
        const expectedHead = current ? current.head : 0;
        const head = db.save(demoProj, expectedHead);
        return sendJson(res, 200, { ok: true, head, project: demoProj });
      }

      // 故事域实时校验接口
      if (req.method === 'POST' && pathname === '/api/story/validate') {
        const body = await readJsonBody(req);
        const target = body.project || db.load()?.project;
        if (!target) return sendJson(res, 400, { error: '无待校验项目' });
        const { validateProject: validateStoryProject } = await import('../story/validate.js');
        const report = validateStoryProject(target);
        return sendJson(res, 200, { ok: true, report });
      }

      // 3D 导演台场景接口（返回 osc-blender-bridge/v1 机位与角色走位）
      if (req.method === 'GET' && pathname === '/api/director3d/scene') {
        const state = db.load();
        const scene = buildDirector3dScene(state?.project);
        return sendJson(res, 200, { ok: true, scene });
      }

      // 3D 导演台导出并校验本地 Blender 5.2.1 环境
      if (req.method === 'POST' && pathname === '/api/director3d/sync-blender') {
        const body = await readJsonBody(req);
        const state = db.load();
        const scene = body.scene || buildDirector3dScene(state?.project);
        const exportsDir = path.join(projectDir, 'exports');
        await fsp.mkdir(exportsDir, { recursive: true });
        const outName = `director3d_scene_${Date.now()}.json`;
        const outAbs = path.join(exportsDir, outName);
        await fsp.writeFile(outAbs, JSON.stringify(scene, null, 2), 'utf8');
        let blender = { available: false, version: null, bin: null };
        try {
          const toolsMod = await import('../core/tools.mjs');
          const probe = toolsMod.probeTools ? await toolsMod.probeTools() : null;
          if (probe?.blender) {
            blender = {
              available: Boolean(probe.blender.ok || probe.blender.available || probe.blender.path),
              version: probe.blender.version || null,
              bin: probe.blender.path || probe.blender.bin || null,
            };
          }
        } catch {
          // ignore probe error, return available: false
        }
        return sendJson(res, 200, {
          ok: true,
          bridge: 'osc-blender-bridge/v1',
          exportPath: `exports/${outName}`,
          downloadUrl: `/api/exports/${encodeURIComponent(outName)}`,
          cameraCount: scene.cameras?.length || 0,
          blender,
        });
      }

      // 3D 导演台一键调用本机 Blender 5.2.1 后台渲染首尾帧 PNG 并导入 media/
      if (req.method === 'POST' && pathname === '/api/director3d/render-previz') {
        const body = await readJsonBody(req);
        const state = db.load();
        const scene = body.scene || buildDirector3dScene(state?.project);
        const result = await renderBlenderPreviz({
          projectDir,
          scene,
          camIndex: Number(body.camIndex || 0),
          width: Number(body.width || 640),
          height: Number(body.height || 360),
        });
        return sendJson(res, 200, { ok: true, ...result });
      }

      // AI 生成厂商适配器列表（BYOK 状态只读展示）
      if (req.method === 'GET' && pathname === '/api/workflow/providers') {
        return sendJson(res, 200, { ok: true, providers: listProviders() });
      }

      // AI 生成任务接口（默认严格 mock 模式，零外部计费；real 模式须显式授权）
      if (req.method === 'GET' && pathname === '/api/workflow/tasks') {
        const list = Array.from(workflowEngine.tasks.values()).map((t) => ({
          id: t.id,
          shotId: t.pkg.shotId,
          nodeId: t.pkg.nodeId || t.pkg.shotId,
          state: t.state,
          mode: t.pkg.authorization?.mode || 'mock',
          model: t.pkg.promptPackage?.inputConditions?.model || 'mock-video-v1',
          returnLevel: t.pkg.returnLevel || 'L3',
          events: t.events,
          result: t.result,
        }));
        return sendJson(res, 200, { ok: true, tasks: list });
      }

      if (req.method === 'POST' && pathname === '/api/workflow/tasks') {
        const body = await readJsonBody(req);
        const mode = body.mode === 'real' ? 'real' : 'mock';
        const trunk = String(body.prompt || body.trunk || '雨夜老式修表铺，暖黄台灯照亮铜质齿轮，35mm 固定机位缓慢推镜');
        const shotId = String(body.shotId || body.nodeId || `shot_${Date.now().toString(36)}`);
        const durationSec = Number(body.durationSec || 5);
        const pkg = body.pkg || {
          shotId,
          nodeId: body.nodeId || shotId,
          version: Number(body.version || 1),
          returnLevel: body.returnLevel || 'L3',
          promptPackage: {
            trunk,
            trunkSha256: workflowSha256(trunk),
            restrictions: Array.isArray(body.restrictions) ? body.restrictions : ['保持角色服装与面容一致', '无文字水印'],
            finalMarker: body.finalMarker || (mode === 'mock' ? 'Mock 演练' : ''),
            inputConditions: {
              model: body.model || 'mock-video-v1',
              durationSec,
              segmentLimitSec: Number(body.segmentLimitSec || 10),
            },
          },
          referenceBindings: Array.isArray(body.referenceBindings) ? body.referenceBindings : [],
          authorization: {
            mode,
            approvedBy: body.approvedBy || null,
            budgetSegments: Number(body.budgetSegments || 0),
          },
        };
        const created = workflowEngine.createTask(pkg);
        if (!created.ok) return sendJson(res, 400, { ok: false, errors: created.errors });
        const task = created.task;
        const submitted = workflowEngine.submit(task);
        if (!submitted.ok) {
          return sendJson(res, 403, {
            ok: false,
            blocked: true,
            taskId: task.id,
            state: task.state,
            error: submitted.error,
          });
        }
        if (mode === 'mock') {
          workflowEngine.runMock(task, { qcPass: body.qcPass !== false });
        } else {
          const providerRes = await dispatchRealProvider(body.provider || 'kling', pkg);
          if (!providerRes.ok) {
            return sendJson(res, providerRes.status || 412, {
              ok: false,
              blocked: true,
              taskId: task.id,
              state: task.state,
              error: providerRes.error,
            });
          }
          task.result = { provider: providerRes.provider, remoteResponse: providerRes.remoteResponse };
        }
        return sendJson(res, 200, {
          ok: true,
          deduplicated: Boolean(created.deduplicated),
          task: {
            id: task.id,
            shotId: task.pkg.shotId,
            nodeId: task.pkg.nodeId || task.pkg.shotId,
            state: task.state,
            mode,
            model: task.pkg.promptPackage.inputConditions.model,
            returnLevel: task.pkg.returnLevel || 'L3',
            events: task.events,
            result: task.result,
          },
        });
      }

      // 时间轴多轨成片导出（FFmpeg 渲染 MP4 + 音频混音）
      if (req.method === 'POST' && pathname === '/api/timeline/export') {
        const body = await readJsonBody(req);
        const state = db.load();
        const project = body.project || state?.project;
        if (!project) return sendJson(res, 400, { error: '无待导出项目' });
        let exporterMod;
        try {
          exporterMod = await import('../core/exporter.mjs');
        } catch (err) {
          return sendJson(res, 501, { error: `导出引擎未就绪: ${err?.message || err}` });
        }
        const result = await exporterMod.exportTimeline({
          projectDir,
          repoRoot: REPO_ROOT,
          project,
          clips: body.clips,
          audioTracks: body.audioTracks,
          outputName: body.outputName,
          width: body.width,
          height: body.height,
          fps: body.fps,
        });
        return sendJson(res, 200, {
          ok: true,
          ...result,
          downloadUrl: `/api/exports/${encodeURIComponent(path.basename(result.outputPath))}`,
        });
      }

      // 安全下载/流式播放 exports/ 产物（支持 206 Range）
      if (req.method === 'GET' && pathname.startsWith('/api/exports/')) {
        const rel = pathname.slice('/api/exports/'.length);
        const exportsRoot = path.resolve(projectDir, 'exports');
        const abs = path.resolve(exportsRoot, rel);
        if (!abs.startsWith(exportsRoot + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
          return sendJson(res, 404, { error: '导出文件不存在' });
        }
        const ext = path.extname(abs).toLowerCase();
        return await streamFile(req, res, abs, MIME_MAP[ext] || 'application/octet-stream');
      }

      // 提供 /shared/* 给浏览器 ESM 直接引用 src/shared/
      if (req.method === 'GET' && pathname.startsWith('/shared/')) {
        const rel = pathname.slice('/shared/'.length);
        const abs = path.resolve(sharedDir, rel);
        if (!abs.startsWith(sharedDir) || !fs.existsSync(abs)) {
          return sendJson(res, 404, { error: 'Not found' });
        }
        const ext = path.extname(abs).toLowerCase();
        return await streamFile(req, res, abs, MIME_MAP[ext] || 'text/plain; charset=utf-8');
      }

      // 静态托管 src/canvas/
      if (req.method === 'GET') {
        const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const abs = path.resolve(canvasDir, rel);
        if (abs.startsWith(canvasDir) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          const ext = path.extname(abs).toLowerCase();
          return await streamFile(req, res, abs, MIME_MAP[ext] || 'application/octet-stream');
        }
        if (pathname === '/') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          return res.end('<!doctype html><meta charset="utf-8"><title>FilmLab 4.0 Host</title><h1>FilmLab 4.0 宿主服务已就绪</h1><p>等待 src/canvas/index.html 接入。</p>');
        }
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, err?.status || 500, { error: err?.message || String(err) });
    }
  });

  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.FL4_PORT || 4173);
  const projectDir = path.resolve(process.env.FL4_PROJECT_DIR || path.join(REPO_ROOT, 'assets/demo-project'));
  const server = createHostServer({ projectDir });
  server.listen(port, '127.0.0.1', () => {
    console.log(`FilmLab 4.0 Host listening on http://127.0.0.1:${port}`);
    console.log(`Project directory: ${projectDir}`);
  });
}
