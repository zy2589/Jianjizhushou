import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {editSourceClips} from '../core/editor_runtime/src/edit-decisions.mjs';
const clips=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/02-clips-model.js',import.meta.url),'utf8');
const playback=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/12-playback-engine.js',import.meta.url),'utf8');
test('a playback tick builds its clip geometry once and releases it before editing',()=>{
 let builds=0;
 const state={sourceDuration:20,removals:[{start:2,end:4}],manualCuts:[6],audio:{speed:1}};
 const ctx=vm.createContext({state,editSourceClips(...args){builds++;return editSourceClips(...args);}});
 vm.runInContext(clips.slice(0,clips.indexOf('      function bestClipOverlap(')),ctx);
 ctx.withMainClipSnapshot(()=>{const first=ctx.mainClips();for(let i=0;i<25;i++)assert.equal(ctx.mainClips(),first);});
 assert.equal(builds,1);
 state.removals.push({start:10,end:12});
 ctx.withMainClipSnapshot(()=>assert.equal(ctx.mainClips().at(-1).end,16));
 assert.equal(builds,2);
 assert.throws(()=>ctx.withMainClipSnapshot(()=>{ctx.mainClips();throw Error('test');}));
 state.audio.speed=2;assert.equal(ctx.mainClips().at(-1).end,8);
});
function handoff(fps,time){
 let swapped=0;
 const video={currentTime:time,readyState:4,seeking:false,style:{},play:()=>Promise.resolve()};
 const old={pause(){},style:{},dataset:{}};
 const ctx=vm.createContext({sourceFrameRate:()=>fps,cutPrefetch:{video,target:5,reached:true,url:'source'},state:{playing:true},gapPlayback:null,
 previewVideoUrl:()=> 'source',getActiveVideo:()=>old,resetCutPrefetch(){ctx.cutPrefetch=null;swapped++;},mapSourceTime:t=>t,
 applyMediaPlaybackRate(){},syncPreviewLayerAfterSwap(){},syncPreviewAudio(){}});
 vm.runInContext(playback.slice(playback.indexOf('      function commitCutPrefetch('),playback.indexOf('      function primeCutPrefetch(')),ctx);
 return {accepted:ctx.commitCutPrefetch(video),swapped};
}
test('cut handoff accepts a decoded frame at 24 fps without a repeated seek',()=>assert.equal(handoff(24,5.035).accepted,true));
test('cut handoff never shows deleted source frames or advances more than one frame',()=>{
 assert.equal(handoff(24,4.999).accepted,false);
 assert.equal(handoff(24,5.05).accepted,false);
 assert.equal(handoff(120,5.02).accepted,false);
});
test('a one-frame deletion at 120 fps is not ignored as a small time difference',()=>{
 const video={seeking:false,currentTime:1,addEventListener(){}};
 const ctx=vm.createContext({getActiveVideo:()=>video,skipDeadSource:()=>1+1/120,cutPrefetch:null,sourceSeekGeneration:0});
 vm.runInContext(playback.slice(playback.indexOf('      function jumpPlaybackSource('),playback.indexOf('      function startPlaybackAnimationLoop(')),ctx);
 assert.equal(ctx.jumpPlaybackSource(1),1+1/120);assert.equal(video.currentTime,1+1/120);
});
