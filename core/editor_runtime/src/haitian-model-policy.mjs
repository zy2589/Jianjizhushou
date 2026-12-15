import fs from 'node:fs';
import path from 'node:path';
import {bundledWhisperDirectory,preferredWhisperModel} from './whisper-model-policy.mjs';

// A separate fine-tuned checkpoint, not a merge of Whisper and Qwen weights.
// Only expose it after the matching Mac bundle actually contains the model.
export const HAITIAN_WHISPER_MODEL = {
  id:'ayira-ht-q8',file:'ggml-ayira-large-v2-ht-q8_0.bin',
  label:'海地语专用 · Ayira Large v2 Q8',
  hint:'海地语专用微调模型，保留词级时间戳；不确定的拼写、分词和错句仍需复听核对。原有 Whisper 可随时切回。',
  sizeLabel:'约 1.7GB',minBytes:1_400_000_000,
  language:'ht',englishOnly:false,haitianOnly:true,dtwPreset:'LargeV2',
  recommended:false,bundledOnly:true,retakeSeconds:20,retakeOverlap:2,
};

export function bundledHaitianModelAvailable(directory=bundledWhisperDirectory()) {
  const file=path.join(directory,HAITIAN_WHISPER_MODEL.file);
  let fd;
  try {
    if(!fs.statSync(file).isFile() || fs.statSync(file).size<=HAITIAN_WHISPER_MODEL.minBytes)return false;
    fd=fs.openSync(file,'r');const header=Buffer.alloc(4);
    return fs.readSync(fd,header,0,4,0)===4 && header.readUInt32LE(0)===0x67676d6c;
  } catch {return false;}
  finally {if(fd!==undefined)fs.closeSync(fd);}
}

export function preferredHaitianWhisperModel(hardware) {
  const platform=hardware?.platform || process.platform;
  return platform==='darwin' && bundledHaitianModelAvailable()
    ? HAITIAN_WHISPER_MODEL.id : preferredWhisperModel(hardware);
}
