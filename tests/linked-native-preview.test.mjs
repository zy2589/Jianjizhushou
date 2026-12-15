import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {editRate} from '../core/editor_runtime/src/edit-decisions.mjs';
const source=fs.readFileSync(process.env.CLIPASSIST_AUDIO_ROUTING_SOURCE || new URL('../core/editor_runtime/src/ui/scripts/12-playback-engine.js',import.meta.url),'utf8');
function setup(){
 const video={id:'v',path:'/source.mp4',url:'/asset/video',audioCodec:'aac',trackId:'video',start:0,end:5,sourceStart:10,sourceEnd:15,linkGroupId:'pair'};
 const audio={...video,id:'a',trackId:'audio',linkedVideoId:'v',volume:.7};
 const state={avLinked:true,audio:{speed:1,volume:.5},audioAssets:[audio],videoLayers:[video],trackVisibility:{},audioMutes:[],currentTime:2};
 const ctx=vm.createContext({state,editRate,isTrackAudible:()=>true,window:{},clipFadeGain:()=>1});
 vm.runInContext(source.slice(source.indexOf('      function nativeLayerAudioBinding('),source.indexOf('      function previewAudioPlayer(')),ctx);
 return {ctx,state,video,audio};
}
test('linked source audio shares its video decoder and honors volume without a second audio clock',()=>{
 const s=setup();assert.equal(s.ctx.nativeLayerAudioBinding(s.video),s.audio);assert.equal(s.ctx.nativeLayerAudioGain(s.video,s.audio),.35);
 s.audio.muted=true;assert.equal(s.ctx.nativeLayerAudioGain(s.video,s.audio),0);
 s.audio.muted=false;s.state.audioMutes=[{start:1,end:3}];assert.equal(s.ctx.nativeLayerAudioGain(s.video,s.audio),0);
 assert.equal(s.ctx.nativeLayerAudioGain(s.video,s.audio,6),0);
});
test('separate, processed or time-shifted sound retains its own audio source',()=>{
 for(const mutate of [s=>s.audio.path='/voice.wav',s=>s.audio.start=.1,s=>s.audio.sourceStart=11,s=>s.audio.playbackAudioUrl='/denoised',s=>s.audio.fxRack=[{}],s=>s.state.denoiseEnabled=true&& (s.state.denoisedAudio={url:'/processed'}),s=>s.video.missing=true,s=>s.video.audioCodec='',s=>s.state.trackVisibility.video=false]){
  const s=setup();mutate(s);assert.equal(s.ctx.nativeLayerAudioBinding(s.video),null);
 }
});
test('a muted or solo-excluded audio track cannot leak through a linked video',()=>{
 const s=setup();s.ctx.isTrackAudible=()=>false;assert.equal(s.ctx.nativeLayerAudioGain(s.video,s.audio),0);
});
test('ambiguous link groups do not double the same source audio',()=>{
 const s=setup();s.state.audioAssets.push({...s.audio,id:'a2'});assert.equal(s.ctx.nativeLayerAudioBinding(s.video),null);
});

test('unlinking selection alone preserves the aligned native soundtrack',()=>{
 const s=setup();s.state.avLinked=false;
 assert.equal(s.ctx.nativeLayerAudioBinding(s.video),s.audio);
 assert.equal(s.ctx.nativeLayerAudioGain(s.video,s.audio),.35);
});
test('audio-only edge trims retain a shared decoder but gate sound to the trimmed range',()=>{
 const s=setup();s.state.avLinked=false;s.audio.start=1;s.audio.sourceStart=11;s.audio.end=4;s.audio.sourceEnd=14;
 assert.equal(s.ctx.nativeLayerAudioBinding(s.video),s.audio);
 for(const time of [0,.999,4,4.5])assert.equal(s.ctx.nativeLayerAudioGain(s.video,s.audio,time),0);
 assert.equal(s.ctx.nativeLayerAudioGain(s.video,s.audio,1),.35);
 assert.equal(s.ctx.nativeLayerAudioGain(s.video,s.audio,3.999),.35);
 s.audio.sourceStart=11.1;assert.equal(s.ctx.nativeLayerAudioBinding(s.video),null);
});
test('moving audio beyond its video or changing its speed requires independent playback',()=>{
 for(const change of [s=>{s.audio.start=-1;s.audio.sourceStart=9;},s=>s.audio.end=6,s=>s.audio.sourceEnd=20]){
  const s=setup();change(s);assert.equal(s.ctx.nativeLayerAudioBinding(s.video),null);
 }
});
