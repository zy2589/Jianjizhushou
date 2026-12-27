#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -x "$ROOT/.venv/bin/python" ]]; then
  source "$ROOT/scripts/macos_environment.sh"
fi
BUILD="$ROOT/.build/macos"
WORK="$BUILD/work"
DIST="$BUILD/dist"
OUTPUT="$BUILD/output"
PACKAGE_RESOURCES="$BUILD/package-resources"
ENGINE="$BUILD/剪辑助手内核"
ENGINE_EDITOR="$ENGINE/Modules/剪辑助手/剪辑界面"
ENGINE_MEDIA="$ENGINE/Modules/剪辑助手/media"
TIMESTAMP="${CLIPASSIST_RELEASE_TIMESTAMP:-$(TZ=Pacific/Auckland date +%Y%m%d-%H%M%S)}"
MACOS_VERSION="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$ROOT/configs/macos-release.json")"
SOURCE_COMMIT="$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || true)"
if [[ -z "$SOURCE_COMMIT" ]]; then
  SOURCE_COMMIT="uncommitted-source"
fi
SHOTCUT_VERSION="26.11.15"
SHOTCUT_SHA256="664c6ea4195d58dbf3fd43f3d74ae46d59b6310f9ac628d5e70a8e2786a4f80b"
DEEPFILTERNET_COMMIT="978576aa8400552a4ce9730838c635aa30db5e61"

if [[ "$(uname -s)" != "Darwin" || "$(uname -m)" != "arm64" ]]; then
  echo "This build must run on an Apple Silicon macOS host." >&2
  exit 2
fi
if [[ ! "$TIMESTAMP" =~ ^[0-9]{8}-[0-9]{6}$ ]]; then
  echo "Invalid release timestamp: $TIMESTAMP" >&2
  exit 2
fi

PYTHON="${CLIPASS_PYTHON:-}"
if [[ -z "$PYTHON" ]]; then
  PYTHON="$(command -v python || true)"
fi
if [[ -z "$PYTHON" ]]; then
  echo "Python 3.14 is required. Set CLIPASS_PYTHON to its executable." >&2
  exit 2
fi
NODE="$(command -v node)"
PYTHON_VERSION="$("$PYTHON" -c 'import platform; print(platform.python_version())')"
if [[ "$PYTHON_VERSION" != "3.14.10" && "$PYTHON_VERSION" != "3.14.11" ]]; then
  echo "The macOS package requires Python 3.14.10 or 3.14.11 (got $PYTHON_VERSION)." >&2
  exit 2
fi
if [[ "$("$NODE" -p 'process.versions.node')" != "22.23.5" || "$("$NODE" -p 'process.versions.undici')" != "6.29.1" ]]; then
  echo "The macOS package requires Node 22.23.5 / Undici 6.29.1." >&2
  exit 2
fi

# Fail before expensive media/model builds when the selected SDK cannot compile
# the actual native sources. No placeholder Apple AI helper is substituted.
SDK_VERSION="$(xcrun --sdk macosx --show-sdk-version)"
XCODE_VERSION="$(xcodebuild -version | head -n 1)"
"$PYTHON" -c 'import sys; assert int(sys.argv[1].split(".")[0]) >= 26, "Select Xcode 26+ with the macOS 26+ SDK"' "$SDK_VERSION"
xcrun swiftc -typecheck -parse-as-library -target arm64-apple-macosx15.0 "$ROOT/macos/AppleModelHelper.swift"
xcrun swiftc -typecheck -parse-as-library -target arm64-apple-macosx15.0 "$ROOT/macos/MediaProbeHelper.swift"
xcrun swiftc -typecheck -parse-as-library -target arm64-apple-macosx15.0 "$ROOT/macos/TrackPreviewHelper.swift"
xcrun swiftc -typecheck -target arm64-apple-macosx15.0 -framework Security "$ROOT/macos/KeychainHelper.swift"

