import fs from 'node:fs/promises';
import crypto from 'node:crypto';
/** Bounded content fingerprint: file size plus first/middle/last 64 KiB. */
export async function mediaFingerprint(file){
 const stat=await fs.stat(file);if(!stat.isFile()||!stat.size)throw new Error('素材不是有效文件。');
 const handle=await fs.open(file,'r'),hash=crypto.createHash('sha256');hash.update(String(stat.size));
 try{
  const size=Math.min(65536,stat.size);
  for(const offset of new Set([0,Math.max(0,Math.floor((stat.size-size)/2)),Math.max(0,stat.size-size)])){
   const bytes=Buffer.alloc(size);const {bytesRead}=await handle.read(bytes,0,size,offset);hash.update(bytes.subarray(0,bytesRead));
  }
  return 'sample-sha256-v1:'+hash.digest('hex');
 }finally{await handle.close();}
}
