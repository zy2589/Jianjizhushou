import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const tabs=fs.readFileSync(process.env.CLIPASSIST_TABS_SOURCE || new URL('../core/editor_runtime/src/ui/scripts/20-project-tabs.js',import.meta.url),'utf8');
const batch=tabs.slice(tabs.indexOf('async function runOpenProjectBatchMatch'),tabs.indexOf("$('matchAllOpenProjects')?.addEventListener('click',()=>runOpenProjectBatchMatch())"));
const exports=tabs.slice(tabs.indexOf('async function exportAllOpenProjectSnapshots'),tabs.indexOf("$('exportAllOpenProjects')?.addEventListener('click',exportAllOpenProjectSnapshots)"));
const turn=()=>new Promise(resolve=>setImmediate(resolve));
function harness(){
 const calls=[],markers=new Map(),elements=new Map();let release;
 const gate=new Promise(resolve=>release=resolve);
 const records=['en','ht','fr'].map((language,i)=>({id:String(i),name:language,data:{projectId:String(i),manuscriptLanguage:language,creationLanguage:language,video:{path:'/qa/'+language},script:i===2?'':'Reference',sourceDuration:10}}));
 const $=id=>{if(!elements.has(id))elements.set(id,{textContent:'',value:'mp4'});return elements.get(id)};
 const context=vm.createContext({state:{editorActive:false},openProjectTabs:records,openTabsMatchBusy:false,openTabsMatchPreparing:false,openTabsExportBusy:false,projectTabSwitchBusy:false,captionAnalysisActive:false,window:{native:{startScriptAnalysis:async input=>{calls.push(input);return {jobId:input.projectSettings.projectId}},scriptAnalysisStatus:async()=>{await gate;return {state:'completed',result:{}}}}},
 $: $,unwrap:x=>x,openProjectBackgroundMatchJobs:markers,openProjectBackgroundExportJobs:new Map(),renderOpenProjectTabs(){},flushAutoSave:async()=>{},cloneProjectMatchData:structuredClone,
 withIsolatedProjectMatchState:(data,callback)=>callback(),isTrackLocked:()=>false,manuscriptSourceClips:()=>[{start:0,end:10,sourceStart:0,sourceEnd:10}],backgroundMatchContextSignature:JSON.stringify,
 nativeCall:async(name,id)=>{if(name==='loadProject')return records.find(r=>r.id===id);if(name==='startExport'){calls.push(id);return {jobId:id.id}}return {};},
 applyBackgroundMatchResult:async job=>({state:'completed',name:job.name}),applyBackgroundOneClickResult:async job=>({state:'completed',name:job.name}),toast(){},setTimeout:(fn)=>setTimeout(fn,1),
 restoreAllExportPreferences:async()=>{},restoreExportDevice(){},selectedExportDevice:()=> 'auto',selectedExportSpeed:()=>1,renderOpenProjectBackgroundExports(){},monitorOpenProjectBackgroundExport(){},
 prepareSnapshotExport:async record=>{calls.push({preparing:record.id});await gate;if(record.id==='2')throw Error('missing video');return {id:record.id};}});
 return {context,calls,markers,release};
}
for(const oneClick of [false,true])test(`${oneClick?'one-click edit':'matching'} submits every valid tab before any task finishes; skipped tabs keep a reason`,async()=>{
 const h=harness();vm.runInContext(batch,h.context);h.context.draft=oneClick?{lines:1,style:{fontSize:65}}:null;
 const running=vm.runInContext('runOpenProjectBatchMatch({oneClickDraft:draft})',h.context);
 for(let i=0;i<8;i++)await turn();
 assert.equal(h.calls.length,2);assert.deepEqual(h.calls.map(c=>c.projectSettings.manuscriptLanguage),['en','ht']);
 assert.ok(h.calls.every(call=>call.preserveRetakes===oneClick));assert.equal(h.markers.get('2').reason,'正确文案为空');
 h.release();await running;assert.equal(h.markers.get('0').state,'completed');assert.equal(h.markers.get('1').state,'completed');
});
test('export preparation begins for all tabs without activating each tab or waiting for another export',async()=>{
 const h=harness();vm.runInContext(exports,h.context);const running=vm.runInContext('exportAllOpenProjectSnapshots()',h.context);
 for(let i=0;i<8;i++)await turn();assert.deepEqual(h.calls.map(c=>c.preparing),['0','1','2']);
 h.release();await running;assert.equal(h.calls.filter(c=>c.id).length,2);assert.equal(h.markers.get('2').state,'failed');assert.equal(h.markers.get('2').reason,'missing video');
});
const playback=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/12-playback-engine.js',import.meta.url),'utf8');
test('preview samples inside the final frame while retaining blank space beyond the project',()=>{
 const code=playback.slice(playback.indexOf('      function previewSampleTime('),playback.indexOf('      function stopAtTimelineEnd('));
 const c=vm.createContext({state:{duration:10,currentTime:10},frameDuration:()=>1/30});vm.runInContext(code,c);
 assert.ok(c.previewSampleTime(10)<10);assert.equal(c.previewSampleTime(11),11);assert.equal(c.previewSampleTime(5),5);
});
test('quantized seek completion cannot repeatedly seek forever',()=>{
 const code=playback.slice(playback.indexOf('        v.onseeked ='),playback.indexOf('        v.onloadeddata ='));
 let writes=0,actual=.95;const video={get currentTime(){return actual},set currentTime(value){writes++;actual=value-.03},paused:true};
 const c=vm.createContext({v:video,cutPrefetch:null,state:{playing:false,previewSeekTarget:1},previewSeekRetries:0,getActiveVideo:()=>video,sourceFrameRate:()=>30,$:()=>({textContent:''}),renderPreviewObjects(){},primaryFrameLoad:null,restorePrimaryFrame(){},pendingPlayRequest:0,gapPlayback:null,beautyIsActive:()=>false,beautyFrameRequest:0});vm.runInContext(code,c);
 for(let i=0;i<6;i++)video.onseeked();assert.equal(writes,1);assert.equal(c.state.previewSeekTarget,null);
});

