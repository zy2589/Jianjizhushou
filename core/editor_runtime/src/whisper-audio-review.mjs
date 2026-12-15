import {recordGeneratedCache} from './generated-cache-index.mjs';
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import {spawn} from "node:child_process";

export function whisperReviewWindow(issue, clips=[], duration=Infinity) {
  const start=Number(issue.start),end=Number(issue.end);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)return null;
  if(clips.length){
    const midpoint=(start+end)/2;
    const clip=clips.find(c=>midpoint>=Number(c.start)&&midpoint<Number(c.end));
    if(!clip || start<Number(clip.start)-.04 || end>Number(clip.end)+.04)return null;
    const rate=(Number(clip.sourceEnd)-Number(clip.sourceStart))/(Number(clip.end)-Number(clip.start));
    if(!(rate>0))return null;
    const from=Number(clip.sourceStart)+(Math.max(Number(clip.start),start-1.2)-Number(clip.start))*rate;
    const to=Number(clip.sourceStart)+(Math.min(Number(clip.end),end+1.2)-Number(clip.start))*rate;
    return {start:Math.max(0,from),duration:Math.min(20,to-from)};
  }
  const from=Math.max(0,start-1.2),to=Math.min(duration,end+1.2);
  return to>from?{start:from,duration:Math.min(20,to-from)}:null;
}
function run(command,args,timeout){
  return new Promise((resolve,reject)=>{
    const child=spawn(command,args,{stdio:["ignore","ignore","pipe"]});
    let error="",settled=false;
    const done=err=>{if(settled)return;settled=true;clearTimeout(timer);err?reject(err):resolve();};
    const timer=setTimeout(()=>{child.kill();done(new Error("本地复听超时，请减少本次条目或选择更小的模型。"));},timeout);
    child.stderr.on("data",part=>{error=(error+part.toString()).slice(-1000);});
    child.on("error",done);child.on("close",code=>done(code===0?null:new Error("本地复听组件处理失败："+error)));
  });
}
export function needsWhisperRefinement(issue,text){
  const normalize=value=>String(value||'').normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const expected=normalize(issue.expectedText);
  return /missing|repeat/.test(issue.type||'') || expected.split(' ').length<4 || !(' '+normalize(text)+' ').includes(' '+expected+' ');
}
export async function reviewWhisperAudio({issues=[],inputPath,sourceClips=[],duration=Infinity,model,modelLabel,firstPassModel='',cli,ffmpeg,root,language="auto",deadline:outerDeadline=Infinity}){
  if(!inputPath||!fs.existsSync(inputPath))throw new Error("本地复听需要当前工程的可读取音频或视频，请先导入或重新关联素材。");
  if(!model||!fs.existsSync(model))throw new Error("所选 Whisper 模型尚未下载，请在听写引擎中下载该模型，或选择内置 Tiny。");
  const directory=fs.mkdtempSync(path.join(root,"whisper-review-")),decisions=[],evidence=[];
  const deadline=Math.min(Date.now()+120000,outerDeadline);
  const cacheRoot=path.join(root,'whisper-review-cache');fs.mkdirSync(cacheRoot,{recursive:true});
  const sourceStat=fs.statSync(inputPath);let refined=0,cacheHits=0;
  async function transcribe(wav,file,selected,window){
    const stat=fs.statSync(selected);
    const id=crypto.createHash('sha256').update(JSON.stringify([inputPath,sourceStat.size,sourceStat.mtimeMs,selected,stat.size,stat.mtimeMs,window,language,'review-v2'])).digest('hex');
    const cache=path.join(cacheRoot,id+'.json');
    recordGeneratedCache(root,cache,[inputPath]);
    try{const value=JSON.parse(fs.readFileSync(cache,'utf8'));if(typeof value.text==='string'){cacheHits++;return value.text;}}catch{}
    await run(cli,["-m",selected,"-f",wav,"-l",language||"auto","-t",String(Math.max(1,Math.min(4,os.cpus().length))),"-oj","-of",file],Math.max(1,deadline-Date.now()));
    const result=JSON.parse(fs.readFileSync(file+".json","utf8"));
    const text=(result.transcription||result.segments||[]).map(row=>String(row.text||'').trim()).filter(Boolean).join(' ');
    const temporary=cache+'.'+crypto.randomUUID()+'.tmp';try{fs.writeFileSync(temporary,JSON.stringify({text}));fs.renameSync(temporary,cache);}finally{fs.rmSync(temporary,{force:true});}
    return text;
  }
  try{
    for(const issue of issues){
      const window=whisperReviewWindow(issue,sourceClips,duration);
      let transcript="",error="",actualModel=modelLabel;
      if(!window)error="该疑点跨越剪切边界或没有有效时间范围，请手动试听。";
      else if(Date.now()>=deadline)error="本轮复听已达到两分钟上限，该条尚未复听。";
      else{
        const file=path.join(directory,crypto.randomUUID()),wav=file+".wav";
        try{
          await run(ffmpeg,["-y","-nostdin","-v","error","-ss",String(window.start),"-t",String(window.duration),"-i",inputPath,"-vn","-ar","16000","-ac","1","-c:a","pcm_s16le",wav],Math.max(1,Math.min(20000,deadline-Date.now())));
          const first=firstPassModel&&fs.existsSync(firstPassModel)?firstPassModel:model;
          actualModel=first===model?modelLabel:'Large v3 Turbo Q5';
          transcript=await transcribe(wav,file,first,window);
          if(first!==model && needsWhisperRefinement(issue,transcript) && Date.now()<deadline){
            const initial=transcript;
            try{transcript=await transcribe(wav,file+'-refined',model,window);actualModel=modelLabel;refined++;}catch(e){transcript=initial;error='完整模型复核未完成，保留快速候选：'+e.message;}
          }
          if(!transcript)error="没有取得清晰的候选文字，请手动试听。";
        }catch(e){error=e.message;}
      }
      const reason=error || "Whisper 复听候选："+transcript+"。此结果仍可能误识别，请试听后确认。";
      decisions.push({id:String(issue.id),decision:"unsure",confidence:"low",reason});
      evidence.push({id:String(issue.id),transcript,error,window,model:actualModel});
    }
    return {decisions,evidence,refined,cacheHits,processed:evidence.filter(item=>item.transcript).length,total:issues.length};
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
}
