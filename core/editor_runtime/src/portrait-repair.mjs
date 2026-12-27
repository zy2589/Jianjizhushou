import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {supportRoot,mediaBinary} from './media/core.mjs';
import {mediaTaskScheduler} from './media-task-scheduler.mjs';
import {recordGeneratedCache} from './generated-cache-index.mjs';
const jobs=new Map(),version='portrait-tracked-5';
const localRoot=fileURLToPath(new URL('../../../',import.meta.url));
function runtimePaths(){
 const resources=process.env.CLIPASSIST_INSTALL_ROOT?path.dirname(process.env.CLIPASSIST_INSTALL_ROOT):localRoot;
 const modelDirectory=[path.join(resources,'resources','skin-retouch'),path.join(localRoot,'resources','skin-retouch')].find(p=>fs.existsSync(path.join(p,'models.json'))) || path.join(resources,'resources','skin-retouch');
 const worker=[path.join(resources,'core','skin_retouch.py'),path.join(localRoot,'core','skin_retouch.py')].find(p=>fs.existsSync(p));
 return {modelDirectory,worker};
}
export function portraitRepairSupport(){
 const {modelDirectory}=runtimePaths();
 const files=['retouch_generator.onnx','local_detection.onnx','local_inpainting.onnx','face_detection_yunet_2023mar.onnx'];
 return {ready:files.every(name=>fs.existsSync(path.join(modelDirectory,name))),version};
}
export function startPortraitRepair(input={}){
 const inputPath=String(input.inputPath||'');if(!fs.statSync(inputPath).isFile())throw Error('请选择有效的视频素材');
 const options={smoothing:!!input.options?.smoothing,blemish:!!input.options?.blemish,quality:!!input.options?.quality,strength:Math.max(0,Math.min(1,Number.isFinite(Number(input.options?.strength))?Number(input.options.strength):.4))};
 for(const field of ['smoothingStrength','blemishStrength','qualityStrength'])options[field]=Math.max(0,Math.min(1,input.options?.[field]!=null&&Number.isFinite(Number(input.options[field]))?Number(input.options[field]):options.strength));
 if(!options.smoothing&&!options.blemish&&!options.quality)throw Error('请至少开启一项画面修复');
 if((options.smoothing||options.blemish)&&!portraitRepairSupport().ready)throw Error('人像修复模型缺失，请使用包含模型的完整安装包');
 const start=Math.max(0,Number(input.start)||0),end=Number(input.end);
 if(!Number.isFinite(end)||end<=start)throw Error('所选片段没有有效的源时间范围');
 const stat=fs.statSync(inputPath),preview=!!input.preview;
 const key=crypto.createHash('sha256').update(JSON.stringify([version,inputPath,stat.size,stat.mtimeMs,start,end,preview,options])).digest('hex');
 const previous=[...jobs.values()].find(job=>job.key===key && !['failed','cancelled'].includes(job.state));
 if(previous && (previous.state!=='completed'||fs.existsSync(previous.result?.path||'')))return {jobId:previous.id};
 const directory=path.join(supportRoot(),'cache','portrait-repair');fs.mkdirSync(directory,{recursive:true});
 const outputPath=path.join(directory,key+'.mp4'),recordPath=path.join(directory,key+'.json');
 recordGeneratedCache(supportRoot(),outputPath,[inputPath]);recordGeneratedCache(supportRoot(),recordPath,[inputPath]);
 const id=crypto.randomUUID(),job={id,key,inputPath,state:'queued',progress:0,error:'',result:null,controller:new AbortController()};
 try{const result=JSON.parse(fs.readFileSync(recordPath,'utf8'));if(result.path===outputPath&&fs.statSync(outputPath).size>0){Object.assign(job,{state:'completed',progress:1,result});jobs.set(id,job);return {jobId:id};}}catch{}
 const {modelDirectory,worker}=runtimePaths();
 const work=fs.mkdtempSync(path.join(supportRoot(),'portrait-job-'));const request=path.join(work,'request.json');
 fs.writeFileSync(request,JSON.stringify({inputPath,outputPath,temporaryPath:path.join(work,'processed.mp4'),modelDirectory,options,start,end,preview,ffmpeg:mediaBinary('ffmpeg'),ffprobe:mediaBinary('ffprobe')}),{mode:0o600});
 jobs.set(id,job);
 void mediaTaskScheduler.schedule(register=>new Promise((resolve,reject)=>{
  job.state='processing';
  const executable=process.env.CLIPASSIST_APP_EXECUTABLE||path.join(localRoot,'.venv','bin','python');
  const frozen=path.basename(executable)==='剪辑助手';
  const args=frozen?['--skin-retouch-worker',request]:[worker,request];
  const child=spawn(executable,args,{stdio:['ignore','pipe','pipe']});job.child=child;let buffer='',stderr='',result=null;
  register({cancel(){child.kill('SIGTERM');const timer=setTimeout(()=>{if(child.exitCode===null)child.kill('SIGKILL');},3000);timer.unref?.();}});
  child.stdout.on('data',part=>{buffer+=part.toString();const lines=buffer.split(/\r?\n/);buffer=lines.pop();for(const line of lines){try{const message=JSON.parse(line);if(job.state==='cancelled')continue;if(message.error)job.error=message.error;if(message.progress!=null)job.progress=Number(message.progress);if(message.result)result=message.result;}catch{}}});
  child.stderr.on('data',part=>stderr=(stderr+part.toString()).slice(-4000));
  child.once('error',reject);child.once('close',code=>{
   job.child=null;if(job.state==='cancelled')return reject(Error('画面修复已取消'));
   if(code!==0||!result||!fs.existsSync(outputPath))return reject(Error(job.error||stderr||'画面修复未生成有效结果'));
   try{fs.writeFileSync(recordPath,JSON.stringify(result));Object.assign(job,{state:'completed',progress:1,result});resolve();}catch(error){reject(error);}
  });
 }),{signal:job.controller.signal}).catch(error=>{if(job.state!=='cancelled'){job.state='failed';job.error=error.message;console.error('PORTRAIT_REPAIR_FAILED',id,job.error);}}).finally(()=>{fs.rmSync(work,{recursive:true,force:true});});
 return {jobId:id};
}
export function portraitRepairStatus(id){const job=jobs.get(String(id));if(!job)throw Error('画面修复任务不存在');return {jobId:job.id,state:job.state,progress:job.progress,error:job.error,result:job.result,inputPath:job.inputPath};}
export function cancelPortraitRepair(id){const job=jobs.get(String(id));if(!job||['completed','failed','cancelled'].includes(job.state))return false;job.state='cancelled';job.controller.abort();return true;}
