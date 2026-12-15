import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export function preferredWhisperModel({platform=process.platform,memoryBytes=os.totalmem()}={}) {
 return platform==='darwin' && memoryBytes>=24*1024**3 ? 'large-v3-q5' : 'turbo-q5';
}
export function bundledWhisperDirectory(){
 return path.join(process.env.CLIPASSIST_MEDIA_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../media'),'whisper-cli');
}
export function preferredWhisperReviewModel(){
 const candidates=preferredWhisperModel()==='large-v3-q5' ? [['large-v3-q5','ggml-large-v3-q5_0.bin',800000000],['turbo-q5','ggml-large-v3-turbo-q5_0.bin',400000000]] : [['turbo-q5','ggml-large-v3-turbo-q5_0.bin',400000000]];
 for(const [id,file,minimum] of candidates){try{if(fs.statSync(path.join(bundledWhisperDirectory(),file)).size>=minimum)return 'whisper-'+id;}catch{}}
 return 'whisper-tiny';
}
