"""Reject foreign executable payloads in a macOS runtime or toolchain."""
import argparse,json
from pathlib import Path
MACHO={b'\xcf\xfa\xed\xfe',b'\xfe\xed\xfa\xcf',b'\xce\xfa\xed\xfe',b'\xfe\xed\xfa\xce',b'\xca\xfe\xba\xbe',b'\xbe\xba\xfe\xca',b'\xca\xfe\xba\xbf',b'\xbf\xba\xfe\xca'}
def audit(root):
 root=Path(root).resolve();native=[];foreign=[];invalid=[];count=0
 for p in root.rglob('*'):
  if p.is_symlink() or not p.is_file():continue
  count+=1
  with p.open('rb') as stream:magic=stream.read(4)
  name=str(p.relative_to(root))
  if magic in MACHO:native.append(name)
  if magic[:2]==b'MZ' or magic==b'\x7fELF':foreign.append(name)
  if p.suffix.lower() in {'.exe','.dll'}:invalid.append(name)
 return {'root':str(root),'files':count,'macNativeBinaries':native,'foreignBinaries':foreign,'windowsFileNames':invalid}
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('root',type=Path);parser.add_argument('--output',type=Path);args=parser.parse_args();result=audit(args.root)
 if args.output:args.output.write_text(json.dumps(result,ensure_ascii=False,indent=2))
 print(json.dumps({'files':result['files'],'macNativeBinaries':len(result['macNativeBinaries']),'foreignBinaries':result['foreignBinaries'],'windowsFileNames':result['windowsFileNames']},ensure_ascii=False))
 raise SystemExit(bool(result['foreignBinaries'] or result['windowsFileNames']))
