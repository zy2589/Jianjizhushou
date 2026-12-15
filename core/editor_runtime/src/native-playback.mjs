import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {run} from './media/core.mjs';
const cache=new Map();
export async function nativePlaybackSupport(input,{signal}={}){
 if(process.platform!=='darwin')return null;
 const helper=path.join(process.env.CLIPASSIST_INSTALL_ROOT||path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../../..'),'runtime','media-probe-helper');
 if(!fs.existsSync(helper))return null;
 const stat=fs.statSync(input),key=JSON.stringify([input,stat.size,stat.mtimeMs]);
 if(cache.has(key))return cache.get(key);
 try{
  const timeout=AbortSignal.timeout(8000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
  const value=JSON.parse((await run(helper,[input],{lowPriority:true,signal:combined})).toString());
  if(typeof value.playable!=='boolean')return null;
  cache.set(key,value);while(cache.size>128)cache.delete(cache.keys().next().value);return value;
 }catch(error){if(signal?.aborted)throw error;return null;}
}
