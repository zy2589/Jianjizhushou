import {readLargeJson} from './large-json-file.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const startedAt = Date.now();
const tickets = new Map();
let activityVersion = 0;
export function notifyCacheActivity() { activityVersion++; }
const normalized = file => path.resolve(file).toLowerCase();
const inside = (parent, child) => {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
};

async function noLinks(file) {
  for (let current = path.resolve(file); ; current = path.dirname(current)) {
    if ((await fs.lstat(current)).isSymbolicLink()) return false;
    if (path.dirname(current) === current) return true;
  }
}

async function walk(directory, visit) {
  let entries;
  try {
    if (!await noLinks(directory)) throw Error('目录链接不允许扫描');
    entries = await fs.readdir(directory,{withFileTypes:true});
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) throw Error('发现目录链接，无法确认缓存引用；已停止清理');
    const file = path.join(directory,entry.name);
    if (entry.isDirectory()) await walk(file,visit);
    else if (entry.isFile()) await visit(file);
  }
}

async function referencedPaths(root) {
  const paths = new Set();
  const unreadableProjects = [];
  function visit(value) {
    if (typeof value === 'string' && path.isAbsolute(value)) paths.add(normalized(value));
    else if (value && typeof value === 'object') Object.values(value).forEach(visit);
  }
  for (const name of ['projects','splice-projects','deleted-projects']) await walk(path.join(root,name), async file => {
    if (!/\.json(?:\.deleted)?$/i.test(file) || path.basename(file) === 'card.json') return;
    try { visit(readLargeJson(file)); }
    catch { unreadableProjects.push(file); }
  });
  return {paths,unreadableProjects};
}

async function validatedWorkspaceRoot(root, workspaceHint) {
  let workspace='';
  if(workspaceHint){const data=path.resolve(workspaceHint);if(path.basename(data)==='用户数据'&&path.resolve(root)===path.join(data,'编辑器数据'))workspace=path.dirname(data);}
  const validate=async value=>{
    if(!value||!path.isAbsolute(value)||!await noLinks(value))return '';
    try{const names=['scripts/build_macos.sh','core/editor_runtime/package.json','release','.build'];const st=await Promise.all(names.map(name=>fs.stat(path.join(value,name))));return st[0].isFile()&&st[1].isFile()&&st[2].isDirectory()&&st[3].isDirectory()?value:'';}catch{return '';}
  };
  if(await validate(workspace))return workspace;
  try{
    const registry=path.join(root,'settings','managed-package-locations.json');
    if(!await noLinks(registry))return '';
    const record=readLargeJson(registry);
    if(record.version!==1)return '';
    return await validate(record.workspaceRoot);
  }catch{return '';}
}
const releaseVersion=value=>String(value||'').match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number)||[];
function olderVersion(left,right){const a=releaseVersion(left),b=releaseVersion(right);if(a.length!==3||b.length!==3)return false;for(let i=0;i<3;i++){if(a[i]!==b[i])return a[i]<b[i];}return false;}
async function managedMacPackageRoots(workspace){
  const base=path.join(workspace,'.build','localmac');let latest;
  try{if(!await noLinks(path.join(base,'latest-installation.json')))return [];latest=readLargeJson(path.join(base,'latest-installation.json'));}catch{return [];}
  if(!latest.revision||!releaseVersion(latest.version).length||latest.installedPath!=='/Applications/剪辑助手.app')return [];
  const rollback=path.resolve(latest.backupPath||'');const result=[];
  for(const entry of await fs.readdir(base,{withFileTypes:true})){
    if(!entry.isDirectory()||entry.isSymbolicLink()||!/^installation-\d{8}-[a-z0-9-]+$/i.test(entry.name))continue;
    const folder=path.join(base,entry.name),app=path.join(folder,'剪辑助手.app');
    try{
      const manifestFile=path.join(folder,'manifest.json'),info=path.join(app,'Contents','Info.plist');
      if(!await noLinks(manifestFile)||!await noLinks(info))continue;
      const manifest=readLargeJson(manifestFile),bytes=await fs.readFile(info);
      if(manifest['Contents/Info.plist']!==crypto.createHash('sha256').update(bytes).digest('hex'))continue;
      const xml=bytes.toString(),revision=xml.match(/<key>ClipAssistantRevision<\/key>\s*<string>([^<]+)<\/string>/)?.[1],version=xml.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/)?.[1];
      if(!revision||revision===latest.revision||!olderVersion(version,latest.version))continue;
      result.push(folder);
    }catch{}
  }
  const backups=path.join(base,'install-backups');
  if(!inside(backups,rollback))return result;
  try{for(const entry of await fs.readdir(backups,{withFileTypes:true})){
    if(!entry.isDirectory()||entry.isSymbolicLink()||!/^\d{8}-[a-z0-9-]+$/i.test(entry.name))continue;
    const folder=path.join(backups,entry.name);if(inside(folder,rollback))continue;
    try{const marker=path.join(folder,'installation.json');if(!await noLinks(marker))continue;const record=readLargeJson(marker);if(record.installedPath==='/Applications/剪辑助手.app'&&path.resolve(record.backupPath||'')===path.join(folder,'剪辑助手.app'))result.push(folder);}catch{}
  }}catch(error){if(error.code!=='ENOENT')throw error;}
  return result;
}
async function walkManagedPackage(directory,visit){
  if(!await noLinks(directory))throw Error('旧包目录不允许是链接');
  for(const entry of await fs.readdir(directory,{withFileTypes:true})){
    const file=path.join(directory,entry.name);
    if(entry.isSymbolicLink())await visit(file,'package-symlink');
    else if(entry.isDirectory())await walkManagedPackage(file,visit);
    else if(entry.isFile())await visit(file,'file');
  }
}

