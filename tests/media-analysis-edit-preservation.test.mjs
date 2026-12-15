import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const library=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/04-asset-library.js',import.meta.url),'utf8');
const code=library.slice(library.indexOf('      function applyMediaAnalysisResult('),library.indexOf('      async function watchMediaAnalysis('));
test('background probing preserves edited source ranges while expanding an untouched import',()=>{
 const trimmed={path:'/source',start:5,end:15,sourceStart:3,sourceEnd:13,analysisPending:true};
 const untouched={path:'/source',start:20,end:23,sourceStart:0,analysisPending:true};
 const materialized={path:'/source',start:40,end:60,sourceStart:0,analysisPending:true,preserveTimelineOnAnalysis:true};
 const state={libraryAssets:[],videoLayers:[trimmed,untouched,materialized],audioAssets:[],video:null,audio:{speed:1}};
 const ctx=vm.createContext({state,mediaList(){},scheduleTimelineRender(){},schedulePreviewRender(){},queueAutosave(){}});vm.runInContext(code,ctx);
 ctx.applyMediaAnalysisResult('/source',{duration:234.176});
 assert.equal(trimmed.end,15);assert.equal(trimmed.sourceEnd,13);assert.equal(trimmed.analysisPending,false);
 assert.equal(materialized.end,60);assert.equal(untouched.end,254.176);
});
const playback=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/12-playback-engine.js',import.meta.url),'utf8');
const metadata=playback.slice(playback.indexOf('        v.onloadedmetadata = () => {'),playback.indexOf('        v.onseeked = () => {'));
test('WebKit video-only duration cannot replace the established container edit clock',()=>{
 const v={duration:234.1,dataset:{sourceUrl:'original'}};
 const state={video:{duration:234.176},sourceDuration:234.176};let restored=0;
 const ctx=vm.createContext({v,state,cutPrefetch:null,getActiveVideo:()=>v,previewVideoUrl:()=> 'original',restorePrimaryFrame(){restored++;},recomputeContentDuration(){throw Error('must not rewrite edit duration');}});
 vm.runInContext(metadata,ctx);v.onloadedmetadata();assert.equal(state.sourceDuration,234.176);assert.equal(restored,1);
});
