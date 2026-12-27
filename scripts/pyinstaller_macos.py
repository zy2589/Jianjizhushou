"""Run pinned PyInstaller with the project-local macOS Python framework."""
import os
import sys


def configure_subprocess_environment():
    from PyInstaller import compat
    original=compat.__wrap_python
    def wrapped(args,kwargs):
        command,options=original(args,kwargs)
        framework_path=os.environ.get('DYLD_FRAMEWORK_PATH')
        if framework_path and command and os.path.basename(command[0])=='arch':
            command=command[:2]+['-e','DYLD_FRAMEWORK_PATH='+framework_path]+command[2:]
        return command,options
    compat.__wrap_python=wrapped


if __name__=='__main__':
    if sys.platform!='darwin':raise SystemExit('This builder requires macOS.')
    configure_subprocess_environment()
    from pathlib import Path
    framework=Path(__file__).resolve().parents[1]/'.build/toolchain/Python.framework/Versions/3.14'
    if framework.exists():
        # Relocated python.org frameworks retain absolute install names which
        # the dependency scanner cannot resolve on a machine without Python installed.
        for name in ('libcrypto.3.dylib','libssl.3.dylib','libzstd.1.dylib'):
            sys.argv.extend(['--add-binary',f'{framework / "lib" / name}:.'])
        for name in ('Tcl','Tk'):
            native=framework/'Frameworks'/f'{name}.framework'
            sys.argv.extend(['--add-binary',f'{native / name}:.'])
            scripts=native/'Versions/9.0/Resources/Scripts'
            sys.argv.extend(['--add-data',f'{scripts}:_{name.lower()}_data'])
    from PyInstaller.__main__ import run
    run()
