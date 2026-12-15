import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/12-playback-engine.js',import.meta.url),'utf8');
const code=source.slice(source.indexOf('      function primeCutPrefetch('),source.indexOf('      function prepareCutPrefetch('));
test('standby starts before the cut and aligns its running clock without pausing',async()=>{
 let plays=0,commits=0;
 const video={readyState:4,seeking:false,currentTime:5,play(){plays++;return Promise.resolve();},pause(){throw Error('warm decoder must remain running');}};
 const pending={video,target:5,boundary:2};
 const context=vm.createContext({cutPrefetch:pending,state:{playing:true},gapPlayback:null,getActiveVideo:()=>({currentTime:1.5}),applyMediaPlaybackRate(){},commitCutPrefetch(){commits++;}});
 vm.runInContext(code,context);vm.runInContext('primeCutPrefetch()',context);assert.equal(plays,1);assert.equal(commits,0);
 await Promise.resolve();assert.equal(video.currentTime,4.5);assert.equal(pending.warmed,true);
 vm.runInContext('primeCutPrefetch()',context);assert.equal(plays,1);assert.equal(commits,0);
});
test('a stale warm-up promise cannot pause the decoder that has become active',async()=>{
 let resolve,pauses=0;
 const video={readyState:4,seeking:false,currentTime:5,play(){return new Promise(r=>resolve=r);},pause(){pauses++;}};
 const pending={video,target:5,boundary:2};
 const context=vm.createContext({cutPrefetch:pending,state:{playing:true},gapPlayback:null,getActiveVideo:()=>video,applyMediaPlaybackRate(){},commitCutPrefetch(){}});
 vm.runInContext(code,context);vm.runInContext('primeCutPrefetch();cutPrefetch=null',context);resolve();await Promise.resolve();assert.equal(pauses,0);
});
test('an obsolete warm-up cannot pause a replacement request using the same decoder',async()=>{
 let resolve,pauses=0;
 const video={readyState:4,seeking:false,currentTime:5,play(){return new Promise(r=>resolve=r);},pause(){pauses++;}};
 const context=vm.createContext({cutPrefetch:{video,target:5,boundary:2},state:{playing:true},gapPlayback:null,getActiveVideo:()=>({currentTime:1}),applyMediaPlaybackRate(){},commitCutPrefetch(){}});
 vm.runInContext(code,context);vm.runInContext('primeCutPrefetch();cutPrefetch={video:cutPrefetch.video,target:9,boundary:3}',context);resolve();await Promise.resolve();assert.equal(pauses,0);
});
test('warm handoff never exposes frames from inside the removed source range',()=>{
 const video={readyState:4,seeking:false,currentTime:4.98};
 const context=vm.createContext({cutPrefetch:{video,target:5,reached:true},state:{playing:true},gapPlayback:null});
 vm.runInContext(source.slice(source.indexOf('      function commitCutPrefetch('),source.indexOf('      function primeCutPrefetch(')),context);
 assert.equal(context.commitCutPrefetch(video),false);
});
