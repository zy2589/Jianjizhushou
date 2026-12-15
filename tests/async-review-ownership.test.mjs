import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/15-ai-review-polish.js',import.meta.url),'utf8');
const review=source.slice(source.indexOf('      function captureCaptionReviewContext'),source.indexOf('      function selectIssue'));
function fixture(){
 let session=1,release,snapshots=0;
 const gate=new Promise(r=>release=r),elements=new Map();
 const $=id=>{if(!elements.has(id))elements.set(id,{value:id==='scriptText'?'Correct script':'ht',style:{},firstElementChild:{style:{}}});return elements.get(id);};
 const state={projectId:'a',video:{path:'/a'},sourceDuration:2,captions:[{text:'original'}],issues:[{id:'i'}],matchIssues:[],reviewCaptions:[]};
 const context=vm.createContext({state,$,currentProjectSessionRevision:()=>session,manuscriptSourceClips:()=>[{path:state.video.path}],window:{native:{reviewScriptIssues:()=>gate}},unwrap:x=>x,updateAiReviewButton(){},autoCaptionSourcePath:()=>state.video.path,snapshot(){snapshots++;},bindMatchedReviewSources:x=>x,renderAll(){},toast(){}});
 vm.runInContext(review,context);
 return {context,state,$,release,advanceSession:()=>session++,snapshots:()=>snapshots};
}
for(const change of ['switch','reopen','script','captions'])test(`AI review ignores a delayed result after ${change}`,async()=>{
 const f=fixture(),pending=f.context.reviewScriptWithAi('natural');
 if(change==='switch'){f.state.projectId='b';f.state.video.path='/b';}
 if(change==='reopen')f.advanceSession();
 if(change==='script')f.$('scriptText').value='Edited correct script';
 if(change==='captions')f.state.captions[0].text='Edited subtitle';
 f.release({issues:[{id:'stale'}],reviewCaptions:[{type:'mismatch',text:'stale'}]});
 assert.equal(await pending,null);assert.equal(f.snapshots(),0);assert.equal(f.state.issues[0].id,'i');assert.equal(f.state.reviewCaptions.length,0);
});
test('unchanged project accepts the completed AI review without replacing its subtitles',async()=>{
 const f=fixture(),pending=f.context.reviewScriptWithAi('natural');
 f.release({issues:[{id:'new'}],reviewCaptions:[{type:'mismatch',text:'review'}],judgeSummary:{}});
 assert.ok(await pending);assert.equal(f.snapshots(),1);assert.equal(f.state.issues[0].id,'new');assert.equal(f.state.captions[0].text,'original');
});
test('global polish stops after a tab switch while waiting for caption polishing',async()=>{
 const code=source.slice(source.indexOf('      async function runGlobalPolish'),source.indexOf('      function applySelectedPauseGaps'));
 let release,reviewCalls=0;const gate=new Promise(r=>release=r),state={projectId:'a',captions:[{text:'A'}],matchIssues:[{}],issues:[]};
 const context=vm.createContext({state,$:()=>({}),currentProjectSessionRevision:()=>1,reviewScriptWithAi:async()=>({plan:{}}),captureCaptionReviewContext:()=>({isCurrent:()=>state.projectId==='a'}),window:{native:{polishCaptions:()=>gate,pauseGapPlan(){reviewCalls++;}}},unwrap:x=>x,updateAiReviewButton(){},toast(){}});
 vm.runInContext(code,context);const pending=context.runGlobalPolish();await new Promise(r=>setImmediate(r));state.projectId='b';state.captions=[{text:'B'}];release({captions:[{text:'stale A'}]});await pending;assert.equal(state.captions[0].text,'B');assert.equal(reviewCalls,0);
});
test('close checks use the platform-aware export status contract',async()=>{
 const core=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/01-core-state.js',import.meta.url),'utf8');
 const code=core.slice(core.indexOf('      window.prepareDesktopClose ='),core.indexOf('      async function refreshProjectCover'));
 const calls=[],context=vm.createContext({window:{},state:{exportBackend:'mlt',exportJobId:'job'},$:()=>null,nativeCall:async(...args)=>{calls.push(args);return {state:'done'};},flushAutoSave:async()=>{}});vm.runInContext(code,context);assert.equal((await context.window.prepareDesktopClose()).ok,true);assert.deepEqual(calls,[['exportStatus','job']]);
});
for(const kind of ['manual','choice'])test(`a pending ${kind} subtitle dialog cannot replace text in another project`,async()=>{
 const start=kind==='manual'?'      async function manuallyEditReviewCaption':'      async function chooseMismatchVersion';
 const end=kind==='manual'?'      function replaceReviewWithSpoken':'      function chooseMismatchResolution';
 const code=source.slice(source.indexOf(start),source.indexOf(end));let release,replacements=0;
 const gate=new Promise(r=>release=r),state={projectId:'a',reviewCaptions:[{id:'same-id',type:'mismatch'}]};
 const context=vm.createContext({state,captureCaptionReviewContext:()=>({isCurrent:()=>state.projectId==='a'}),openRenameProjectDialog:()=>gate,chooseMismatchResolution:()=>gate,isTrackLocked:()=>false,replaceReviewCaption(){replacements++;},toast(){}});
 vm.runInContext(code,context);const pending=kind==='manual'?context.manuallyEditReviewCaption('same-id'):context.chooseMismatchVersion('same-id');state.projectId='b';release(kind==='manual'?'new text':'expected');await pending;assert.equal(replacements,0);
});
test('a failed polish request after switching tabs cannot continue into the new project',async()=>{
 const code=source.slice(source.indexOf('      async function runGlobalPolish'),source.indexOf('      function applySelectedPauseGaps'));
 let reject,nextCalls=0;const gate=new Promise((_,r)=>reject=r),state={projectId:'a',captions:[{text:'A'}],matchIssues:[{}],issues:[]};
 const context=vm.createContext({state,$:()=>({}),currentProjectSessionRevision:()=>1,reviewScriptWithAi:async()=>({plan:{}}),captureCaptionReviewContext:()=>({isCurrent:()=>state.projectId==='a'}),window:{native:{polishCaptions:()=>gate,pauseGapPlan(){nextCalls++;}}},unwrap:x=>x,updateAiReviewButton(){},toast(){}});vm.runInContext(code,context);
 const pending=context.runGlobalPolish();await new Promise(r=>setImmediate(r));state.projectId='b';reject(Error('request failed'));await pending;assert.equal(nextCalls,0);
});