mkdir -p "$WORK" "$OUTPUT"
"$PYTHON" -B "$ROOT/scripts/audit_macos_sources.py" --node "$NODE" --output "$BUILD/source-audit.json"
"$PYTHON" -B "$ROOT/scripts/audit_source_contracts.py" --output "$BUILD/source-contract-audit.json"
rm -rf "$DIST" "$PACKAGE_RESOURCES" "$ENGINE"
mkdir -p "$DIST" "$PACKAGE_RESOURCES/ffmpeg" "$ENGINE/runtime/node" \
  "$ENGINE/Frameworks" "$ENGINE_MEDIA" "$ENGINE_EDITOR" "$OUTPUT"

"$PYTHON" -m pip install --disable-pip-version-check -r "$ROOT/requirements.txt"

pushd "$ROOT/core/editor_runtime" >/dev/null
npm ci --no-audit --no-fund
node src/ui/build.mjs
popd >/dev/null

# Package only after the current source and regression suites pass.
"$NODE" --test "$ROOT"/tests/*.test.mjs
PYTHONPATH="$ROOT:$ROOT/core/downloader_runtime${PYTHONPATH:+:$PYTHONPATH}" "$PYTHON" -B -m unittest discover -s "$ROOT/tests" -p 'test_*.py'

# Build the native Apple Silicon denoiser from a pinned upstream source tag and
# its committed Cargo.lock instead of downloading an unverified executable.
DFN_SOURCE="$WORK/DeepFilterNet"
if [[ ! -d "$DFN_SOURCE/.git" ]]; then
  git clone --depth 1 --branch v0.5.6 https://github.com/Rikorose/DeepFilterNet.git "$DFN_SOURCE"
fi
git -C "$DFN_SOURCE" fetch --depth 1 origin "$DEEPFILTERNET_COMMIT"
git -C "$DFN_SOURCE" checkout --detach "$DEEPFILTERNET_COMMIT"
if [[ "$(git -C "$DFN_SOURCE" rev-parse HEAD)" != "$DEEPFILTERNET_COMMIT" ]]; then
  echo "DeepFilterNet source revision does not match the pinned commit." >&2
  exit 1
fi
# The pinned upstream Cargo.lock has time 0.3.28, which fails type inference
# with the current Rust compiler. time 0.3.36+ fixes that build issue, while
# 0.3.47+ fixes the RFC 2822 parser stack-exhaustion advisory. Use 0.3.49,
# the first non-yanked follow-up after 0.3.48 was yanked for a compiler bug.
cargo update --manifest-path "$DFN_SOURCE/libDF/Cargo.toml" \
  -p time --precise 0.3.49
TIME_TREE="$(cargo tree --manifest-path "$DFN_SOURCE/libDF/Cargo.toml" \
  --features bin,tract,wav-utils,transforms --locked -i time --prefix none)"
printf '%s\n' "$TIME_TREE"
TIME_VERSION="$(printf '%s\n' "$TIME_TREE" | sed -n '1{s/^time v//;p;}')"
if [[ "$TIME_VERSION" != "0.3.49" ]]; then
  echo "DeepFilterNet resolved time $TIME_VERSION instead of pinned 0.3.49." >&2
  exit 1
fi
cargo build --locked --release --manifest-path "$DFN_SOURCE/libDF/Cargo.toml" \
  --bin deep-filter --features bin,tract,wav-utils,transforms
DEEP_FILTER="$DFN_SOURCE/target/release/deep-filter"
"$DEEP_FILTER" --version
bash "$ROOT/scripts/stage_whisper_macos.sh" "$ENGINE_MEDIA" "$WORK"
cp "$DEEP_FILTER" "$ENGINE_MEDIA/deep-filter"
cp "$DEEP_FILTER" "$PACKAGE_RESOURCES/deep-filter"
chmod 755 "$ENGINE_MEDIA/deep-filter" "$PACKAGE_RESOURCES/deep-filter"

# Obtain FFmpeg and its dynamic libraries from the same checksum-verified
# Shotcut macOS release used by the project's Windows media-runtime staging.
SHOTCUT_DMG="$WORK/shotcut-macos-$SHOTCUT_VERSION.dmg"
SHOTCUT_URL="https://github.com/mltframework/shotcut/releases/download/v$SHOTCUT_VERSION/shotcut-macos-$SHOTCUT_VERSION.dmg"
if [[ ! -f "$SHOTCUT_DMG" ]]; then
  curl --fail --location --retry 3 --output "$SHOTCUT_DMG" "$SHOTCUT_URL"
fi
echo "$SHOTCUT_SHA256  $SHOTCUT_DMG" | shasum -a 256 --check
MOUNT="$WORK/shotcut-mount"
mkdir -p "$MOUNT"
hdiutil attach -quiet -nobrowse -readonly -mountpoint "$MOUNT" "$SHOTCUT_DMG"
cleanup_mount() { hdiutil detach -quiet "$MOUNT" >/dev/null 2>&1 || true; }
trap cleanup_mount EXIT
SHOTCUT_APP="$(find "$MOUNT" -maxdepth 3 -type d -name 'Shotcut.app' -print -quit)"
if [[ -z "$SHOTCUT_APP" ]]; then
  echo "Pinned Shotcut DMG does not contain Shotcut.app." >&2
  exit 1
fi
FFMPEG_SOURCE="$(find -L "$SHOTCUT_APP/Contents" -type f -name ffmpeg -perm -111 -print -quit)"
FFPROBE_SOURCE="$(find -L "$SHOTCUT_APP/Contents" -type f -name ffprobe -perm -111 -print -quit)"
if [[ -z "$FFMPEG_SOURCE" || -z "$FFPROBE_SOURCE" ]]; then
  echo "Pinned Shotcut app is missing FFmpeg or FFprobe." >&2
  exit 1
fi
if [[ ! -d "$SHOTCUT_APP/Contents/Frameworks" ]]; then
  echo "Pinned Shotcut app is missing its Frameworks directory." >&2
  exit 1
fi
cp -R "$SHOTCUT_APP/Contents/Frameworks/." "$ENGINE/Frameworks/"
cp -R "$SHOTCUT_APP/Contents/Frameworks/." "$PACKAGE_RESOURCES/Frameworks/"
cp "$FFMPEG_SOURCE" "$ENGINE_MEDIA/ffmpeg"
cp "$FFPROBE_SOURCE" "$ENGINE_MEDIA/ffprobe"
cp "$FFMPEG_SOURCE" "$PACKAGE_RESOURCES/ffmpeg/ffmpeg"
cp "$FFPROBE_SOURCE" "$PACKAGE_RESOURCES/ffmpeg/ffprobe"
chmod 755 "$ENGINE_MEDIA/ffmpeg" "$ENGINE_MEDIA/ffprobe" \
  "$PACKAGE_RESOURCES/ffmpeg/ffmpeg" "$PACKAGE_RESOURCES/ffmpeg/ffprobe"
for binary in "$ENGINE_MEDIA/ffmpeg" "$ENGINE_MEDIA/ffprobe" \
              "$PACKAGE_RESOURCES/ffmpeg/ffmpeg" "$PACKAGE_RESOURCES/ffmpeg/ffprobe"; do
  if ! otool -l "$binary" | grep -Fq '@executable_path/../../../Frameworks'; then
    install_name_tool -add_rpath '@executable_path/../../../Frameworks' "$binary"
  fi
  if ! otool -l "$binary" | grep -Fq '@executable_path/../../../Resources/剪辑助手内核/Frameworks'; then
    install_name_tool -add_rpath '@executable_path/../../../Resources/剪辑助手内核/Frameworks' "$binary"
  fi
  # Changing load commands invalidates the original Mach-O signature.
  codesign --force --sign - "$binary"
done
"$PACKAGE_RESOURCES/ffmpeg/ffmpeg" -version | head -n 1
"$PACKAGE_RESOURCES/ffmpeg/ffprobe" -version | head -n 1

cp "$NODE" "$ENGINE/runtime/node/node"
chmod 755 "$ENGINE/runtime/node/node"
xcrun swiftc -target arm64-apple-macosx15.0 -O -framework Security -o "$ENGINE/runtime/keychain-helper" "$ROOT/macos/KeychainHelper.swift"
chmod 755 "$ENGINE/runtime/keychain-helper"
xcrun swiftc -parse-as-library -O -target arm64-apple-macosx15.0 "$ROOT/macos/AppleModelHelper.swift" -o "$ENGINE/runtime/apple-model-helper"
codesign -f -s - "$ENGINE/runtime/apple-model-helper"
xcrun swiftc -parse-as-library -O -target arm64-apple-macosx15.0 "$ROOT/macos/MediaProbeHelper.swift" -o "$ENGINE/runtime/media-probe-helper"
codesign -f -s - "$ENGINE/runtime/media-probe-helper"
xcrun swiftc -parse-as-library -O -target arm64-apple-macosx15.0 "$ROOT/macos/TrackPreviewHelper.swift" -o "$ENGINE/runtime/track-preview-helper"
xcrun swiftc -parse-as-library -O -target arm64-apple-macosx15.0 "$ROOT/macos/CaptionCompositeHelper.swift" -o "$ENGINE/runtime/caption-composite-helper"
codesign -f -s - "$ENGINE/runtime/caption-composite-helper"
codesign -f -s - "$ENGINE/runtime/track-preview-helper"

mkdir -p "$ENGINE_EDITOR/src"
rsync -a --exclude='credential-seed/' --exclude='user-seed/' "$ROOT/core/editor_runtime/src/" "$ENGINE_EDITOR/src/"
# Stage the two template layouts without contacts or local Canva history.
DOWNLOADER="$(mktemp -d "$WORK/downloader.XXXXXXXX")"
cp "$ROOT/core/downloader_runtime/"*.py "$DOWNLOADER/"
cp -R "$ROOT/core/downloader_runtime/fonts" "$DOWNLOADER/"
cp "$ROOT/macos/defaults/"*.json "$DOWNLOADER/"
mkdir -p "$ENGINE/Modules/剪辑助手/剪辑界面/assets"
cp -R "$ROOT/resources/editor-runtime/assets/." "$ENGINE/Modules/剪辑助手/剪辑界面/assets/"
mkdir -p "$ENGINE_EDITOR/vendor"
cp -R "$ROOT/core/editor_runtime/node_modules/node-pty" "$ENGINE_EDITOR/vendor/node-pty"
"$PYTHON" "$ROOT/scripts/stage_archive_dependencies.py" "$ROOT/core/editor_runtime" "$ENGINE_EDITOR/node_modules"
chmod 755 "$ENGINE_EDITOR/vendor/node-pty/prebuilds/darwin-arm64/spawn-helper"
(
  cd "$ENGINE_EDITOR"
  "$ENGINE/runtime/node/node" -e 'require("./vendor/node-pty").spawn("/usr/bin/true", []).onExit(({exitCode}) => process.exit(exitCode))'
)
# Shotcut omits drawtext and libass. Only use this binary for text jobs.
TEXT_BASE=https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1
curl -fsSL --retry 3 "$TEXT_BASE/ffmpeg-darwin-arm64" -o "$ENGINE_MEDIA/ffmpeg-text"
echo "a90e3db6a3fd35f6074b013f948b1aa45b31c6375489d39e572bea3f18336584  $ENGINE_MEDIA/ffmpeg-text" | shasum -a 256 --check
curl -fsSL --retry 3 "$TEXT_BASE/darwin-arm64.LICENSE" -o "$ENGINE_MEDIA/ffmpeg.LICENSE"
chmod 755 "$ENGINE_MEDIA/ffmpeg-text"
codesign -f -s - "$ENGINE_MEDIA/ffmpeg-text"
"$ENGINE_MEDIA/ffmpeg-text" -hide_banner -filters > "$WORK/text-filters"
grep -q ' drawtext ' "$WORK/text-filters"
grep -q ' ass ' "$WORK/text-filters"
mkdir -p "$ENGINE_EDITOR/node_modules/@fluidinference"
cp -R "$ROOT/core/editor_runtime/vendor/fluidvad" "$ENGINE_EDITOR/node_modules/@fluidinference/"
(
  cd "$ENGINE_EDITOR"
  "$ENGINE/runtime/node/node" --input-type=module -e '
    import "./src/speech-vad.mjs";
    import {createVad} from "@fluidinference/fluidvad";
    await createVad();
  '
)
cp "$ROOT/README.md" "$ENGINE/README.md"
cp "$DFN_SOURCE/LICENSE" "$ENGINE/LICENSE-DeepFilterNet.txt"
cp "$DFN_SOURCE/LICENSE-MIT" "$ENGINE/LICENSE-DeepFilterNet-MIT.txt"
cp "$DFN_SOURCE/LICENSE-APACHE" "$ENGINE/LICENSE-DeepFilterNet-APACHE.txt"
mkdir -p "$PACKAGE_RESOURCES/matting_models"
for model in "$ROOT/resources/matting_models"/*.onnx "$ROOT/resources/matting_models"/*LICENSE* "$ROOT/resources/matting_models"/*ATTRIBUTION*; do
  [[ -f "$model" ]] && cp "$model" "$PACKAGE_RESOURCES/matting_models/"
done
cp "$ROOT/resources/editor-runtime/assets/models/std.rnnn" "$PACKAGE_RESOURCES/std.rnnn"
cp "$ROOT/resources/editor-runtime/assets/models/face_landmarker.task" "$PACKAGE_RESOURCES/face_landmarker.task"
cp "$ROOT/resources/ffmpeg/LICENSE.txt" "$PACKAGE_RESOURCES/ffmpeg/LICENSE.txt"

export CLIPASSIST_MEDIA_ROOT="$ENGINE_MEDIA"
export PYTHONPATH="$ROOT${PYTHONPATH:+:$PYTHONPATH}"
if [[ "${CLIPASS_SKIP_AUTOMATED_CHECKS:-0}" != "1" ]]; then
  "$PYTHON" -m unittest discover -s "$ROOT/tests"
  node --test "$ROOT/tests"/*.test.mjs
  node --check "$ENGINE_EDITOR/src/main.mjs"
  "$PYTHON" -m py_compile "$ROOT/core/embedded_editor_macos.py" "$ROOT/core/ui.py" \
    "$ROOT/core/media_runtime.py" "$ROOT/core/denoise.py" \
    "$ROOT/core/downloader_runtime/template_translation.py"
  "$PYTHON" "$ROOT/core/preflight_media.py"
else
  echo "Automated tests and media preflight skipped."
fi

# Build an app icon without changing the tracked source assets.
ICONSET="$WORK/ClipAssistant.iconset"
mkdir -p "$ICONSET"
sips -z 16 16 "$ROOT/assets/剪辑助手图标-1024.png" --out "$ICONSET/icon_16x16.png" >/dev/null
sips -z 32 32 "$ROOT/assets/剪辑助手图标-1024.png" --out "$ICONSET/icon_16x16@2x.png" >/dev/null
sips -z 32 32 "$ROOT/assets/剪辑助手图标-1024.png" --out "$ICONSET/icon_32x32.png" >/dev/null
sips -z 64 64 "$ROOT/assets/剪辑助手图标-1024.png" --out "$ICONSET/icon_32x32@2x.png" >/dev/null
sips -z 128 128 "$ROOT/assets/剪辑助手图标-1024.png" --out "$ICONSET/icon_128x128.png" >/dev/null
sips -z 256 256 "$ROOT/assets/剪辑助手图标-1024.png" --out "$ICONSET/icon_128x128@2x.png" >/dev/null
sips -z 256 256 "$ROOT/assets/剪辑助手图标-1024.png" --out "$ICONSET/icon_256x256.png" >/dev/null
sips -z 512 512 "$ROOT/assets/剪辑助手图标-1024.png" --out "$ICONSET/icon_256x256@2x.png" >/dev/null
sips -z 512 512 "$ROOT/assets/剪辑助手图标-1024.png" --out "$ICONSET/icon_512x512.png" >/dev/null
sips -z 1024 1024 "$ROOT/assets/剪辑助手图标-1024.png" --out "$ICONSET/icon_512x512@2x.png" >/dev/null
iconutil -c icns "$ICONSET" -o "$WORK/ClipAssistant.icns"

"$PYTHON" "$ROOT/scripts/pyinstaller_macos.py" --noconfirm --clean --onedir --windowed \
  --name '剪辑助手' --icon "$WORK/ClipAssistant.icns" \
  --osx-bundle-identifier org.clipassistant.desktop \
  --collect-all tkinterdnd2 --collect-all yt_dlp --collect-all gdown \
  --collect-all requests --collect-all urllib3 --collect-all certifi \
  --collect-all phonenumbers --collect-all onnxruntime \
  --hidden-import AppKit --hidden-import Foundation --hidden-import WebKit --hidden-import objc \
  --hidden-import PIL.ImageGrab --hidden-import PIL.ImageTk \
  --hidden-import core.rotoscope \
  --add-data "$PACKAGE_RESOURCES:resources" \
  --add-data "$ROOT/assets:assets" \
  --add-data "$DOWNLOADER:core/downloader_runtime" \
  --distpath "$DIST" --workpath "$WORK/pyinstaller" \
  "$ROOT/剪辑助手.pyw"

APP="$DIST/剪辑助手.app"
if [[ ! -d "$APP" ]]; then
  echo "PyInstaller did not produce the macOS application bundle." >&2
  exit 1
fi
"$PYTHON" "$ROOT/scripts/prune_macos_runtime.py" "$APP"
"$PYTHON" "$ROOT/scripts/audit_macos_binary_types.py" "$APP/Contents" --output "$BUILD/binary-audit.json"
plutil -replace LSMinimumSystemVersion -string 15.0 "$APP/Contents/Info.plist"
plutil -replace CFBundleShortVersionString -string "$MACOS_VERSION" "$APP/Contents/Info.plist"
plutil -replace CFBundleVersion -string "${TIMESTAMP:0:4}.${TIMESTAMP:4:2}.${TIMESTAMP:6:2}" "$APP/Contents/Info.plist"
cp -R "$ENGINE" "$APP/Contents/Resources/剪辑助手内核"
cp "$ROOT/README.md" "$APP/Contents/Resources/README.md"
plutil -replace ClipAssistantRevision -string "$SOURCE_COMMIT" "$APP/Contents/Info.plist"
"$PYTHON" "$ROOT/scripts/macos_source_manifest.py" stage --app "$APP" --node "$NODE"
"$PYTHON" "$ROOT/scripts/test_macos_staged_sources.py" --app "$APP" --node "$NODE"
WHISPER_BUNDLED_MODELS='["tiny", "turbo-q5", "large-v3-q5"]'
if [[ -f "$ENGINE_MEDIA/whisper-cli/ggml-ayira-large-v2-ht-q8_0.bin" ]]; then
  WHISPER_BUNDLED_MODELS='["tiny", "turbo-q5", "large-v3-q5", "ayira-ht-q8"]'
fi
cat > "$APP/Contents/Resources/版本清单.json" <<EOF
{
  "version": "ClipAssistant-macos-$MACOS_VERSION",
  "sourceCommit": "$SOURCE_COMMIT",
  "sourceRevisionType": "$(if [[ "$SOURCE_COMMIT" == "uncommitted-source" ]]; then printf 'workspace-snapshot'; else printf 'git-commit'; fi)",
  "sourceProfile": "macos-original-playback",
  "sourceManifest": "source-manifest.json",
  "createdAtPacificAuckland": "$(TZ=Pacific/Auckland date '+%Y-%m-%d %H:%M:%S %z')",
  "architecture": "arm64",
  "xcode": "$XCODE_VERSION",
  "macOSSDK": "$SDK_VERSION",
  "python": "$PYTHON_VERSION",
  "node": "v22.23.5",
  "undici": "6.29.1",
  "shotcutMediaRuntime": "$SHOTCUT_VERSION",
  "deepFilterNet": "0.5.6",
  "whisperCpp": "1.9.2",
  "whisperMetal": true,
  "whisperBundledModels": $WHISPER_BUNDLED_MODELS,
  "userDataIncluded": false,
  "credentialSeedIncluded": false,
  "signature": "ad-hoc; not notarized"
}
EOF

# Ad-hoc signing protects bundle integrity but is not Developer ID signing or
# notarization. A public release must disclose this until signing credentials
# are configured for the project.
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"
"$PYTHON" "$ROOT/scripts/macos_source_manifest.py" verify --app "$APP"
cp "$APP/Contents/Resources/source-manifest.json" "$OUTPUT/source-manifest-$TIMESTAMP.json"

# Resources are sealed as data, so bundle verification alone misses invalid
# signatures on the embedded editor's executables.
for component in runtime/node/node runtime/keychain-helper runtime/track-preview-helper runtime/caption-composite-helper Modules/剪辑助手/media/{whisper-cli/whisper-cli,deep-filter,ffmpeg-text}; do
  codesign --verify --strict "$APP/Contents/Resources/剪辑助手内核/$component"
done
for tool in ffmpeg ffprobe; do
  binary="$APP/Contents/Resources/剪辑助手内核/Modules/剪辑助手/media/$tool"
  codesign --verify --strict "$binary"
  "$binary" -version >/dev/null
done

SMOKE_ROOT="$(mktemp -d "$WORK/source-build-smoke.XXXXXXXX")"
LOCALAPPDATA="$SMOKE_ROOT" VIDEO_DOWNLOADER_DATA_DIR="$SMOKE_ROOT/downloader" \
  CLIPASSIST_STORAGE_ROOT="$SMOKE_ROOT/data" CLIPASSIST_SUPPORT_ROOT="$SMOKE_ROOT/support" \
  "$APP/Contents/MacOS/剪辑助手" --self-test "$SMOKE_ROOT/self-test.txt"
grep -q '^PASS:' "$SMOKE_ROOT/self-test.txt"
cp "$SMOKE_ROOT/self-test.txt" "$OUTPUT/source-build-self-test-$TIMESTAMP.txt"

python_version="$($PYTHON --version 2>&1)"
node_version="$("$APP/Contents/Resources/剪辑助手内核/runtime/node/node" --version)"
undici_version="$("$APP/Contents/Resources/剪辑助手内核/runtime/node/node" -p 'process.versions.undici')"
[[ "$python_version" == "Python $PYTHON_VERSION" ]]
[[ "$node_version" == "v22.23.5" ]]
[[ "$undici_version" == "6.29.1" ]]

ZIP="$OUTPUT/ClipAssistant-macos-$TIMESTAMP.zip"
DMG="$OUTPUT/ClipAssistant-macos-$TIMESTAMP.dmg"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$ZIP"
hdiutil create -quiet -volname '剪辑助手' -srcfolder "$APP" -ov -format UDZO "$DMG"
ZIP_SHA256="$(shasum -a 256 "$ZIP" | awk '{print $1}')"
DMG_SHA256="$(shasum -a 256 "$DMG" | awk '{print $1}')"
printf '%s  %s\n' "$ZIP_SHA256" "$(basename "$ZIP")" > "$ZIP.sha256"
printf '%s  %s\n' "$DMG_SHA256" "$(basename "$DMG")" > "$DMG.sha256"
printf 'App bundle: %s\nZIP: %s\nDMG: %s\n' "$APP" "$ZIP" "$DMG"
shasum -a 256 "$ZIP" "$DMG"
