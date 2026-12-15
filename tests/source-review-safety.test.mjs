import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
const tabs=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/20-project-tabs.js',import.meta.url),'utf8');
const core=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/01-core-state.js',import.meta.url),'utf8');
test('a tab switch during autosave cannot read the next tab as the original project',async()=>{
 const code=tabs.slice(tabs.indexOf('async function readOpenProjectMatchData'),tabs.indexOf('async function applyBackgroundOneClickResult'));
 let release;const gate=new Promise(resolve=>release=resolve);
 const a={id:'a',name:'A',revision:1,data:{script:'original A'}};
 const context=vm.createContext({state:{editorActive:true,projectId:'a',projectName:'A'},flushAutoSave:()=>gate,nativeCall:async()=>a,projectData:()=>({script:'current B'})});vm.runInContext(code,context);
 const pending=context.readOpenProjectMatchData('a');context.state.projectId='b';context.state.projectName='B';release();
 const result=await pending;assert.equal(result.name,'A');assert.equal(result.data.script,'original A');
});
test('missing main source is rejected even when a different video layer is readable',async()=>{
 const code=tabs.slice(tabs.indexOf('async function prepareSnapshotExport'),tabs.indexOf('async function exportAllOpenProjectSnapshots'));
 const context=vm.createContext({cloneProjectMatchData:structuredClone,nativeCall:async()=>[{path:'/overlay',exists:true}],withIsolatedProjectMatchState:(_,callback)=>callback(),state:{width:1080,height:1920},selectedExportFps:()=>30,exportContentEnd:()=>2,mainClips:()=>[{}],audioFxSignature:()=>'',denoiseSettingsSignature:()=>'',ensureAudioFxHumAnalysis(){throw Error('must not process unrelated source');}});vm.runInContext(code,context);
 await assert.rejects(context.prepareSnapshotExport({id:'p',data:{video:{path:'/missing'},videoLayers:[{path:'/overlay'}]}},{format:'mp4'}),/主视频源文件无法读取/);
});
test('processed audio reuse verifies effect settings and denoise enable state',()=>{
 const code=core.slice(core.indexOf('      function processedAudioCacheIsCurrent'),core.indexOf('      function audioFxSignature'));
 const context=vm.createContext({});vm.runInContext(code,context);
 const data={video:{path:'/source'},denoiseEnabled:false,denoise:{strength:.85}},signatures={configSignature:'denoise',fxSignature:'new-fx'};
 const cache={path:'/processed',sourcePath:'/source',configSignature:'denoise',includesAudioFx:true,fxSignature:'new-fx',denoiseWasEnabled:false};
 assert.equal(context.processedAudioCacheIsCurrent(cache,data,signatures),true);
 for(const change of [{fxSignature:'old-fx'},{denoiseWasEnabled:true},{denoiseWasEnabled:undefined},{sourcePath:'/other'}])assert.equal(context.processedAudioCacheIsCurrent({...cache,...change},data,signatures),false);
 assert.equal(context.processedAudioCacheIsCurrent({...cache,includesAudioFx:false,mode:'deepfilter',strength:.85},data,signatures),false);
});
test('repeated batch export does not submit a second job for an already exporting project',async()=>{
 const code=tabs.slice(tabs.indexOf('async function exportAllOpenProjectSnapshots'),tabs.indexOf("$('exportAllOpenProjects')?.addEventListener('click',exportAllOpenProjectSnapshots)"));
 const submissions=[],tasks=new Map();
 const context=vm.createContext({openTabsExportBusy:false,openTabsMatchBusy:false,captionAnalysisActive:false,state:{editorActive:false},window:{},openProjectTabs:[{id:'a'},{id:'b'}],openProjectBackgroundMatchJobs:tasks,openProjectBackgroundExportJobs:new Map([['existing',{jobId:'existing',projectId:'a',state:'exporting',progress:.5}]]),renderOpenProjectTabs(){},flushAutoSave:async()=>{},restoreAllExportPreferences:async()=>{},restoreExportDevice(){},$:()=>({value:'mp4'}),selectedExportDevice:()=> 'auto',selectedExportSpeed:()=>1,nativeCall:async(name,input)=>name==='loadProject'?{id:input,name:input}:({jobId:'new'}),prepareSnapshotExport:async record=>{submissions.push(record.id);return {outputPath:'/qa'}},monitorOpenProjectBackgroundExport(){},renderOpenProjectBackgroundExports(){},toast(){}});vm.runInContext(code,context);await context.exportAllOpenProjectSnapshots();
 assert.deepEqual(submissions,['b']);assert.equal(tasks.get('a').jobId,'existing');assert.equal(tasks.get('b').jobId,'new');
});
test('conditional background saves reject stale revisions and leave newer data intact',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'revision-guard-'));process.env.CLIPASSIST_SUPPORT_ROOT=root;
 try{
  const {createProject,loadProject,saveProjectSnapshot}=await import('../core/editor_runtime/src/project-store.mjs');
  const p=createProject({name:'QA',data:{script:'before'}});const newer=saveProjectSnapshot({projectId:p.id,data:{...p.data,script:'user changed'}});
  assert.ok(newer.revision>p.revision);
  assert.throws(()=>saveProjectSnapshot({projectId:p.id,expectedRevision:p.revision,data:{...p.data,script:'stale batch'}}),error=>error.code==='PROJECT_CHANGED');
  assert.equal(loadProject(p.id).data.script,'user changed');
  const saved=saveProjectSnapshot({projectId:p.id,expectedRevision:newer.revision,data:{...newer.data,script:'fresh batch'}});assert.equal(saved.revision,newer.revision+1);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('audio processing ownership expires on tab switches, parameter changes, and reopening the same project',()=>{
 const code=core.slice(core.indexOf('      function captureAudioProcessingContext'),core.indexOf('      function processedAudioCacheIsCurrent'));
 let session=1;
 const context=vm.createContext({state:{projectId:'a',video:{id:'v',path:'/a'},denoiseEnabled:true,audioFxScope:'track',denoise:{strength:.8}},currentProjectSessionRevision:()=>session,denoiseSettingsSignature:()=>JSON.stringify(context.state.denoise),audioFxSignature:()=> 'fx',cloneProjectMatchData:structuredClone,projectData:()=>structuredClone(context.state)});vm.runInContext(code,context);
 const captured=context.captureAudioProcessingContext(true);assert.equal(captured.isCurrent(),true);context.state.projectId='b';assert.equal(captured.isCurrent(),false);context.state.projectId='a';session++;assert.equal(captured.isCurrent(),false);
 const next=context.captureAudioProcessingContext();context.state.denoise.strength=.4;assert.equal(next.isCurrent(),false);assert.equal(next.data.denoise.strength,.8);
});
test('a denoise result finishing after a tab switch does not modify the new project',async()=>{
 const code=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/16-audio-denoise-workstation.js',import.meta.url),'utf8');
 const handler=code.slice(code.indexOf('      async function applyDenoiseToTrack'),code.indexOf('      function revertDenoisedTrack'));
 let release,callback;const gate=new Promise(resolve=>release=resolve);
 const context=vm.createContext({state:{projectId:'a',video:{path:'/a'},denoise:{strength:.8},denoisedAudio:null},captureAudioProcessingContext:()=>({projectId:'a',path:'/a',data:{denoise:{strength:.8}},isCurrent:()=>context.state.projectId==='a'}),ensureDemucsEngine:fn=>{callback=fn;},$:()=>({disabled:false,textContent:''}),nativeCall:()=>gate,toast(){},denoiseSettingsSignature:()=>'',syncAudioControls(){},syncPreviewAudio(){},queueAutosave(){}});vm.runInContext(handler,context);
 await context.applyDenoiseToTrack();const processing=callback();context.state.projectId='b';context.state.video.path='/b';release({path:'/a-processed'});await processing;assert.equal(context.state.denoisedAudio,null);
});
test('an audio FX result finishing after a tab switch does not modify the new project',async()=>{
 const code=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/08-audio-fx-rack.js',import.meta.url),'utf8');
 const handler=code.slice(code.indexOf('      async function applyAudioFxTrack'));
 let release;const gate=new Promise(resolve=>release=resolve);
 const context=vm.createContext({state:{projectId:'a',video:{path:'/a'},audioFxScope:'track',denoisedAudio:null},captureAudioProcessingContext:()=>({projectId:'a',path:'/a',data:{audioFxRack:[]},isCurrent:()=>context.state.projectId==='a'}),$:()=>({disabled:false,textContent:''}),ensureAudioFxHumAnalysis:async()=>{},withIsolatedProjectMatchState:(_,callback)=>callback(),audioFxPreviewSettings:()=>({}),nativeCall:()=>gate,toast(){},syncAudioControls(){},syncPreviewAudio(){},queueAutosave(){}});vm.runInContext(handler,context);
 const processing=context.applyAudioFxTrack();await new Promise(resolve=>setImmediate(resolve));context.state.projectId='b';context.state.video.path='/b';release({path:'/a-processed'});await processing;assert.equal(context.state.denoisedAudio,null);
});
