#!/usr/bin/env bash
# Source inside each build shell: macOS strips DYLD variables across system bash.
_MAC_TOOLCHAIN_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
_MAC_PYTHON_FRAMEWORK="$_MAC_TOOLCHAIN_ROOT/.build/toolchain/Python.framework/Versions/3.14"
export DYLD_FRAMEWORK_PATH="$_MAC_TOOLCHAIN_ROOT/.build/toolchain:$_MAC_PYTHON_FRAMEWORK/Frameworks${DYLD_FRAMEWORK_PATH:+:$DYLD_FRAMEWORK_PATH}"
export DYLD_LIBRARY_PATH="$_MAC_PYTHON_FRAMEWORK:$_MAC_PYTHON_FRAMEWORK/lib:$_MAC_PYTHON_FRAMEWORK/Frameworks/Tcl.framework:$_MAC_PYTHON_FRAMEWORK/Frameworks/Tk.framework${DYLD_LIBRARY_PATH:+:$DYLD_LIBRARY_PATH}"
export PATH="$_MAC_TOOLCHAIN_ROOT/.venv/bin:$_MAC_TOOLCHAIN_ROOT/.build/toolchain/node/bin:$PATH"
export PYTHONDONTWRITEBYTECODE=1
export SSL_CERT_FILE="${SSL_CERT_FILE:-/etc/ssl/cert.pem}"