for(const oneClick of [false,true])test(`${oneClick?'edit':'match'} slow launch on one tab does not block progress or completion on another`,async()=>{
 const h=harness();let releaseFirst;const blocked=new Promise(r=>releaseFirst=r);
 h.context.window.native.startScriptAnalysis=async input=>{h.calls.push(input);const id=input.projectSettings.projectId;if(id==='0')await blocked;return {jobId:id};};
 h.context.window.native.scriptAnalysisStatus=async()=>({state:'completed',result:{}});
 vm.runInContext(batch,h.context);h.context.draft=oneClick?{lines:1}:null;
 const running=vm.runInContext('runOpenProjectBatchMatch({oneClickDraft:draft})',h.context);
 for(let i=0;i<20;i++)await new Promise(r=>setTimeout(r,2));
 assert.equal(h.calls.length,2);assert.equal(h.markers.get('1').state,'completed');
 assert.notEqual(h.markers.get('0').state,'completed');releaseFirst();await running;
 assert.equal(h.markers.get('0').state,'completed');
});
test('export with slow preparation on one tab still launches another tab',async()=>{
 const h=harness();let releaseFirst;const blocked=new Promise(r=>releaseFirst=r);
 h.context.prepareSnapshotExport=async record=>{h.calls.push({preparing:record.id});if(record.id==='0')await blocked;return {id:record.id};};
 vm.runInContext(exports,h.context);const running=vm.runInContext('exportAllOpenProjectSnapshots()',h.context);
 for(let i=0;i<12;i++)await turn();assert.equal(h.markers.get('1').state,'running');assert.equal(h.markers.get('0').state,'preparing');
 releaseFirst();await running;assert.equal(h.markers.get('0').state,'running');
});
test('a completed backend export is not skipped because its tab still says running',async()=>{
 const h=harness();h.context.openProjectBackgroundExportJobs.set('previous',{projectId:'0',jobId:'previous',state:'exporting'});
 const call=h.context.nativeCall;h.context.nativeCall=async(name,...args)=>name==='exportStatus'?{state:'completed',progress:1}:call(name,...args);
 vm.runInContext(exports,h.context);const running=vm.runInContext('exportAllOpenProjectSnapshots()',h.context);
 for(let i=0;i<14;i++)await turn();assert.ok(h.calls.some(c=>c.preparing==='0'));
 h.release();await running;assert.ok(h.calls.some(c=>c.id==='0'));
});
