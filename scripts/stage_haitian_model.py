"""Stage a locally converted, verified Haitian Whisper checkpoint for macOS."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil

MODEL_FILE = 'ggml-ayira-large-v2-ht-q8_0.bin'
SOURCE_REPO = 'predika-org/ayira-large-v2-2'
SOURCE_REVISION = 'b7033a0d1de5b3dc5179a3635e27a90c50cacd43'
DEFAULT_CACHE = Path(__file__).resolve().parents[1] / '.build/model-cache/haitian-whisper'


def stage(source, destination, required=False):
    manifest_path = source / 'ayira-model-manifest.json'
    if not manifest_path.is_file():
        if required:
            raise ValueError('海地语专用模型缓存缺失，已停止构建；不会用普通模型冒充。')
        return {'staged': False, 'reason': 'optional-model-not-present'}
    record = json.loads(manifest_path.read_text())
    if (record.get('repo') != SOURCE_REPO or record.get('revision') != SOURCE_REVISION
            or record.get('file') != MODEL_FILE or record.get('quantization') != 'q8_0'
            or record.get('mergedWithOtherModels') is not False):
        raise ValueError('海地语专用模型来源清单不匹配，已停止构建。')
    model = source / MODEL_FILE
    size = model.stat().st_size
    digest = hashlib.sha256()
    with model.open('rb') as stream:
        if stream.read(4) != b'lmgg':
            raise ValueError('海地语模型格式不正确。')
        stream.seek(0)
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    if size < 1_400_000_000 or size != record.get('bytes') or digest.hexdigest() != record.get('sha256'):
        raise ValueError('海地语专用模型校验失败，已停止构建。')
    destination.mkdir(parents=True, exist_ok=True)
    temporary = destination / (MODEL_FILE + '.staging')
    try:
        shutil.copyfile(model, temporary)
        temporary.replace(destination / MODEL_FILE)
    finally:
        temporary.unlink(missing_ok=True)
    shutil.copyfile(manifest_path, destination / manifest_path.name)
    shutil.copyfile(Path(__file__).resolve().parents[1] / 'macos/licenses/Apache-2.0.txt',
                    destination / 'AYIRA_LICENSE_APACHE_2.0.txt')
    (destination / 'AYIRA_MODEL_NOTICE.md').write_text(
        '# Haitian-specific Whisper checkpoint\n\n'
        'Source: https://huggingface.co/' + SOURCE_REPO + '\n\n'
        'Revision: ' + SOURCE_REVISION + '\n\n'
        'Model card license: Apache-2.0. Local conversion to GGML Q8_0.\n'
        'No merging with the existing Whisper or Qwen checkpoints.\n', encoding='utf-8')
    return {'staged': True, 'file': MODEL_FILE, 'sha256': digest.hexdigest(), 'bytes': size}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, default=DEFAULT_CACHE)
    parser.add_argument('--destination', type=Path, required=True)
    parser.add_argument('--required', action='store_true')
    args = parser.parse_args()
    print(json.dumps(stage(args.source, args.destination, args.required), ensure_ascii=False))
