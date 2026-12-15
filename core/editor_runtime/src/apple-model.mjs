import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {fileURLToPath} from "node:url";
import {spawn,spawnSync} from "node:child_process";

export const APPLE_MODEL_ID="apple-on-device";
let availabilityCache;
function helperPath(){
  return process.env.CLIPASSIST_APPLE_MODEL_HELPER || path.join(process.env.CLIPASSIST_INSTALL_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../../../.."),"runtime","apple-model-helper");
}
export function appleModelStatus({refresh=false}={}){
  if(process.platform!=="darwin")return {available:false,reason:"需要 Mac"};
  if(Number(os.release().split('.')[0])<25)return {available:false,reason:"Mac 本机 AI 需要 macOS 26 或更新版本，请选择其他纠正模式"};
  if(!refresh && availabilityCache && Date.now()-availabilityCache.at<15000)return availabilityCache.value;
  const helper=helperPath();
  let value={available:false,reason:"本机 AI 组件未安装"};
  if(fs.existsSync(helper)){
    const result=spawnSync(helper,["--status"],{encoding:"utf8",timeout:5000});
    try{value=JSON.parse(result.stdout);}catch{value={available:false,reason:"本机 AI 状态检查失败"};}
  }
  availabilityCache={at:Date.now(),value};
  return value;
}
export function completeAppleReview({system="",user="",signal,responseSchema}={}){
  if(signal?.aborted)return Promise.reject(new Error("cancelled"));
  const status=appleModelStatus();
  if(!status.available)return Promise.reject(new Error(status.reason));
  return new Promise((resolve,reject)=>{
    const child=spawn(helperPath(),[],{stdio:["pipe","pipe","pipe"]});
    let output="",error="",settled=false;
    const finish=(err,value)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener("abort",cancel);err?reject(err):resolve(value);};
    const cancel=()=>{child.kill();finish(new Error("cancelled"));};
    const timer=setTimeout(()=>{child.kill();finish(new Error("本机 AI 处理超时，请减少本次复核的条目。"));},90000);
    signal?.addEventListener("abort",cancel,{once:true});
    child.stdout.setEncoding("utf8");child.stderr.setEncoding("utf8");
    child.stdout.on("data",value=>{output+=value;});
    child.stderr.on("data",value=>{error+=value;});
    child.stdin.on("error",()=>{});
    child.on("error",err=>finish(err));
    child.on("close",code=>{
      if(code!==0)return finish(new Error(error.trim()||"本机 AI 未能完成处理。"));
      const text=output.trim().replace(/^\`\`\`(?:json)?\s*/,"").replace(/\s*\`\`\`$/,"");
      try{
        const parsed=JSON.parse(text);
        if(expectedIds.length){
          const ids=(parsed.decisions||[]).map(item=>item.id);
          if(ids.length!==expectedIds.length || new Set(ids).size!==ids.length || ids.some(id=>!expectedIds.includes(id)))throw new Error("id mismatch");
        }
        finish(null,text);
      }catch{finish(new Error("本机 AI 未返回有效结果，原字幕已保留。"));}
    });
    let schema=responseSchema, expectedIds=[];
    const differences=String(user).split("Differences:")[1];
    if(differences){
      try{expectedIds=JSON.parse(differences.trim()).map(item=>String(item.id));}catch{}
      if(expectedIds.length) schema={type:"object",properties:{decisions:{type:"array",minItems:expectedIds.length,maxItems:expectedIds.length,items:{type:"object",properties:{
        id:{type:"string",enum:expectedIds},decision:{type:"string",enum:["keep","cut","missing","unsure"]},confidence:{type:"string",enum:["high","medium","low"]},reason:{type:"string"}
      },required:["id","decision","confidence","reason"]}}},required:["decisions"]};
    }
    child.stdin.end(JSON.stringify({system,user,schema}));
  });
}
