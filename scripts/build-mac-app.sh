#!/usr/bin/env bash
# FilmLab 4.0｜生成本地免签名 macOS .app 启动器（FilmLab 4.0.app）
# 用法：bash scripts/build-mac-app.sh [输出目录，默认 dist/]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
OUT_DIR="${1:-$REPO_ROOT/dist}"
APP_PATH="$OUT_DIR/FilmLab 4.0.app"

mkdir -p "$APP_PATH/Contents/MacOS" "$APP_PATH/Contents/Resources"

cat > "$APP_PATH/Contents/Info.plist" << 'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>FilmLab 4.0</string>
  <key>CFBundleDisplayName</key>
  <string>FilmLab 4.0</string>
  <key>CFBundleIdentifier</key>
  <string>local.filmlab.workbench4</string>
  <key>CFBundleVersion</key>
  <string>4.0.0</string>
  <key>CFBundleShortVersionString</key>
  <string>4.0.0</string>
  <key>CFBundleExecutable</key>
  <string>launch</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
</dict>
</plist>
PLIST

cat > "$APP_PATH/Contents/MacOS/launch" << LAUNCHER
#!/usr/bin/env bash
exec /usr/bin/open -a Terminal "$REPO_ROOT/scripts/FilmLab-4.0.command"
LAUNCHER

chmod +x "$APP_PATH/Contents/MacOS/launch" "$REPO_ROOT/scripts/FilmLab-4.0.command"
echo "✅ 已生成本地 macOS 启动器: $APP_PATH"
