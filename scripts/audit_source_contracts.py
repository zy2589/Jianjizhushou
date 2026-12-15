"""Read-only dependency/RPC contract inventory, complementary to syntax checks.

Literal imports/calls are checked; dynamic imports and state ownership still
require review and behavioral tests. No application module is executed.
"""
import argparse
import ast
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
EXTENSIONS = {'.py', '.pyw', '.js', '.mjs', '.cjs', '.json', '.swift',
              '.sh', '.ps1', '.bat', '.html', '.css', '.cs'}


def audit():
    files = sorted({p for name in ('core', 'macos', 'scripts', 'tests', 'configs')
                    for p in (ROOT / name).rglob('*')
                    if p.is_file() and p.suffix in EXTENSIONS
                    and not set(p.parts).intersection({'vendor', 'node_modules', '__pycache__', '.venv'})}
                   | set(ROOT.glob('*.pyw')))
    main = (ROOT / 'core/editor_runtime/src/main.mjs').read_text()
    methods = set(re.findall(r'^  (\w+):\s*safe\(', main, re.M))
    mac_main = (ROOT/'macos/editor-runtime/main.mjs')
    mac_methods = set(re.findall(r'^  (\w+):\s*safe\(', mac_main.read_text(), re.M)) if mac_main.exists() else methods
    imports, calls, process_and_deletion_sites, inventory = [], [], [], []
    for file in files:
        raw = file.read_bytes()
        text = raw.decode('utf-16' if raw.startswith((b'\xff\xfe', b'\xfe\xff')) else 'utf-8-sig')
        relative = str(file.relative_to(ROOT))
        inventory.append(relative)
        if file.suffix in {'.js', '.mjs', '.cjs'}:
            for match in re.finditer(r'''(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"](\.[^'"]+)['"]''', text):
                target=file.parent/match[1]
                # Platform sources are overlaid onto the common runtime at build time.
                if relative.startswith('macos/editor-runtime/') and not target.is_file():
                    target=ROOT/'core/editor_runtime/src'/file.relative_to(ROOT/'macos/editor-runtime').parent/match[1]
                imports.append({'file': relative, 'module': match[1], 'exists': target.is_file()})
            if '/ui/scripts/' in relative:
                for match in re.finditer(r'''(?:\bnativeCall\(\s*['"](\w+)['"]|\bwindow\.native\.(\w+)\s*\()''', text):
                    method = match[1] or match[2]
                    calls.append({'file': relative, 'line': text.count('\n', 0, match.start()) + 1,
                                  'method': method, 'implemented': method in (mac_methods if relative.startswith('macos/editor-runtime/') else methods)})
        if file.suffix in {'.py', '.pyw'}:
            for node in ast.walk(ast.parse(text)):
                if (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
                        and node.func.attr in {'system', 'Popen', 'run', 'rmtree', 'unlink'}):
                    process_and_deletion_sites.append({'file': relative, 'line': node.lineno,
                                                      'call': ast.unparse(node.func)})
    return {'fileCount': len(files), 'inventory': inventory, 'relativeImports': imports,
            'missingImports': [item for item in imports if not item['exists']],
            'rpcMethods': sorted(methods), 'rpcCalls': calls,
            'missingRpc': [item for item in calls if not item['implemented']],
            'pythonProcessAndDeletionSites': process_and_deletion_sites,
            'limits': ['Literal-call contract scan; dynamic calls and runtime ownership require targeted review/tests.',
                       'Windows and Swift sources are inventoried, not compiled by this checker.',
                       'Generated bundles, vendor runtimes, models and user projects are excluded.']}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    result = audit()
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'files': result['fileCount'], 'relativeImports': len(result['relativeImports']),
                      'rpcCalls': len(result['rpcCalls']), 'rpcMethods': len(result['rpcMethods']),
                      'missingImports': result['missingImports'], 'missingRpc': result['missingRpc']}, ensure_ascii=False))
    raise SystemExit(bool(result['missingImports'] or result['missingRpc']))
