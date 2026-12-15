import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {HAITIAN_WHISPER_MODEL,bundledHaitianModelAvailable,preferredHaitianWhisperModel} from '../core/editor_runtime/src/haitian-model-policy.mjs';
import {defaultProjectSpeechSettings,projectSpeechSettings} from '../core/editor_runtime/src/project-speech-policy.mjs';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'haitian-model-policy-'));
const originalMedia=process.env.CLIPASSIST_MEDIA_ROOT,originalSupport=process.env.CLIPASSIST_SUPPORT_ROOT;
process.env.CLIPASSIST_MEDIA_ROOT=root;process.env.CLIPASSIST_SUPPORT_ROOT=path.join(root,'support');
const directory=path.join(root,'whisper-cli'),model=path.join(directory,HAITIAN_WHISPER_MODEL.file);
fs.mkdirSync(directory);
test('an absent or incomplete specialist model cannot become the Haitian default',()=>{
 assert.equal(bundledHaitianModelAvailable(directory),false);assert.equal(defaultProjectSpeechSettings('ht',{platform:'darwin',memoryBytes:32*1024**3}).localModel,'large-v3-q5');
 fs.writeFileSync(model,'ggml');assert.equal(bundledHaitianModelAvailable(directory),false);
});
test('a complete specialist model appears only after a valid GGML header and expected size exist',()=>{
 const fd=fs.openSync(model,'w');fs.ftruncateSync(fd,HAITIAN_WHISPER_MODEL.minBytes+1);assert.equal(bundledHaitianModelAvailable(directory),false);
 const header=Buffer.alloc(4);header.writeUInt32LE(0x67676d6c);fs.writeSync(fd,header,0,4,0);fs.closeSync(fd);assert.equal(bundledHaitianModelAvailable(directory),true);
 assert.equal(preferredHaitianWhisperModel({platform:'darwin',memoryBytes:32*1024**3}),HAITIAN_WHISPER_MODEL.id);
 for(const language of ['en','fr'])assert.equal(defaultProjectSpeechSettings(language).engine,'deepgram');
 const ht=defaultProjectSpeechSettings('ht');assert.equal(ht.engine,'local');assert.equal(ht.localModel,HAITIAN_WHISPER_MODEL.id);
});
test('manually retaining the original Whisper model overrides the specialist default',()=>{
 const ht=projectSpeechSettings({creationLanguage:'ht',projectSpeechSettings:{engine:'local',localModel:'large-v3-q5',speechLanguage:'ht'}});assert.equal(ht.localModel,'large-v3-q5');
 assert.notEqual(preferredHaitianWhisperModel({platform:'win32',memoryBytes:32*1024**3}),HAITIAN_WHISPER_MODEL.id);
});
test('specialist catalog uses its own file and never attempts the generic Whisper download URL',async()=>{
 const {listLocalWhisperModels,startModelDownload}=await import('../core/editor_runtime/src/whisper.mjs');const specs=listLocalWhisperModels();const specialist=specs.find(x=>x.id===HAITIAN_WHISPER_MODEL.id);
 assert.equal(specialist.installed,true);assert.equal(specialist.url,'');assert.ok(specs.some(x=>x.id==='large-v3-q5'));
 assert.throws(()=>startModelDownload({model:HAITIAN_WHISPER_MODEL.id}),/Mac/);
 fs.unlinkSync(model);assert.ok(!listLocalWhisperModels().some(x=>x.id===HAITIAN_WHISPER_MODEL.id));
});
test.after(()=>{if(originalMedia===undefined)delete process.env.CLIPASSIST_MEDIA_ROOT;else process.env.CLIPASSIST_MEDIA_ROOT=originalMedia;if(originalSupport===undefined)delete process.env.CLIPASSIST_SUPPORT_ROOT;else process.env.CLIPASSIST_SUPPORT_ROOT=originalSupport;fs.rmSync(root,{recursive:true,force:true});});
test('specialist timestamp parsing cannot put decoded padding words on the last video frame',async()=>{
 const {parseWhisperJson}=await import('../core/editor_runtime/src/whisper.mjs');const file=path.join(root,'timestamps.json');fs.writeFileSync(file,JSON.stringify({transcription:[{text:'valè',offsets:{from:1000,to:1400}},{text:'laten',offsets:{from:14900,to:19000}},{text:'padding',offsets:{from:18000,to:18400}},{text:'zero',offsets:{from:14990,to:14990}}]}));
 const words=parseWhisperJson(file,15);assert.deepEqual(words.map(x=>x.text),['valè','laten']);assert.equal(words[1].end,15);assert.ok(words.every(x=>x.end>x.start&&x.end<=15));
});
test('dedicated retake mode has longer independent context without changing the original Whisper profile',()=>{
 assert.equal(HAITIAN_WHISPER_MODEL.retakeSeconds,20);assert.equal(HAITIAN_WHISPER_MODEL.retakeOverlap,2);
});
test('retake and specialist cache settings cannot reuse the ordinary six-second transcription cache',async()=>{
 const {default:vm}=await import('node:vm');const source=fs.readFileSync(new URL('../core/editor_runtime/src/whisper.mjs',import.meta.url),'utf8');const code=source.slice(source.indexOf('function transcriptCacheSettings'),source.indexOf('export { finalizeScriptAnalysis'));
 const context=vm.createContext({HAITIAN_WHISPER_MODEL,loadSpeechSettings:()=>({engine:'local',localModel:'large-v3-q5'})});vm.runInContext(code,context);
 const ordinary=context.transcriptCacheSettings('ht',{engine:'local',localModel:'large-v3-q5'}),retake=context.transcriptCacheSettings('ht',{engine:'local',localModel:'large-v3-q5'},{preserveRetakes:true}),special=context.transcriptCacheSettings('ht',{engine:'local',localModel:HAITIAN_WHISPER_MODEL.id});assert.notEqual(ordinary.pipelineVersion,retake.pipelineVersion);assert.notEqual(ordinary.pipelineVersion,special.pipelineVersion);
});
