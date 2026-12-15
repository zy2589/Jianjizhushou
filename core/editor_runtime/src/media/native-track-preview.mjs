import {recordGeneratedCache} from '../generated-cache-index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {run,mediaBinary,compactFfmpegFilterArgs} from './core.mjs';
import {applicationDataRoot} from '../app-paths.mjs';
const pending=new Map();
export function nativeTrackPreviewRanges(input){
 const ranges=input?.ranges;
 if(!Array.isArray(ranges)||ranges.length<2||ranges.length>4096)throw Error('无效的预览剪辑范围');
 return ranges.map(range=>{
  if(!Array.isArray(range)||range.length!==2||!range.every(Number.isFinite)||range[0]<0||range[1]<=range[0])throw Error('无效的预览剪辑范围');
  return [...range];
 });
}
export async function prepareNativeTrackPreview(input){
 if(process.platform!=='darwin')return null;
 const ranges=nativeTrackPreviewRanges(input),source=String(input.inputPath||'');
 const stat=fs.statSync(source);if(!stat.isFile())throw Error('预览素材不存在');
 const helper=path.join(process.env.CLIPASSIST_INSTALL_ROOT||path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../../../..'),'runtime','track-preview-helper');
 if(!fs.existsSync(helper))return null;
 const key=crypto.createHash('sha256').update(JSON.stringify(['native-track-pcm-v3',source,stat.size,stat.mtimeMs,ranges])).digest('hex');
 const directory=path.join(applicationDataRoot(),'previews','tracks');fs.mkdirSync(directory,{recursive:true});
 const output=path.join(directory,key+'.mov');
 recordGeneratedCache(applicationDataRoot(),output,[source]);
 if(fs.existsSync(output))return {path:output};
 if(pending.has(key))return pending.get(key);
 const job=(async()=>{
  const temp=path.join(directory,key+'.'+crypto.randomUUID()+'.mov'),request=temp+'.json',audio=temp+'.audio.mov';
  let scriptPath;
  try{
   // Decode audio once into sample-bounded PCM. Copying AAC edit lists also
   // copies encoder priming, which otherwise shifts the native decoder by 44ms.
   const outputSamples=ranges.reduce((total,[start,end])=>total+Math.round(end*48000)-Math.round(start*48000),0);
   const splits=ranges.map((_,i)=>`[a${i}]`).join('');
   const graph=[`[0:a:0]aresample=48000,asplit=${ranges.length}${splits}`,
    ...ranges.map(([start,end],i)=>`[a${i}]atrim=start_sample=${Math.round(start*48000)}:end_sample=${Math.round(end*48000)},asetpts=PTS-STARTPTS[t${i}]`),
    ranges.map((_,i)=>`[t${i}]`).join('')+`concat=n=${ranges.length}:v=0:a=1[joined];[joined]apad=whole_len=${outputSamples},atrim=end_sample=${outputSamples}[out]`].join(';');
   const compact=compactFfmpegFilterArgs(['-nostdin','-y','-v','error','-filter_complex_threads','2','-i',source,'-filter_complex',graph,'-map','[out]','-ar','48000','-ac','2','-c:a','pcm_f32le',audio],{directory});
   scriptPath=compact.scriptPath;
   await run(mediaBinary('ffmpeg'),compact.args,{signal:AbortSignal.timeout(30000),lowPriority:true});
   fs.writeFileSync(request,JSON.stringify({input:source,output:temp,audioInput:audio,ranges}));
   await run(helper,[request],{signal:AbortSignal.timeout(30000),lowPriority:true});
   if(!fs.statSync(temp).size)throw Error('预览缓存为空');
   fs.renameSync(temp,output);return {path:output};
  }finally{fs.rmSync(request,{force:true});fs.rmSync(temp,{force:true});fs.rmSync(audio,{force:true});if(scriptPath)fs.rmSync(scriptPath,{force:true});}
 })();pending.set(key,job);
 try{return await job;}finally{pending.delete(key);}
}
