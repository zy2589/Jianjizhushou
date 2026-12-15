#!/usr/bin/env bash
set -euo pipefail
out="$1/whisper-cli"
work="$2/whisper"
mkdir -p "$out" "$work"
curl -fsSL --retry 3 https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/refs/tags/v1.9.2 -o "$work/source.tgz"
echo "a6abd064fcca8b85e794d205abf328c522e9451db43a3eadc178b883b7d0e9cd  $work/source.tgz" | shasum -a 256 -c -
tar -xzf "$work/source.tgz" -C "$work"
cmake -S "$work/whisper.cpp-1.9.2" -B "$work/build" -DCMAKE_OSX_DEPLOYMENT_TARGET=12.0 -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON -DWHISPER_BUILD_TESTS=OFF -DWHISPER_CURL=OFF -DCMAKE_BUILD_TYPE=Release
cmake --build "$work/build" --target whisper-cli -j 5
cp "$work/build/bin/whisper-cli" "$work/whisper.cpp-1.9.2/LICENSE" "$out/"
download_model() {
  local name="$1" revision="$2" digest="$3"
  local cached="${CLIPASSIST_WHISPER_MODEL_CACHE:-}/$name"
  if [[ -n "${CLIPASSIST_WHISPER_MODEL_CACHE:-}" && -f "$cached" ]]; then
    cp "$cached" "$out/$name.download"
  else
    curl -fsSL --retry 3 "https://huggingface.co/ggerganov/whisper.cpp/resolve/$revision/$name" -o "$out/$name.download"
  fi
  echo "$digest  $out/$name.download" | shasum -a 256 -c -
  mv "$out/$name.download" "$out/$name"
}
download_model ggml-tiny.bin main be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21
download_model ggml-large-v3-turbo-q5_0.bin 98aa99a 394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2
download_model ggml-large-v3-q5_0.bin c521a4b02f422512d734391fdf08bb08c0862f68 d75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1
python3 "$(dirname "$0")/stage_haitian_model.py" --destination "$out"
curl -fsSL --retry 3 https://raw.githubusercontent.com/openai/whisper/main/LICENSE -o "$out/model.LICENSE"
codesign -f -s - "$out/whisper-cli"
