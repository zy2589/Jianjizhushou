import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export const GENERATED_CACHE_DIRS=['previews','temp','transcript-cache','whisper-review-cache','uploads','cache/portrait-repair'];
export function insidePath(parent,child){const rel=path.relative(path.resolve(parent),path.resolve(child));return !!rel&&!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel);}
export function isGeneratedCachePath(root,file){return typeof file==='string'&&path.isAbsolute(file)&&GENERATED_CACHE_DIRS.some(dir=>insidePath(path.join(root,dir),file));}
export function cacheIndexPath(root,file){return path.join(root,'generated-cache-index',crypto.createHash('sha256').update(path.resolve(file)).digest('hex')+'.json');}
export function recordGeneratedCache(root,file,sources=[]){
 if(!isGeneratedCachePath(root,file))return;
 const sourcePaths=[...new Set(sources.filter(v=>typeof v==='string'&&path.isAbsolute(v)).map(v=>path.resolve(v)))].sort();if(!sourcePaths.length)return;
 const directory=path.join(root,'generated-cache-index');
 try{
  fs.mkdirSync(directory,{recursive:true,mode:0o700});if(fs.lstatSync(directory).isSymbolicLink())return;
  const target=cacheIndexPath(root,file);let before;
  try{if(fs.lstatSync(target).isSymbolicLink())return;before=JSON.parse(fs.readFileSync(target,'utf8'));}catch{}
  const joined=[...new Set([...(before?.sources||[]),...sourcePaths])].sort();
  if(before?.artifact===path.resolve(file)&&JSON.stringify(before.sources)===JSON.stringify(joined))return;
  const temp=target+'.'+crypto.randomUUID()+'.tmp';
  try{fs.writeFileSync(temp,JSON.stringify({version:1,artifact:path.resolve(file),sources:joined}),{mode:0o600,flag:'wx'});fs.renameSync(temp,target);}finally{fs.rmSync(temp,{force:true});}
 }catch{/* Cache ownership metadata must never interrupt decoding. */}
}
