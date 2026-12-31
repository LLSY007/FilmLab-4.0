#!/usr/bin/env bash
# FilmLab 4.0｜macOS 一键启动脚本（双击或在终端运行即可）
# 零付费 API，仅监听 127.0.0.1，自动探测本机 FFmpeg 并打开浏览器。

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PORT="${FL4_PORT:-4173}"
PROJECT_DIR="${FL4_PROJECT_DIR:-$REPO_ROOT/assets/demo-project}"

if ! command -v node >/dev/null 2>&1; then
  echo "❌ 未检测到 Node.js，请先安装 Node 20+（推荐 Node 24）。"
  exit 1
fi

if [ -z "${FL4_FFMPEG:-}" ] && [ -x "$HOME/video-task-helpers/packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0" ]; then
  export FL4_FFMPEG="$HOME/video-task-helpers/packages/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0"
fi

echo "🎬 正在启动 FilmLab 4.0 本地工作台..."
echo "   仓库路径: $REPO_ROOT"
echo "   项目目录: $PROJECT_DIR"
echo "   访问地址: http://127.0.0.1:$PORT"
[ -n "${FL4_FFMPEG:-}" ] && echo "   FFmpeg:   $FL4_FFMPEG"

if [ "${1:-}" = "--dry-run" ]; then
  echo "✅ dry-run 检查通过（Node $(node -v)）"
  exit 0
fi

cd "$REPO_ROOT"
FL4_PORT="$PORT" FL4_PROJECT_DIR="$PROJECT_DIR" node src/host/server.mjs &
SERVER_PID=$!

cleanup() {
  echo ""
  echo "🛑 正在关闭 FilmLab 4.0 宿主服务 (PID=$SERVER_PID)..."
  kill "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    echo "✅ 宿主服务已就绪，正在打开浏览器..."
    if command -v open >/dev/null 2>&1; then
      open "http://127.0.0.1:$PORT"
    fi
    break
  fi
  sleep 0.25
done

echo "💡 保持此窗口开启即可持续使用；按 Ctrl+C 可安全退出。"
wait "$SERVER_PID"
