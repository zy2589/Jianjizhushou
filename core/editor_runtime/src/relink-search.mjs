import fs from 'node:fs/promises';
import path from 'node:path';
import {mediaFingerprint} from './media-identity.mjs';

export async function searchRelinkFolder(root, assets = []) {
  const index = new Map(), bySize=new Map(), fingerprints=new Map(), pending = [path.resolve(root)];
  const wanted = new Set(assets.map(a => String(a.sourceIdentity?.name || path.basename(a.originalPath || a.path || '')).toLowerCase()));
  const wantedSizes=new Set(assets.filter(a=>a.sourceIdentity?.fingerprint).map(a=>Number(a.sourceIdentity.size)));
  const fingerprint=file=>{if(!fingerprints.has(file))fingerprints.set(file,mediaFingerprint(file).catch(()=>''));return fingerprints.get(file);};
  let scanned = 0;
  while (pending.length) {
    const directory = pending.pop();
    let entries;
    try {entries = await fs.readdir(directory, {withFileTypes:true});}
    catch (error) {if(directory === path.resolve(root)) throw error; continue;}
    for (const entry of entries) {
      if (++scanned > 200000) throw new Error('搜索范围过大，请选择更具体的素材文件夹。');
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) pending.push(file);
      else if (entry.isFile()) {
        const key=entry.name.toLowerCase();
        try {const size=(await fs.stat(file)).size;const row={path:file,size};
          if(wanted.has(key)){if(!index.has(key))index.set(key,[]);index.get(key).push(row);}
          if(wantedSizes.has(size)){if(!bySize.has(size))bySize.set(size,[]);bySize.get(size).push(row);}
        } catch {}
      }
    }
  }
  const results=[];
  for(const asset of assets) {
    const name=String(asset.sourceIdentity?.name || path.basename(asset.originalPath || asset.path || ''));
    const size=asset.sourceIdentity?.size;
    let candidates=(index.get(name.toLowerCase()) || []).filter(file => size == null || file.size === Number(size));
    if(asset.sourceIdentity?.fingerprint){
      candidates=[];for(const file of bySize.get(Number(size))||[])if(await fingerprint(file.path)===asset.sourceIdentity.fingerprint)candidates.push(file);
    }
    results.push({asset,name,status:candidates.length === 1 ? 'matched' : candidates.length ? 'ambiguous' : 'missing',path:candidates.length === 1 ? candidates[0].path : null,matchMethod:asset.sourceIdentity?.fingerprint?'content-fingerprint':'name-size'});
  }
  return results;
}
