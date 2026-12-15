import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import {previewTimelineMatches} from '../core/editor_runtime/src/media/preview-proxy.mjs';
const source=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/12-playback-engine.js',import.meta.url),'utf8');
const extract=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b));
test('slow playback keeps the standby alive until after its wall-clock boundary',()=>{
 const ctx=vm.createContext({});vm.runInContext(extract('      function cutPrefetchTimeout(','      function prepareCutPrefetch('),ctx);
 assert.equal(ctx.cutPrefetchTimeout(2,1.5,.25),3200);assert.equal(ctx.cutPrefetchTimeout(2,1.5,2),1450);assert.equal(ctx.cutPrefetchTimeout(null,0,1),1200);
});
test('a reached cut with an expired standby seeks past the deleted range once',()=>{
 let sought=null,resumed=0;const active={paused:true,play(){resumed++;}};
 const pending={target:5,reached:true,video:{pause(){},style:{}}};
 const ctx=vm.createContext({cutPrefetch:pending,state:{playing:true},gapPlayback:null,getActiveVideo:()=>active,
 resetCutPrefetch(){ctx.cutPrefetch=null;},seekTimeline(time){sought=time;},mapSourceTime:()=>2,syncPreviewAudio(){}});
 vm.runInContext(extract('      function expireCutPrefetch(','      function syncPreviewLayerAfterSwap('),ctx);
 ctx.expireCutPrefetch(pending);assert.equal(sought,2);assert.equal(resumed,0);
 ctx.expireCutPrefetch(pending);assert.equal(resumed,0);
});
const timeline=(times,start=0)=>({packets:times.map(pts_time=>({pts_time})),format:{start_time:start}});
test('proxy validation preserves VFR PTS and B-frame presentation order',()=>{
 assert.equal(previewTimelineMatches(timeline([0,.12,.04,.07]),timeline([0,.04,.07,.12])),true);
 assert.equal(previewTimelineMatches(timeline([0,.04,.07,.12]),timeline([0,.04,.08,.12])),false);
 assert.equal(previewTimelineMatches(timeline([0,.04,.07]),timeline([0,.04])),false);
});
test('proxy validation accounts for container origins but rejects a shifted video track',()=>{
 assert.equal(previewTimelineMatches(timeline([10,10.04],10),timeline([0,.04],0)),true);
 assert.equal(previewTimelineMatches(timeline([10,10.04],9),timeline([0,.04],0)),false);
 assert.equal(previewTimelineMatches(timeline(['N/A']),timeline([0])),false);
});
test('preview stop diagnostics are bounded and record transport state without media paths',()=>{
 const emitted=[],window={chrome:{webview:{postMessage:value=>emitted.push(value)}}};
 const state={currentTime:5,duration:10,script:'private manuscript',video:{path:'/private/movie.mp4'}};
 const ctx=vm.createContext({window,state,document:{hidden:false},getActiveVideo:()=>({readyState:4,seeking:false,src:'private-url'})});
 vm.runInContext(extract('      window.__clipAssistantRecordPreviewStop =','      function previewVideoUrl('),ctx);
 for(let i=0;i<25;i++)window.__clipAssistantRecordPreviewStop('user');
 assert.equal(window.__clipAssistantPreviewStops.length,20);
 const data=JSON.stringify(emitted);assert.equal(data.includes('private'),false);assert.equal(emitted[0].workflow,'preview');
 assert.equal(JSON.parse(emitted[0].message).reason,'user');
});
test('a primary source ending continues remaining composition tracks instead of jumping to the end',()=>{
 const video={currentTime:10},state={playing:true,currentTime:9.99,duration:20};let loops=0;
 const ctx=vm.createContext({state,primaryFrameLoad:null,gapPlayback:null,getActiveVideo:()=>video,mapSourceTime:t=>t,previewAtTimelineEnd:()=>false,
 mainClips:()=>[],performance:{now:()=>100},renderPreviewObjects(){},syncPreviewAudio(){},startPlaybackAnimationLoop(){loops++;},stopAtTimelineEnd(){throw Error('composition has not ended');}});
 vm.runInContext(extract('      function advanceAfterSourceEnd(','      function wireVideoEvents('),ctx);ctx.advanceAfterSourceEnd(video);
 assert.equal(state.currentTime,10);assert.equal(ctx.gapPlayback.gapEnd,20);assert.equal(loops,1);
 state.playing=false;ctx.gapPlayback=null;state.currentTime=5;ctx.advanceAfterSourceEnd(video);assert.equal(state.currentTime,5);
});
