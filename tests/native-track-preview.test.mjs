import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {nativeTrackPreviewRanges} from '../core/editor_runtime/src/media/native-track-preview.mjs';
const source=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/12-playback-engine.js',import.meta.url),'utf8');
const code=source.slice(0,source.indexOf('      let activeVideo = null;'));
function setup(){
 const clips=[{id:'a',path:'/source.mp4',url:'/asset/source',videoCodec:'h264',trackId:'video',start:0,end:2,sourceStart:0,sourceEnd:2},{id:'b',path:'/source.mp4',url:'/asset/source',videoCodec:'h264',trackId:'video',start:2,end:4,sourceStart:3,sourceEnd:5}];
 const state={videoLayers:clips,projectId:'real',avLinked:true,video:{path:'/source.mp4'}};
 const ctx=vm.createContext({state,mainClips:()=>[],editRate:c=>(c.sourceEnd-c.sourceStart)/(c.end-c.start),nativeLayerAudioBinding:()=>({}),setTimeout,clearTimeout,schedulePreviewRender(){},renderPreviewObjects(){},window:{native:{prepareNativeTrackPreview:async()=>({ok:true,value:{url:'/asset/joined'}})}}});vm.runInContext(code,ctx);return {ctx,state,clips};
}
test('same-track source cuts map into one continuous decoder without changing editable source handles',()=>{
 const {ctx,clips}=setup(),before=JSON.stringify(clips);const projected=ctx.nativeTrackPreviewClip(clips[1],{url:'/asset/joined'});
 assert.equal(projected.sourceStart,2);assert.equal(projected.sourceEnd,4);assert.equal(projected._previewOriginal,clips[1]);assert.equal(projected.url,'/asset/joined');assert.equal(JSON.stringify(clips),before);
});
test('overlaps, gaps, separate audio, mixed files and retimed clips retain the original playback path',()=>{
 for(const mutate of [s=>s.videoLayers[1].start=1.9,s=>s.videoLayers[1].start=2.1,s=>s.avLinked=false,s=>s.videoLayers[1].path='/other.mp4',s=>s.videoLayers[1].sourceEnd=6,s=>s.videoLayers[1].trackId='overlay']){
  const {ctx,state}=setup();mutate(state);assert.equal(ctx.nativeTrackPreviewPlan(),null);
 }
});
test('an edit or undo changes the preview key; a completed background cache cannot replace a running take',async()=>{
 const {ctx,state}=setup();const before=ctx.nativeTrackPreviewPlan().key;await ctx.ensureNativeTrackPreview();assert.equal(ctx.currentNativeTrackPreview().url,'/asset/joined');
 state.playing=true;assert.equal(ctx.currentNativeTrackPreview(),null);state.playing=false;
 state.videoLayers[1].sourceStart=4;state.videoLayers[1].sourceEnd=6;assert.notEqual(ctx.nativeTrackPreviewPlan().key,before);assert.equal(ctx.currentNativeTrackPreview(),undefined);
 state.videoLayers[1].sourceStart=3;state.videoLayers[1].sourceEnd=5;assert.equal(ctx.currentNativeTrackPreview().url,'/asset/joined');
});
test('native assembly rejects invalid ranges before creating a media process',()=>{
 for(const ranges of [[],[[0,1]],[[0,1],[-1,2]],[[0,1],[NaN,3]],[[0,1],[4,3]]])assert.throws(()=>nativeTrackPreviewRanges({ranges}));
 assert.deepEqual(nativeTrackPreviewRanges({ranges:[[0,2],[3,5]]}),[[0,2],[3,5]]);
});
test('preparing preview shares the existing play request generation instead of invalidating its own start',()=>{
 const start=source.indexOf('        stopComparisonPreview();\n        const preparationRequest=');
 assert.ok(start>=0);assert.match(source.slice(start,start+450),/const preparationRequest=request;/);
});

test('a missing native cache falls back to source media instead of retrying the broken movie',async()=>{
 const {ctx}=setup();await ctx.ensureNativeTrackPreview();assert.ok(ctx.currentNativeTrackPreview());ctx.failNativeTrackPreview();assert.equal(ctx.currentNativeTrackPreview(),null);
});
