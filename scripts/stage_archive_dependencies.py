"""Copy only the locked archive reader dependency closure; no native build hooks."""
from pathlib import Path
import argparse,json,shutil

def stage(runtime, destination):
    runtime, destination = Path(runtime), Path(destination)
    lock = json.loads((runtime/'package-lock.json').read_text())['packages']
    seen = set()
    def copy(name):
        if name in seen: return
        seen.add(name)
        record = lock['node_modules/'+name]
        source = runtime/'node_modules'/name
        if not source.is_dir() or json.loads((source/'package.json').read_text())['version'] != record['version']:
            raise ValueError('Run npm ci before staging archive dependencies: '+name)
        target = destination/name
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copytree(source,target,dirs_exist_ok=True,ignore=shutil.ignore_patterns('.DS_Store'))
        for child in record.get('dependencies',{}): copy(child)
    for name in ('yauzl','tar-stream'): copy(name)
    return sorted(seen)
if __name__ == '__main__':
    p=argparse.ArgumentParser();p.add_argument('runtime',type=Path);p.add_argument('destination',type=Path);a=p.parse_args();print(json.dumps(stage(a.runtime,a.destination)))
