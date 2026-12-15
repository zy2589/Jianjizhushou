import {recordGeneratedCache} from '../generated-cache-index.mjs';
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn, spawnSync, execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  analyzePauseFrames,
  mergeRanges,
  samplesToFrames,
  waveformPeaks,
  waveformChannelPeaks,
} from "../pausecut.mjs";
import { mediaBinary, supportRoot, probeMedia, probeMediaAsync, run } from "./core.mjs";

const execFileAsync = promisify(execFile);

export async function extractAudioSamples(
  inputPath,
  sampleRate = 8000,
  lowPriority = false,
  channels = 1,
  options = {},
) {
  const bytes = await run(mediaBinary("ffmpeg"), [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-i",
    inputPath,
    "-vn",
    "-ac",
    String(Math.max(1, Math.min(2, Number(channels) || 1))),
    "-ar",
    String(sampleRate),
    "-f",
    "f32le",
    "pipe:1",
  ], { lowPriority, ...options });
  return new Float32Array(
    bytes.buffer,
    bytes.byteOffset,
    Math.floor(bytes.byteLength / 4),
  );
}

export async function analyzeWaveform(inputPath, points = 1800, options = {}) {
  const count=Math.max(600,Math.min(180000,Number(points)||1800));
  const stat=fs.statSync(inputPath);
  const identity=crypto.createHash('sha256').update(JSON.stringify([path.resolve(inputPath),stat.size,stat.mtimeMs,count,'stream-stereo-v1'])).digest('hex');
  const directory=path.join(supportRoot(),'previews','waveforms');fs.mkdirSync(directory,{recursive:true});
  const cache=path.join(directory,identity+'.json');
  recordGeneratedCache(supportRoot(),cache,[inputPath]);
  try{const saved=JSON.parse(fs.readFileSync(cache,'utf8'));if(Array.isArray(saved)&&saved.length<=count)return saved;}catch{}
  const duration=Number(options.duration)||(await probeMediaAsync(inputPath,{signal:options.signal})).duration;
  if(!(duration>0))return [];
  const bucket=Math.max(1,Math.ceil(duration*6000/count)),peaks=[];
  let frame=0,carry=Buffer.alloc(0);
  const consume=chunk=>{
    const data=carry.length?Buffer.concat([carry,chunk]):chunk;
    const complete=data.length-data.length%8;
    for(let offset=0;offset<complete;offset+=8,frame++){
      const index=Math.min(count-1,Math.floor(frame/bucket));
      const row=peaks[index] ||= [1,-1,1,-1];
      for(let channel=0;channel<2;channel++){
        const value=data.readFloatLE(offset+channel*4)||0;
        row[channel*2]=Math.min(row[channel*2],value);row[channel*2+1]=Math.max(row[channel*2+1],value);
      }
    }
    carry=Buffer.from(data.subarray(complete));
  };
  await run(mediaBinary('ffmpeg'),['-nostdin','-v','error','-threads','2','-i',inputPath,'-vn','-ac','2','-ar','6000','-f','f32le','pipe:1'],{lowPriority:true,signal:options.signal,onStdout:consume});
  const result=peaks.map(row=>row.map(value=>Number(value.toFixed(4))));
  const temporary=cache+'.'+crypto.randomUUID()+'.tmp';
  try{fs.writeFileSync(temporary,JSON.stringify(result));fs.renameSync(temporary,cache);}finally{fs.rmSync(temporary,{force:true});}
  return result;
}

export async function analyzeWaveformRange(inputPath, start = 0, duration = 8) {
  const from = Math.max(0, Number(start) || 0);
  const length = Math.max(0.02, Math.min(8, Number(duration) || 8));
  const bytes = await run(mediaBinary("ffmpeg"), [
    "-hide_banner", "-loglevel", "error", "-nostdin", "-ss", String(from),
    "-i", inputPath, "-t", String(length), "-vn", "-ac", "2", "-ar", "48000",
    "-af", "aresample=48000:async=1:first_pts=0,apad", "-f", "f32le", "pipe:1",
  ], { lowPriority: true });
  const samples = new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4));
  const actualDuration = samples.length / 96000;
  return { start: from, duration: actualDuration,
    waveform: actualDuration > 0 ? waveformChannelPeaks(samples, Math.max(1, Math.ceil(actualDuration * 6000)), 2) : [] };
}

export async function analyzePauses(inputPath, options = {}) {
  const info = probeMedia(inputPath);
  const samples = await extractAudioSamples(inputPath, 8000);
  const frames = samplesToFrames(samples, 8000, 20);
  const analysis = analyzePauseFrames(frames, options);
  return {
    ...analysis,
    duration: info.duration,
    outputDuration: Math.max(
      0,
      info.duration -
        analysis.removals.reduce((sum, range) => sum + range.duration, 0),
    ),
    waveform: waveformPeaks(
      samples,
      Math.max(1200, Math.min(24000, Math.round(info.duration * 60))),
    ),
  };
}
