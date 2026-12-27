#!/usr/bin/env bash
# Rebuild the Mac app from source, reusing its verified native media/model data.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -x "$ROOT/.venv/bin/python" ]]; then
  source "$ROOT/scripts/macos_environment.sh"
fi
BASE_APP="${CLIPASSIST_BASE_APP:-/Applications/剪辑助手.app}"
BUILD="$ROOT/.build/macos-local"
WORK="$BUILD/work"
DIST="$BUILD/dist"
PYTHON="$ROOT/.venv/bin/python"
NODE="$ROOT/.build/toolchain/node/bin/node"
VERSION="$("$PYTHON" -c 'import json,sys;print(json.load(open(sys.argv[1]))["version"])' "$ROOT/configs/macos-release.json")"
[[ "$(uname -s)" == Darwin && "$(uname -m)" == arm64 ]]
[[ -d "$BASE_APP/Contents/Resources/剪辑助手内核" ]]
mkdir -p "$WORK/downloader"
export PYINSTALLER_CONFIG_DIR="$WORK/pyinstaller-cache"
cp "$ROOT/core/downloader_runtime/"*.py "$WORK/downloader/"
cp -cR "$ROOT/core/downloader_runtime/fonts" "$WORK/downloader/"
cp "$ROOT/macos/defaults/"*.json "$WORK/downloader/"
"$PYTHON" "$ROOT/scripts/pyinstaller_macos.py" --noconfirm --clean --onedir --windowed \
  --target-architecture arm64 --name '剪辑助手' \
  --icon "$BASE_APP/Contents/Resources/ClipAssistant.icns" \
  --osx-bundle-identifier org.clipassistant.desktop \
  --collect-all tkinterdnd2 --collect-all yt_dlp --collect-all gdown \
  --collect-all requests --collect-all urllib3 --collect-all certifi \
  --collect-all phonenumbers --collect-all onnxruntime --collect-all cv2 \
  --exclude-module torch --exclude-module onnx --exclude-module onnxruntime.quantization \
  --hidden-import AppKit --hidden-import Foundation --hidden-import WebKit --hidden-import objc \
  --hidden-import PIL.ImageGrab --hidden-import PIL.ImageTk --hidden-import core.rotoscope --hidden-import core.skin_retouch \
  --add-data "$BASE_APP/Contents/Resources/resources:resources" \
  --add-data "$ROOT/assets:assets" \
  --add-data "$ROOT/resources/skin-retouch:resources/skin-retouch" \
  --add-data "$WORK/downloader:core/downloader_runtime" \
  --distpath "$DIST" --workpath "$WORK/pyinstaller" --specpath "$WORK" \
  "$ROOT/剪辑助手.pyw"
APP="$DIST/剪辑助手.app"
cp -cR "$BASE_APP/Contents/Resources/剪辑助手内核" "$APP/Contents/Resources/剪辑助手内核"
cp "$ROOT/README.md" "$APP/Contents/Resources/README.md"
plutil -replace CFBundleShortVersionString -string "$VERSION" "$APP/Contents/Info.plist"
BUILD_NUMBER="$("$PYTHON" -c 'import json,sys;print(json.load(open(sys.argv[1])).get("build", "2026.12.21.1"))' "$ROOT/configs/macos-release.json")"
plutil -replace CFBundleVersion -string "$BUILD_NUMBER" "$APP/Contents/Info.plist"
plutil -replace LSMinimumSystemVersion -string 15.0 "$APP/Contents/Info.plist"
"$PYTHON" "$ROOT/scripts/macos_source_manifest.py" stage --app "$APP" --node "$NODE"
"$PYTHON" "$ROOT/scripts/prune_macos_runtime.py" "$APP"
"$PYTHON" "$ROOT/scripts/audit_macos_binary_types.py" "$APP/Contents" --output "$BUILD/binary-audit.json"
"$PYTHON" - "$APP" "$VERSION" <<'PY'
import json,sys,platform
from pathlib import Path
p=Path(sys.argv[1])/'Contents/Resources/版本清单.json'
p.write_text(json.dumps({'version':sys.argv[2],'platform':'macos','architecture':'arm64',
 'python':platform.python_version(),'sourceRevisionType':'workspace-snapshot',
 'runtimeOrigin':'Native Node, media tools, helpers and models reused from the installed Mac app',
 'userDataIncluded':False,'credentialSeedIncluded':False},ensure_ascii=False,indent=2))
PY
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"
"$PYTHON" "$ROOT/scripts/macos_source_manifest.py" verify --app "$APP"
printf 'Built %s\n' "$APP"
