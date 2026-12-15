import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/stage_haitian_model.py'
spec = importlib.util.spec_from_file_location('haitian_staging', SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class HaitianModelStagingTests(unittest.TestCase):
    def test_missing_optional_model_is_not_advertised_as_installed(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            self.assertFalse(module.stage(root / 'absent', root / 'output')['staged'])
            with self.assertRaisesRegex(ValueError, '缺失'):
                module.stage(root / 'absent', root / 'output', required=True)
            self.assertFalse((root / 'output').exists())

    def test_wrong_model_provenance_stops_before_staging(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'ayira-model-manifest.json').write_text(json.dumps({'repo': 'other/model'}))
            with self.assertRaisesRegex(ValueError, '来源清单不匹配'):
                module.stage(root, root / 'output', required=True)
            self.assertFalse((root / 'output').exists())

    def test_truncated_model_is_rejected_without_replacing_existing_output(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            model = root / module.MODEL_FILE
            model.write_bytes(b'lmgg')
            record = {'repo': module.SOURCE_REPO, 'revision': module.SOURCE_REVISION,
                      'file': module.MODEL_FILE, 'quantization': 'q8_0', 'mergedWithOtherModels': False,
                      'bytes': 4, 'sha256': hashlib.sha256(model.read_bytes()).hexdigest()}
            (root / 'ayira-model-manifest.json').write_text(json.dumps(record))
            output = root / 'output'
            output.mkdir()
            (output / module.MODEL_FILE).write_bytes(b'previous-model')
            with self.assertRaisesRegex(ValueError, '校验失败'):
                module.stage(root, output, required=True)
            self.assertEqual((output / module.MODEL_FILE).read_bytes(), b'previous-model')


if __name__ == '__main__':
    unittest.main()
