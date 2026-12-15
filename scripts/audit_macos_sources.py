"""Read-only source inventory and syntax checks; never builds or installs a bundle."""
import argparse
import concurrent.futures
import datetime
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SOURCE_ROOTS = ('core', 'macos', 'scripts', 'tests', 'configs')
EXTENSIONS = {'.py', '.pyw', '.js', '.mjs', '.cjs', '.json', '.swift', '.sh', '.ps1', '.bat', '.html', '.css'}


def audit(node):
    files = sorted({p for name in SOURCE_ROOTS for p in (ROOT/name).rglob('*') if p.is_file() and p.suffix in EXTENSIONS and not set(p.parts).intersection({'__pycache__', 'node_modules', 'vendor', '.venv'})} | set(ROOT.glob('*.pyw')))
    def inspect(path):
        relative = str(path.relative_to(ROOT)); kind = path.suffix
        result = {'path': relative, 'kind': kind, 'checks': []}
        try:
            raw = path.read_bytes()
            if raw.startswith((b'\xff\xfe', b'\xfe\xff')):text = raw.decode('utf-16')
            else:text = raw.decode('utf-8-sig')
            result['checks'].append('encoding')
            if kind in ('.py', '.pyw'):
                compile(raw, relative, 'exec');result['checks'].append('python-syntax')
            elif kind == '.json':
                json.loads(text);result['checks'].append('json-parse')
            elif kind in ('.js', '.mjs', '.cjs'):
                check = subprocess.run([node, '--check', str(path)], capture_output=True, text=True, timeout=30)
                if check.returncode:raise ValueError(check.stderr.strip()[:1000])
                result['checks'].append('javascript-syntax')
            elif kind == '.sh':
                check = subprocess.run(['/bin/bash', '-n', str(path)], capture_output=True, text=True, timeout=30)
                if check.returncode:raise ValueError(check.stderr.strip()[:1000])
                result['checks'].append('shell-syntax')
            if '\ufffd' in text:result['review'] = 'contains Unicode replacement character: inspect intentional validation literals'
        except Exception as error:result['error'] = str(error)
        return result
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(inspect,files))
    return {'checkedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'fileCount':len(files),
            'errors':[r for r in results if 'error' in r], 'files':results,
            'limits':['Static syntax/encoding checks do not establish all feature correctness.',
                      'Swift requires a separate SDK typecheck; PS1/BAT require their target platform.',
                      'Generated bundles, vendored runtimes, models and user projects are excluded from source scope.']}

if __name__ == '__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--node',required=True);parser.add_argument('--output',type=Path);args=parser.parse_args()
    result=audit(args.node)
    if args.output:args.output.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'fileCount':result['fileCount'],'errors':result['errors']},ensure_ascii=False,indent=2))
    raise SystemExit(bool(result['errors']))
