// FilmLab 4.0｜tests/verify-all.mjs
// 全仓一键总验收脚本：依次运行 shared / core / host / story / workflow / director3d / canvas E2E / phase3 E2E。

import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const FFMPEG = process.env.FL4_FFMPEG || path.join(os.homedir(), 'video-task-helpers/packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0');

const env = { ...process.env, FL4_FFMPEG: FFMPEG };

const suites = [
  { name: '1. shared v1 + core store', cmd: 'node', args: ['src/shared/verify-shared.mjs'] },
  { name: '2. host HTTP E2E', cmd: 'node', args: ['src/host/verify-host.mjs'] },
  { name: '3. core contract (PNG/MP4/WAV)', cmd: 'node', args: ['src/core/verify-contract.mjs'] },
  { name: '4. core host-media (206/409/restore)', cmd: 'node', args: ['src/core/verify-host-media.mjs'] },
  { name: '5. core MCP SDK stdio E2E', cmd: 'node', args: ['src/core/verify-sdk.mjs', 'research/open-storyboard-canvas/upstream'] },
  { name: '6. story domain (55 checks + workflowBridge)', cmd: 'node', args: ['src/story/selftest.js'] },
  { name: '7. workflow state machine (16 checks)', cmd: 'node', args: ['src/workflow/verify-workflow.mjs'] },
  { name: '8. director3d Blender bridge (vitest)', cmd: 'npm', args: ['test'], cwd: path.join(REPO_ROOT, 'src/director3d') },
  { name: '9. canvas core E2E (Chrome 19 checks)', cmd: 'node', args: ['src/canvas/test/run.mjs'] },
  { name: '10. phase3 workspace E2E (Chrome 7 checks)', cmd: 'node', args: ['tests/phase3-e2e.mjs'] },
  { name: '11. core FFmpeg timeline exporter E2E', cmd: 'node', args: ['src/core/verify-exporter.mjs'] },
  { name: '12. phase4-5 full E2E (Chrome 8 checks: 3D/MP4/Rollback/Workflow/FL4-05)', cmd: 'node', args: ['tests/phase4-5-e2e.mjs'] },
  { name: '13. Mac one-click launcher dry-run', cmd: 'bash', args: ['scripts/FilmLab-4.0.command', '--dry-run'] },
];

console.log('=== FilmLab 4.0 Full Verification Suite ===\n');
for (const s of suites) {
  const t0 = Date.now();
  process.stdout.write(`[RUN ] ${s.name} ... `);
  try {
    execFileSync(s.cmd, s.args, { cwd: s.cwd || REPO_ROOT, env, stdio: 'pipe' });
    console.log(`PASS (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  } catch (err) {
    console.log('FAIL');
    console.error(err.stdout?.toString() || '');
    console.error(err.stderr?.toString() || err.message);
    process.exit(1);
  }
}
console.log(`\nALL ${suites.length} SUITES PASSED! FilmLab 4.0 is verified and ready.`);
