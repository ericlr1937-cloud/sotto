#!/bin/bash
set -euo pipefail

source_dir=$(cd "$(dirname "$0")" && pwd)
workspace=$(cd "$source_dir/.." && pwd)
output_dir="${SOTTO_BUILD_OUTPUT:-$workspace/dist}"
destination="$output_dir/Sotto Quick AI.app"
python=$(command -v python3)
bun=$(command -v bun || true)
if [[ -z "$bun" ]]; then
    bun="$HOME/.bun/bin/bun"
fi
if [[ ! -x "$bun" || ! -d "$workspace/pi-assistant/node_modules" ]]; then
    printf '%s\n' 'Install Bun and run npm --prefix pi-assistant ci before building Sotto.' >&2
    exit 1
fi
sdk=$(xcrun --sdk macosx --show-sdk-path)

mkdir -p "$output_dir"
stage=$(mktemp -d "$output_dir/.sotto-quick-ai.XXXXXXXX")
backup="$stage/Previous.app"
cleanup() {
    if [[ -d "$backup" && ! -e "$destination" ]]; then
        mv "$backup" "$destination"
    fi
    rm -rf "$stage"
}
trap cleanup EXIT

contents="$stage/Sotto Quick AI.app/Contents"
resources="$contents/Resources"
runtime="$resources/Workspace"
mkdir -p "$contents/MacOS" "$runtime/pi-assistant"
cp "$source_dir/Info.plist" "$contents/Info.plist"
cp "$workspace/LICENSE" "$resources/LICENSE"
"$python" "$source_dir/build_app_icon.py" "$workspace/web/workspace/brand.svg" "$stage" "$resources/Sotto.icns"
cp "$workspace"/*.py "$runtime/"
rsync -a --exclude='.*' --exclude='__pycache__' "$workspace/web/" "$runtime/web/"
rsync -a --exclude='.*' "$workspace/browser-extension/" "$resources/Browser Extension/"
cp -R "$workspace/third-party/pi" "$runtime/pi-assistant/notices"
"$python" -m pip install --disable-pip-version-check --no-compile --no-deps \
    --target "$runtime" -r "$workspace/requirements-assistant.txt"
"$bun" build "$workspace/pi-assistant/chat.mjs" --target=node --format=esm --minify \
    --outfile "$runtime/pi-assistant/chat.bundle.mjs"

xcrun clang -isysroot "$sdk" -mmacosx-version-min=13.0 -fobjc-arc \
    -c "$source_dir/HandyMicrophone.m" -o "$stage/HandyMicrophone.o"
xcrun swiftc -parse-as-library -swift-version 5 -O -sdk "$sdk" \
    -target "$(uname -m)-apple-macosx13.0" \
    -import-objc-header "$source_dir/HandyMicrophone.h" \
    -framework AppKit -framework Carbon -framework WebKit -framework CoreAudio -framework AVFoundation \
    "$source_dir/QuickAI.swift" "$source_dir/CaptureBridge.swift" "$source_dir/DesktopOrb.swift" \
    "$source_dir/WorkspaceWindow.swift" "$source_dir/HandyVoiceMeter.swift" "$source_dir/VoiceShortcut.swift" \
    "$stage/HandyMicrophone.o" \
    -o "$contents/MacOS/SottoQuickAI"

"$python" - "$workspace" "$runtime" <<'PY'
from pathlib import Path
from shutil import copyfile
import sys

workspace, runtime = map(Path, sys.argv[1:3])
modules = workspace / "pi-assistant" / "node_modules"
licenses = runtime / "pi-assistant" / "licenses"
for source in modules.rglob("*"):
    if source.is_file() and source.name.lower().startswith(("license", "licence", "notice", "copying")):
        dest = licenses / source.relative_to(modules)
        dest.parent.mkdir(parents=True, exist_ok=True)
        copyfile(source, dest)
PY

/usr/bin/codesign --sign - "$stage/Sotto Quick AI.app"
/usr/bin/codesign --verify --strict "$stage/Sotto Quick AI.app"

if [[ -e "$destination" ]]; then
    identifier=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$destination/Contents/Info.plist" 2>/dev/null || true)
    if [[ "$identifier" != com.sotto.quick-ai ]]; then
        printf 'Output already exists at %s\n' "$destination" >&2
        exit 1
    fi
    mv "$destination" "$backup"
fi
mv "$stage/Sotto Quick AI.app" "$destination"
printf '%s\n' "$destination"