async function packageRoots(workspace) {
  if (!workspace) return [];
  const build = path.join(workspace,'.build');
  const roots = [
    path.join(workspace,'release','archives'),
    path.join(build,'github-release'),
    ...['work','codex-temp','preflight-temp','release-audit-env','security-audit-profile']
      .map(name => path.join(build,name)),
  ];
  try {
    for (const entry of await fs.readdir(build,{withFileTypes:true})) {
      if (entry.isDirectory() && !entry.isSymbolicLink() &&
          /^(caption-gap|compression-qa|drive-download-qa|node-pty-probe|recording-review|startup-alpha|title-preview-qa)/i.test(entry.name))
        roots.push(path.join(build,entry.name));
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  roots.push(...await managedMacPackageRoots(workspace));
  return roots;
}

async function packageCandidates(workspace) {
  if (!workspace) return {files:[],roots:[]};
  const roots = await packageRoots(workspace);
  const files = [];
  const cutoff=Math.min(startedAt,Date.now()-86400000);
  let latestArchiveVersion='';
  try {
    const names=await fs.readdir(path.join(workspace,'release','archives'));
    latestArchiveVersion=names.map(name=>name.match(/^ClipAssistant-(?:installer|portable)-(\d{8}-\d{6})(?:\.zip(?:\.sha256)?)?$/i)?.[1]||'')
      .filter(Boolean).sort().at(-1)||'';
  } catch (error) { if (error.code!=='ENOENT') throw error; }
  for (const directory of roots) {
    const managed=inside(path.join(workspace,'.build','localmac'),directory);
    const visit=async(file,kind='file')=>{
      const stat=await fs.lstat(file);
      if((stat.isFile()&&stat.nlink===1||managed&&stat.isSymbolicLink())&&stat.mtimeMs<(managed?startedAt:cutoff))files.push({file,size:stat.size,mtimeMs:stat.mtimeMs,ino:stat.ino,kind});
    };
    if(managed)await walkManagedPackage(directory,visit);else await walk(directory,visit);
  }
  const release = path.join(workspace,'release');
  try {
    if (await noLinks(release)) {
      for (const entry of await fs.readdir(release,{withFileTypes:true})) {
        if (!entry.isFile() || !/\.(?:zip|sha256)$/i.test(entry.name)) continue;
        if (latestArchiveVersion && entry.name.includes(latestArchiveVersion)) continue;
        const file = path.join(release,entry.name);
        const stat = await fs.lstat(file);
        if (stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 && stat.mtimeMs<cutoff)
          files.push({file,size:stat.size,mtimeMs:stat.mtimeMs,ino:stat.ino});
      }
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return {files,roots};
}

async function pythonBytecodeCandidates(workspace,cutoff) {
  if (!workspace) return [];
  const files=[];
  async function visit(directory,isWorkspaceRoot=false) {
    let entries;
    try {
      if (!await noLinks(directory)) return;
      entries=await fs.readdir(directory,{withFileTypes:true});
    } catch (error) { if (error.code==='ENOENT') return; throw error; }
    if (path.basename(directory)==='__pycache__') {
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.pyc')) continue;
        const file=path.join(directory,entry.name);
        const stat=await fs.lstat(file);
        if (stat.isFile() && stat.mtimeMs<cutoff && stat.nlink===1)
          files.push({file,size:stat.size,mtimeMs:stat.mtimeMs,ino:stat.ino});
      }
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || ['node_modules','vendor','runtime'].includes(entry.name)) continue;
      if (isWorkspaceRoot && ['.git','release','用户数据','.codex','node_modules','.build','.venv','venv','runtime','vendor'].includes(entry.name)) continue;
      await visit(path.join(directory,entry.name));
    }
  }
  await visit(workspace,true);
  return files;
}

const browserCacheRoots = [
  'window-profile/Cache','window-profile/Code Cache','window-profile/GPUCache',
  'window-profile/GrShaderCache','window-profile/ShaderCache','window-profile/GPUPersistentCache',
  'window-profile/Default/Cache','window-profile/Default/Code Cache','window-profile/Default/GPUCache',
  'window-profile/Default/GrShaderCache','window-profile/Default/ShaderCache',
  'window-profile/Default/DawnGraphiteCache','window-profile/Default/DawnWebGPUCache',
];

async function cacheCandidates(root,workspace='') {
  const {paths:references,unreadableProjects} = await referencedPaths(root);
  const files = [];
  const cutoff = Math.min(startedAt,Date.now()-86400000);
  const roots = ['previews/proxies','previews/waveforms','previews/denoise','previews/media','previews/timeline-audio','previews/tracks','temp','whisper-review-cache','transcript-cache',...browserCacheRoots];
  for (const name of roots) await walk(path.join(root,name),async file => {
    const relative = path.relative(root,file).replaceAll('\\','/');
    const known = /^previews\/(?:proxies|waveforms|denoise)\/[a-f0-9]{64}\.(?:mp4|json|m4a)$/i.test(relative)
      || /^previews\/media\/[a-f0-9]{20}\.png$/i.test(relative)
      || /^previews\/tracks\/[a-f0-9]{64}\.mov$/i.test(relative)
      || /^previews\/timeline-audio\/[a-f0-9]{64}\.flac$/i.test(relative)
      || /^temp\/caption-raster-[a-f0-9-]+\/[^/]+\.png$/i.test(relative)
      || /^temp\/caption-concat-[a-f0-9-]+\/[^/]+$/i.test(relative)
      || /^whisper-review-cache\/[a-f0-9]{64}\.json$/i.test(relative)
      || /^transcript-cache\/[a-f0-9]{64}\.json$/i.test(relative)
      || browserCacheRoots.some(cacheRoot => relative.startsWith(`${cacheRoot}/`));
    if (!known || references.has(normalized(file))) return;
    // If project files cannot be checked, skip every cache under previews.
    if (unreadableProjects.length && relative.startsWith('previews/')) return;
    const stat = await fs.lstat(file);
    if (stat.isFile() && stat.mtimeMs < cutoff && stat.nlink === 1)
      files.push({file,size:stat.size,mtimeMs:stat.mtimeMs,ino:stat.ino});
  });
  files.push(...await pythonBytecodeCandidates(workspace,cutoff));
  return {files,unreadableProjects:unreadableProjects.length};
}

function sumBytes(files) { return files.reduce((sum,item)=>sum+item.size,0); }
function category(files) { return {bytes:sumBytes(files),count:files.length}; }

export async function scanSafeCache(root, workspaceHint = '') {
  const workspace=await validatedWorkspaceRoot(root,workspaceHint);
  const cache=await cacheCandidates(root,workspace);
  const packages = await packageCandidates(workspace);
  const token = crypto.randomUUID();
  tickets.clear();
  tickets.set(token,{
    root,workspaceRoot:workspace,cacheFiles:cache.files,packageFiles:packages.files,
    packageRoots:packages.roots,unreadableProjects:cache.unreadableProjects,expires:Date.now()+300000,
  });
  const categories = {caches:category(cache.files),packages:category(packages.files)};
  return {token,bytes:categories.caches.bytes+categories.packages.bytes,
    count:categories.caches.count+categories.packages.count,categories,
    unreadableProjects:cache.unreadableProjects,
    scope:{packageWorkspaceDetected:!!workspace,packageWorkspace:workspace,packageDirectories:packages.roots,
      cacheMinimumAgeHours:24,sharedReferencedCachesPreserved:true,
      packageScanNote:workspace?'仅扫描受管旧发布包和旧安装备份；保留当前版本、较新候选和最近回退备份':'尚未登记打包目录，不代表磁盘上没有旧版本包'}};
}

function sameFile(current, expected) {
  return current && current.size === expected.size && current.mtimeMs === expected.mtimeMs && current.ino === expected.ino;
}

async function removeFiles(expectedFiles, latestFiles, activityChanged = () => false) {
  const current = new Map(latestFiles.map(item=>[item.file,item]));
  let bytes=0,removed=0,skipped=0;
  for (const item of expectedFiles) {
    if (activityChanged()) { skipped=expectedFiles.length-removed; break; }
    try {
      const fresh=current.get(item.file);
      if (!sameFile(fresh,item) || !await noLinks(item.kind==='package-symlink'?path.dirname(item.file):item.file)) { skipped++; continue; }
      const stat = await fs.lstat(item.file);
      if (item.kind==='package-symlink'?!stat.isSymbolicLink():!stat.isFile()||stat.nlink!==1) { skipped++; continue; }
      if (activityChanged()) { skipped=expectedFiles.length-removed; break; }
      await fs.unlink(item.file); bytes+=item.size; removed++;
    } catch { skipped++; }
  }
  return {bytes,removed,skipped};
}

async function pruneEmptyDirectories(files, roots) {
  const candidates = new Set();
  for (const item of files) {
    let current = path.dirname(item.file);
    for (const root of roots) {
      if (path.resolve(current).toLowerCase() === path.resolve(root).toLowerCase()) break;
      if (!inside(root,current)) continue;
      candidates.add(current);
      current = path.dirname(current);
    }
  }
  for (const directory of [...candidates].sort((a,b)=>b.length-a.length)) {
    try { if (await noLinks(directory)) await fs.rmdir(directory); } catch {}
  }
}

export async function cleanSafeCache(root,token,selectedCategories = ['caches']) {
  const ticket = tickets.get(token); tickets.delete(token);
  if (!ticket || ticket.root !== root || ticket.expires < Date.now()) throw Error('统计已过期，请重新点击清理缓存');
  const selected = new Set(Array.isArray(selectedCategories) ? selectedCategories : ['caches']);
  if ([...selected].some(name => !['caches','packages'].includes(name))) throw Error('清理类别无效，请重新扫描');

  let cacheResult={bytes:0,removed:0,skipped:0};
  let packageResult={bytes:0,removed:0,skipped:0};
  if (selected.has('caches')) {
    const activity=activityVersion;
    const latest=await cacheCandidates(root,ticket.workspaceRoot);
    cacheResult=await removeFiles(ticket.cacheFiles,latest.files,()=>activity!==activityVersion);
    cacheResult.unreadableProjects=Math.max(ticket.unreadableProjects,latest.unreadableProjects);
  }
  if (selected.has('packages')) {
    const latest=await packageCandidates(ticket.workspaceRoot);
    packageResult=await removeFiles(ticket.packageFiles,latest.files);
    await pruneEmptyDirectories(ticket.packageFiles,ticket.packageRoots);
  }
  return {
    bytes:cacheResult.bytes+packageResult.bytes,
    removed:cacheResult.removed+packageResult.removed,
    skipped:cacheResult.skipped+packageResult.skipped,
    cacheBytes:cacheResult.bytes,cacheRemoved:cacheResult.removed,cacheSkipped:cacheResult.skipped,
    packageBytes:packageResult.bytes,packageRemoved:packageResult.removed,packageSkipped:packageResult.skipped,
    unreadableProjects:cacheResult.unreadableProjects||0,
  };
}
