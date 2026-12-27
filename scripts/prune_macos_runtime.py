"""Remove foreign native payloads from a staged Mac application."""
from pathlib import Path
import shutil
import sys
import subprocess


def prune_foreign_payloads(root):
    root=Path(root).resolve();removed=set();size=0
    for p in root.rglob('*'):
        if p.is_symlink() or not p.is_file():continue
        with p.open('rb') as stream:magic=stream.read(4)
        if magic[:2]==b'MZ' or magic==b'\x7fELF' or p.suffix.lower() in {'.exe','.dll'}:
            size+=p.stat().st_size;removed.add(p.resolve());p.unlink()
    # PyInstaller mirrors resources into Frameworks via symlinks.
    for p in root.rglob('*'):
        if p.is_symlink() and not p.exists() and p.resolve() in removed:p.unlink()
    return len(removed),size


def prune_unused_whisper_libraries(app):
    """The bundled whisper CLI is static; remove its unreferenced old dylibs."""
    root=Path(app)/'Contents'
    framework=root/'Resources/剪辑助手内核/Frameworks'
    legacy=set(framework.glob('libggml*.dylib'))|set(framework.glob('libwhisper*.dylib'))
    if not legacy:return 0
    names={p.name for p in legacy};native=[]
    for p in root.rglob('*'):
        if p in legacy or p.is_symlink() or not p.is_file():continue
        with p.open('rb') as stream:magic=stream.read(4)
        if magic in {b'\xcf\xfa\xed\xfe',b'\xfe\xed\xfa\xcf',b'\xca\xfe\xba\xbe',b'\xbe\xba\xfe\xca',b'\xca\xfe\xba\xbf'}:
            native.append(str(p))
    result=subprocess.run(['otool','-L',*native],capture_output=True,text=True,check=True)
    for line in result.stdout.splitlines():
        if '(compatibility version' in line and Path(line.strip().split(' (',1)[0]).name in names:
            print('Retained legacy whisper libraries: referenced by a native component')
            return 0
    targets={p.resolve() for p in legacy}
    for p in legacy:p.unlink()
    for p in root.rglob('*'):
        if p.is_symlink() and not p.exists() and p.resolve() in targets:p.unlink()
    return len(legacy)


def prune(app):
    app=Path(app).resolve();resources=app/'Contents'/'Resources'
    if app.suffix!='.app' or not resources.is_dir():
        raise ValueError('Expected a staged macOS .app bundle')
    candidates=list((resources/'tkinterdnd2'/'tkdnd').glob('win-*'))
    candidates+=list((resources/'tkinterdnd2'/'tkdnd').glob('linux-*'))
    candidates+=list((resources/'tkinterdnd2'/'tkdnd').glob('osx-x64'))
    for vendor in resources.glob('*/Modules/*/*/vendor/node-pty'):
        candidates.extend((vendor/'prebuilds').glob('win32-*'))
        candidates.extend((vendor/'prebuilds').glob('linux-*'))
        candidates.extend((vendor/'prebuilds').glob('darwin-x64'))
        candidates.extend([vendor/'third_party'/'conpty',vendor/'deps'/'winpty'])
    removed_dirs=[];size=0
    for directory in candidates:
        if directory.is_symlink() or not directory.is_dir():continue
        if not directory.resolve().is_relative_to(resources):raise ValueError('Runtime directory escapes bundle')
        size+=sum(p.stat().st_size for p in directory.rglob('*') if p.is_file() and not p.is_symlink())
        removed_dirs.append(directory.resolve());shutil.rmtree(directory)
    for link in (app/'Contents'/'Frameworks').rglob('*'):
        if link.is_symlink() and not link.exists() and any(link.resolve()==p or link.resolve().is_relative_to(p) for p in removed_dirs):link.unlink()
    files,foreign_size=prune_foreign_payloads(app/'Contents')
    unused=prune_unused_whisper_libraries(app)
    print(f'Pruned {unused} unreferenced legacy whisper libraries')
    print(f'Pruned {len(removed_dirs)} foreign runtime directories and {files} foreign payloads ({size+foreign_size} bytes)')


if __name__=='__main__':prune(sys.argv[1])
