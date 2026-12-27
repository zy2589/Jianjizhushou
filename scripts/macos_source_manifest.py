"""Stage the declared Mac source variant and seal its provenance before signing.

Never reads /Applications, previous builds, user data or local template state.
"""
from pathlib import Path
import argparse,hashlib,json,os,shutil,subprocess
ROOT=Path(__file__).resolve().parents[1]
EDITOR=Path('Contents/Resources/剪辑助手内核/Modules/剪辑助手/剪辑界面/src')
DOWNLOADER=Path('Contents/Resources/core/downloader_runtime')
MANIFEST=Path('Contents/Resources/source-manifest.json')
EXCLUDED={'.DS_Store','__pycache__','credential-seed','user-seed'}
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def source_plan(root=ROOT):
    result={}
    for p in (root/'core/editor_runtime/src').rglob('*'):
        if p.is_file() and not EXCLUDED.intersection(p.relative_to(root).parts) and p.name!='ui.html':
            result[str(EDITOR/p.relative_to(root/'core/editor_runtime/src'))]=str(p.relative_to(root))
    overlay=root/'macos/editor-runtime'
    for p in overlay.rglob('*'):
        if p.is_file() and not EXCLUDED.intersection(p.parts):result[str(EDITOR/p.relative_to(overlay))]=str(p.relative_to(root))
    for p in (root/'core').glob('*.py'):result[str(Path('Contents/Resources/core')/p.name)]=str(p.relative_to(root))
    for p in (root/'core/downloader_runtime').glob('*.py'):result[str(DOWNLOADER/p.name)]=str(p.relative_to(root))
    for p in (root/'macos/defaults').glob('*.json'):result[str(DOWNLOADER/p.name)]=str(p.relative_to(root))
    for p in (root/'core/downloader_runtime/fonts').rglob('*'):
        if p.is_file() and not EXCLUDED.intersection(p.parts):
            result[str(DOWNLOADER/'fonts'/p.relative_to(root/'core/downloader_runtime/fonts'))]=str(p.relative_to(root))
    result[str(DOWNLOADER/'mac_host.py')]='core/embedded_editor_macos.py'
    result[str(DOWNLOADER/'mac_denoise.py')]='core/denoise.py'
    return result

def stage(app,node,root=ROOT):
    app=Path(app);plan=source_plan(root)
    editor=app/EDITOR
    if editor.is_symlink():raise ValueError('Source stage must not be a symlink')
    if editor.exists():shutil.rmtree(editor)
    for target,source in plan.items():
        out=app/target;out.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(root/source,out)
    env=dict(os.environ,CLIPASSIST_SOURCE_ROOT=str(root))
    subprocess.run([str(node),str(editor/'ui/build.mjs')],check=True,env=env,capture_output=True,text=True)
    try:commit=subprocess.check_output(['git','--git-dir='+str(root/'可清理数据/Git历史/.git'),'--work-tree='+str(root),'rev-parse','HEAD'],stderr=subprocess.DEVNULL,text=True).strip()
    except (subprocess.CalledProcessError,FileNotFoundError):
        try:commit=subprocess.check_output(['git','-C',str(root),'rev-parse','HEAD'],stderr=subprocess.DEVNULL,text=True).strip()
        except (subprocess.CalledProcessError,FileNotFoundError):commit='uncommitted-source'
    records={target:{'source':source,'sha256':sha(root/source)}for target,source in plan.items()}
    records[str(EDITOR/'ui.html')]={'generatedBy':'core/editor_runtime/src/ui/build.mjs','sha256':sha(editor/'ui.html')}
    inputs=[p for base in ('scripts','macos','configs')for p in (root/base).rglob('*')
            if p.is_file() and p.suffix in {'.py','.sh','.swift','.json','.yml'}
            and not EXCLUDED.intersection(p.parts) and 'templates' not in p.parts]
    inputs += [root/'requirements.txt',root/'core/editor_runtime/package.json',root/'core/editor_runtime/package-lock.json']
    data={'schemaVersion':1,'sourceCommit':commit,'macPlaybackBaseline':'0.1.20-installed-original-mode',
          'files':records,'buildInputs':{str(p.relative_to(root)):sha(p)for p in inputs}}

    models=root/'resources/skin-retouch'
    if models.exists():
        data['runtimeModels']={str(p.relative_to(root)):sha(p) for p in models.iterdir()
                               if p.is_file() and p.name not in EXCLUDED}
    (app/MANIFEST).write_text(json.dumps(data,ensure_ascii=False,indent=2))
    verify(app,root)
    return data

def verify(app,root=ROOT):
    app=Path(app);data=json.loads((app/MANIFEST).read_text());expected=source_plan(root)
    declared={name:record['source']for name,record in data['files'].items()if 'source'in record}
    if declared!=expected:raise ValueError('Source manifest file selection differs from repository')
    for name,digest in data.get('buildInputs',{}).items():
        if sha(root/name)!=digest:raise ValueError('Build input changed: '+name)
    for name,digest in data.get('runtimeModels',{}).items():
        if sha(root/name)!=digest or sha(app/'Contents/Resources'/name)!=digest:
            raise ValueError('Portrait model mismatch: '+name)
    for name,record in data['files'].items():
        if sha(app/name)!=record['sha256']:raise ValueError('Bundle source mismatch: '+name)
        if 'source'in record and sha(root/record['source'])!=record['sha256']:raise ValueError('Repository source mismatch: '+name)
    for base in (app/EDITOR,app/DOWNLOADER,app/'Contents/Resources/core'):
        iterator=base.rglob('*')if base in (app/EDITOR,app/DOWNLOADER) else base.glob('*.py')
        for p in iterator:
            if p.is_file() and not {'.DS_Store','__pycache__'}.intersection(p.relative_to(app).parts) and str(p.relative_to(app))not in data['files']:raise ValueError('Unregistered source: '+str(p))
    return data
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('mode',choices=['stage','verify']);p.add_argument('--app',type=Path,required=True);p.add_argument('--node',type=Path);a=p.parse_args()
    d=stage(a.app,a.node)if a.mode=='stage'else verify(a.app)
    print(json.dumps({'sourceCommit':d['sourceCommit'],'files':len(d['files']),'verified':True}))
