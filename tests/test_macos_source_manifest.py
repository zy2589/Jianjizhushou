import hashlib,importlib.util,json,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('mac_source_manifest',ROOT/'scripts/macos_source_manifest.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class MacSourceManifestTests(unittest.TestCase):
    def test_mac_variant_is_explicit_and_host_aliases_come_from_canonical_sources(self):
        p=m.source_plan()
        self.assertEqual(p[str(m.EDITOR/'main.mjs')],'macos/editor-runtime/main.mjs')
        self.assertEqual(p[str(m.DOWNLOADER/'mac_host.py')],'core/embedded_editor_macos.py')
        self.assertEqual(p[str(m.DOWNLOADER/'mac_denoise.py')],'core/denoise.py')
        self.assertFalse(any({'credential-seed','user-seed','.DS_Store'}.intersection(Path(x).parts) for x in p))
        self.assertNotIn('/Applications',Path(m.__file__).read_text().split('"""',2)[-1])
    def fixture(self):
        temp=tempfile.TemporaryDirectory();self.addCleanup(temp.cleanup);root=Path(temp.name)/'repo';app=Path(temp.name)/'app';(root/'core/editor_runtime/src').mkdir(parents=True);(root/'core/downloader_runtime').mkdir();(root/'macos/editor-runtime').mkdir(parents=True)
        (root/'core/editor_runtime/src/security.mjs').write_text('safe');(root/'core/denoise.py').write_text('# noise');(root/'core/embedded_editor_macos.py').write_text('# host')
        records={}
        for target,source in m.source_plan(root).items():
            p=app/target;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes((root/source).read_bytes());records[target]={'source':source,'sha256':m.sha(p)}
        (app/m.DOWNLOADER).mkdir(exist_ok=True,parents=True);(app/m.MANIFEST).write_text(json.dumps({'files':records}))
        return root,app
    def test_exact_staged_sources_pass(self):
        root,app=self.fixture();m.verify(app,root)
    def test_bundle_tampering_blocks_release(self):
        root,app=self.fixture();(app/m.EDITOR/'security.mjs').write_text('tampered')
        with self.assertRaisesRegex(ValueError,'Bundle source mismatch'):m.verify(app,root)
    def test_repository_drift_blocks_release(self):
        root,app=self.fixture();(root/'core/editor_runtime/src/security.mjs').write_text('changed')
        with self.assertRaisesRegex(ValueError,'Repository source mismatch'):m.verify(app,root)
    def test_extra_bundled_source_blocks_release(self):
        root,app=self.fixture();(app/m.DOWNLOADER/'untracked.py').write_text('# forbidden')
        with self.assertRaisesRegex(ValueError,'Unregistered source'):m.verify(app,root)
if __name__=='__main__':unittest.main()
