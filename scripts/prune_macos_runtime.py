"""Remove only known Windows runtime directories from a staged macOS app."""
from pathlib import Path
import shutil
import sys


def prune(app):
    app = Path(app).resolve()
    resources = app / 'Contents' / 'Resources'
    if app.suffix != '.app' or not resources.is_dir():
        raise ValueError('Expected a staged macOS .app bundle')
    candidates = list((resources / 'tkinterdnd2' / 'tkdnd').glob('win-*'))
    for vendor in resources.glob('*/Modules/*/*/vendor/node-pty'):
        candidates.extend((vendor / 'prebuilds').glob('win32-*'))
        candidates.extend([vendor / 'third_party' / 'conpty', vendor / 'deps' / 'winpty'])
    removed = 0
    size = 0
    for directory in candidates:
        if directory.is_symlink() or not directory.is_dir():
            continue
        if not directory.resolve().is_relative_to(resources):
            raise ValueError('Runtime directory escapes bundle')
        size += sum(p.stat().st_size for p in directory.rglob('*') if p.is_file() and not p.is_symlink())
        shutil.rmtree(directory)
        removed += 1
    # PyInstaller mirrors resource directories with framework-side symlinks.
    # Remove only the matching Windows links, avoiding broken signed resources.
    mirrored = app / 'Contents' / 'Frameworks' / 'tkinterdnd2' / 'tkdnd'
    for link in mirrored.glob('win-*'):
        if link.is_symlink() and link.resolve().parent == resources / 'tkinterdnd2' / 'tkdnd':
            link.unlink()
    print(f'Pruned {removed} Windows-only runtime directories ({size} bytes)')


if __name__ == '__main__':
    prune(sys.argv[1])
