import fs from 'node:fs';
import path from 'node:path';
import {readLargeJson} from './large-json-file.mjs';
import {GENERATED_CACHE_DIRS,isGeneratedCachePath,insidePath} from './generated-cache-index.mjs';
const idPattern=/^[a-f0-9-]{24,64}$/i;
function safeTree(file,root){
 if(!insidePath(root,file))return false;
 for(let p=path.resolve(file);;p=path.dirname(p)){
  try{if(fs.lstatSync(p).isSymbolicLink())return false;}catch{return false;}
  if(p===path.resolve(root))return true;
 }
}
function filesUnder(directory){
 const files=[];
 if(!fs.existsSync(directory))return files;
 if(fs.lstatSync(directory).isSymbolicLink())throw Error('缓存或工程目录包含链接，已停止清理');
 for(const e of fs.readdirSync(directory,{withFileTypes:true})){
  const p=path.join(directory,e.name);if(e.isSymbolicLink())throw Error('缓存或工程包含链接，已停止清理');
  if(e.isDirectory())files.push(...filesUnder(p));else if(e.isFile())files.push(p);
 }
 return files;
}
function references(directory,watched){
 const result=new Set();
 const visit=value=>{if(typeof value==='string'&&path.isAbsolute(value))result.add(path.resolve(value));else if(value&&typeof value==='object')Object.values(value).forEach(visit);};
 const files=[path.join(directory,'project.json'),...filesUnder(path.join(directory,'autosave-history')).filter(p=>/autosave-\d{13}\.json$/.test(p))];
 for(const file of files){if(!safeTree(file,directory))throw Error('工程引用无法安全读取');const before=fs.statSync(file);visit(readLargeJson(file));const after=fs.statSync(file);if(before.mtimeMs!==after.mtimeMs||before.size!==after.size)throw Error('工程引用正在更新');watched?.set(file,{mtimeMs:after.mtimeMs,size:after.size,ino:after.ino});}
 return result;
}
export async function cleanDeletedProjectCaches({root,directory,projectId}){
 if(!idPattern.test(projectId)||path.dirname(path.resolve(directory))!==path.join(path.resolve(root),'deleted-projects')||!new RegExp('^'+projectId+'-\\d{10,16}$','i').test(path.basename(directory)))throw Error('工程清理目录无效');
 const result={removed:0,shared:0,failures:0,referenceScanBlocked:false};
 const watched=new Map();
 const watch=file=>{if(fs.existsSync(file)){const stat=fs.statSync(file);watched.set(file,{mtimeMs:stat.mtimeMs,size:stat.size,ino:stat.ino});}};
 const owned=references(directory),shared=new Set();let survivors=0;
 for(const name of ['projects','splice-projects']){
  const base=path.join(root,name);if(!fs.existsSync(base))continue;watch(base);
  for(const e of fs.readdirSync(base,{withFileTypes:true})){
   if(e.name===projectId||!idPattern.test(e.name))continue;
   if(!e.isDirectory()||e.isSymbolicLink()){result.referenceScanBlocked=true;continue;}
   const project=path.join(base,e.name);if(fs.existsSync(path.join(project,'.deleted')))continue;
   survivors++;watch(project);watch(path.join(project,'autosave-history'));
   try{for(const p of references(project,watched))shared.add(p);}catch{result.referenceScanBlocked=true;}
  }
 }
 if(result.referenceScanBlocked)return result;
 const candidates=new Set([...owned].filter(p=>isGeneratedCachePath(root,p)));
 const indexFiles=new Map();
 for(const file of filesUnder(path.join(root,'generated-cache-index'))){
  if(!/\.json$/.test(file))continue;
  let record;try{record=readLargeJson(file);}catch{continue;}
  if(record.version!==1||!isGeneratedCachePath(root,record.artifact)||!Array.isArray(record.sources))continue;
  const artifact=path.resolve(record.artifact);indexFiles.set(artifact,file);
  if(record.sources.some(p=>shared.has(path.resolve(p))))shared.add(artifact);
  if(record.sources.some(p=>owned.has(path.resolve(p))))candidates.add(artifact);
 }
 // The last project has no surviving owner: include legacy generated caches
 // that predate the ownership index. Deletion RPCs reject active media work.
 if(!survivors)for(const name of GENERATED_CACHE_DIRS)for(const file of filesUnder(path.join(root,name)))candidates.add(file);
 for(const file of candidates){
  for(const [name,expected]of watched){try{const current=fs.statSync(name);if(current.mtimeMs!==expected.mtimeMs||current.size!==expected.size||current.ino!==expected.ino){result.referenceScanBlocked=true;return result;}}catch{result.referenceScanBlocked=true;return result;}}
  if(shared.has(file)){result.shared++;continue;}
  if(!fs.existsSync(file)){const index=indexFiles.get(file);if(index&&safeTree(index,root))await fs.promises.unlink(index).catch(()=>{});continue;}
  if(!isGeneratedCachePath(root,file)||!safeTree(file,root)){result.failures++;continue;}
  try{await fs.promises.unlink(file);result.removed++;const index=indexFiles.get(file);if(index&&safeTree(index,root))await fs.promises.unlink(index).catch(()=>{});}catch(error){if(error.code!=='ENOENT')result.failures++;}
 }
 if(!survivors&&!result.failures)for(const file of filesUnder(path.join(root,'generated-cache-index'))){if(/\.json$/.test(file)&&safeTree(file,root))await fs.promises.unlink(file).catch(()=>{});}
 return result;
}
