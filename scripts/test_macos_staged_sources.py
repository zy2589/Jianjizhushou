"""Behavioral regressions import the exact staged Mac files, not the common variant."""
from pathlib import Path
import argparse,subprocess,tempfile
from macos_source_manifest import EDITOR,verify,ROOT
TESTS=('security','archive-limits','backup-restore-integration','edited-layer-playback','editor-av','live-trim-preview',
       'preview-audio-routing','timeline-trim-modes','timeline-source-rate','timeline-track-layout',
       'caption-fragments','manuscript-boundaries','active-project-result',
       'batch-dispatch-preview-end','one-click-edit','source-review-safety',
       'manuscript-homophones','project-cache-cleanup','trilingual-caption-system')
def run(app,node,root=ROOT):
    verify(app,root)
    with tempfile.TemporaryDirectory(prefix='mac-staged-tests-')as folder:
        tests=[]
        for name in TESTS:
            p=Path(folder)/(name+'.test.mjs')
            text=(root/'tests'/p.name).read_text()
            text=text.replace('../core/editor_runtime/src/',(Path(app)/EDITOR).resolve().as_uri()+'/')
            text=text.replace('../core/editor_runtime/node_modules/',(root/'core/editor_runtime/node_modules').resolve().as_uri()+'/')
            text=text.replace('../core/editor_runtime/package.json',(Path(app)/EDITOR.parent/'package.json').resolve().as_uri())
            p.write_text(text);tests.append(str(p))
        subprocess.run([str(node),'--test',*tests],check=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--app',required=True,type=Path);p.add_argument('--node',required=True,type=Path);a=p.parse_args();run(a.app,a.node)
