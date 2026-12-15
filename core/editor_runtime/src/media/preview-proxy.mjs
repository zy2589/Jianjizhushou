import {recordGeneratedCache} from '../generated-cache-index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {mediaBinary,supportRoot,run,probeMediaAsync} from './core.mjs';
const pending=new Map();
export function proxyRecommended(info={}) {
 return info.nativePlayable===false || Math.max(Number(info.width||0),Number(info.height||0),Number(info.displayWidth||0),Number(info.displayHeight||0))>1280 || /hevc|h265|av1|vp9|prores/i.test(String(info.videoCodec||''));
}
export function proxyCachePath(input){
 const stat=fs.statSync(input);
 const id=crypto.createHash('sha256').update(JSON.stringify([path.resolve(input),stat.size,stat.mtimeMs,'proxy-h264-1280-pts-v2'])).digest('hex');
 const dir=path.join(supportRoot(),'previews','proxies');fs.mkdirSync(dir,{recursive:true});const target=path.join(dir,id+'.mp4');recordGeneratedCache(supportRoot(),target,[input]);return target;
}
export function cachedPreviewProxy(input){
 try{const target=proxyCachePath(input);return fs.statSync(target).size>1024?target:'';}catch{return '';}
}
export function previewTimelineMatches(source, proxy, tolerance = 0.0001) {
 const times = value => {
  const origin=Number(value?.format?.start_time || 0);
  if(!Number.isFinite(origin)||!Array.isArray(value?.packets))return [];
  const result=value.packets.map(packet=>packet.pts_time==null?NaN:Number(packet.pts_time)-origin);
  return result.every(Number.isFinite)?result.sort((a,b)=>a-b):[];
 };
 const a=times(source),b=times(proxy);
 return a.length>0 && a.length===b.length && a.every((time,index)=>Math.abs(time-b[index])<=tolerance);
}
async function packetTimeline(input, signal) {
 const output=await run(mediaBinary('ffprobe'),['-v','error','-select_streams','v:0','-show_packets',
  '-show_entries','packet=pts_time:format=start_time','-of','json',input],{lowPriority:true,signal});
 return JSON.parse(output.toString());
}
export async function ensurePreviewProxy(input,info,{signal,force=false}={}) {
 if(!force&&!proxyRecommended(info))return '';
 const target=proxyCachePath(input),cached=cachedPreviewProxy(input);if(cached)return cached;
 if(pending.has(target))return pending.get(target);
 const promise=(async()=>{
  const temporary=target+'.'+crypto.randomUUID()+'.tmp.mp4';
  const common=['-y','-nostdin','-v','error','-threads','2','-i',input,'-map','0:v:0','-map','0:a:0?',
   '-fps_mode','passthrough','-enc_time_base','demux','-vf',"scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",'-g','12','-bf','0','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart','-map_metadata','-1'];
  try{
   const encoders=process.platform==='darwin'?[['-c:v','h264_videotoolbox','-b:v','3500k','-allow_sw','0'],['-c:v','libx264','-preset','veryfast','-crf','23','-threads','2']]:[['-c:v','libx264','-preset','veryfast','-crf','23','-threads','2']];
   let failure;
   for(const encoder of encoders){
    try{await run(mediaBinary('ffmpeg'),[...common,...encoder,temporary],{lowPriority:true,signal});failure=null;break;}
    catch(error){failure=error;if(signal?.aborted)throw error;}
   }
   if(failure)throw failure;
   const result=await probeMediaAsync(temporary,{signal});
   if(!(result.duration>0)||Math.abs(Number(result.duration)-Number(info.duration))>Math.max(.2,Number(info.duration)*.001))throw new Error('预览代理时长与原素材不一致，继续使用原视频。');
   const sourceTimeline=await packetTimeline(input,signal),proxyTimeline=await packetTimeline(temporary,signal);
   if(!previewTimelineMatches(sourceTimeline,proxyTimeline))throw new Error('预览代理帧时间戳与原素材不一致，继续使用原视频。');
   fs.renameSync(temporary,target);return target;
  }finally{fs.rmSync(temporary,{force:true});}
 })();
 pending.set(target,promise);try{return await promise;}finally{pending.delete(target);}
}
