#!/usr/bin/env bash
set -euo pipefail

vendor="$(cd "$(dirname "$0")" && pwd)"
commit="8b2799917734f52c9293a489e08982ca5b0187e9"
build="$(mktemp -d)"
trap 'rm -rf "$build"' EXIT

if [ "$#" -gt 0 ]; then
  source_repo="$1"
else
  source_repo="$build/source"
  git init -q "$source_repo"
  git -C "$source_repo" fetch -q --depth=1 https://github.com/amunozdev/voiceorbs.git "$commit"
fi

for file in \
  orbe/siri-sheet/siri-sheet.tsx \
  orbe/aura-field/aura-field.tsx \
  orbe/particles-orb/particles-orb.tsx \
  orbe/galaxy-orb/galaxy-orb.tsx \
  orbe/grain-orb/grain-orb.tsx \
  lib/orb-color.ts lib/orb-state.ts lib/use-in-view.ts lib/use-orb-animator.ts \
  lib/use-reduced-motion.ts lib/use-webgl-support.ts
do
  mkdir -p "$build/upstream/$(dirname "$file")"
  git -C "$source_repo" show "$commit:src/registry/$file" > "$build/upstream/$file"
done

# Paper Shaders requires WebGL 2. Use the original CSS fallback on WebGL 1.
grain="$build/upstream/orbe/grain-orb/grain-orb.tsx"
sed 's|../../lib/use-webgl-support|../../lib/use-webgl2-support|' "$grain" > "$grain.tmp"
mv "$grain.tmp" "$grain"
cp "$vendor/use-webgl2-support.ts" "$build/upstream/lib/"

cp "$vendor/entry.ts" "$build/"
cd "$build"
npm install --ignore-scripts --no-audit --no-fund --no-save --package-lock=false \
  react@19.2.4 react-dom@19.2.4 scheduler@0.27.0 esbuild@0.25.12 \
  @paper-design/shaders@0.0.77 @paper-design/shaders-react@0.0.77

./node_modules/.bin/esbuild entry.ts --bundle --format=esm --jsx=automatic --minify \
  --define:process.env.NODE_ENV='"production"' --legal-comments=inline \
  --banner:js='// VoiceOrbs by Alexis Munoz (MIT), with Paper Shaders (Apache-2.0). See the accompanying licenses and notices.' \
  --outfile=voiceorbs.js

git -C "$source_repo" show "$commit:LICENSE" > "$vendor/LICENSE-voiceorbs.txt"
cp node_modules/react/LICENSE "$vendor/LICENSE-react.txt"
cmp node_modules/react/LICENSE node_modules/react-dom/LICENSE
cmp node_modules/react/LICENSE node_modules/scheduler/LICENSE
cmp node_modules/@paper-design/shaders/LICENSE node_modules/@paper-design/shaders-react/LICENSE
cmp node_modules/@paper-design/shaders/NOTICE node_modules/@paper-design/shaders-react/NOTICE
cp node_modules/@paper-design/shaders/LICENSE "$vendor/LICENSE-paper-shaders.txt"
cp node_modules/@paper-design/shaders/NOTICE "$vendor/NOTICE-paper-shaders.txt"
cp voiceorbs.js "$vendor/voiceorbs.js"
