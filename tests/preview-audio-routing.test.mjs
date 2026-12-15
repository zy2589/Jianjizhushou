import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/12-playback-engine.js',import.meta.url),'utf8');
const code=source.slice(source.indexOf('      let previewAudioContext ='),source.indexOf('      let previewAudioSyncGeneration ='));
function setup(){
 let created=0,resumed=0,lastGain;
 class AudioContext {
  constructor(){created++;this.state='suspended';this.currentTime=0;this.destination={};}
  createMediaElementSource(){return {connect(){}};}
  createGain(){return {connect(){},gain:{setTargetAtTime(value){lastGain=value;}}};}
  resume(){resumed++;this.state='running';return Promise.resolve();}
 }
 const media={volume:0,muted:true};
 const context=vm.createContext({window:{AudioContext},media,clamp:(v,a,b)=>Math.max(a,Math.min(b,v)),console});
 vm.runInContext(code,context);
 return {media,context,get created(){return created;},get resumed(){return resumed;},get gain(){return lastGain;}};
}
test('ordinary preview volume remains native and cannot be silenced by a suspended AudioContext',()=>{
 const s=setup();
 for(const gain of [0,.3,1]){vm.runInContext(`setPreviewMediaGain(media,${gain},false)`,s.context);assert.equal(s.media.volume,gain);assert.equal(s.media.muted,false);}
 vm.runInContext('setPreviewMediaGain(media,0,true)',s.context);
 assert.equal(s.created,0);assert.equal(s.media.muted,true);
});
test('amplified preview resumes an interrupted graph and keeps existing gain routing',()=>{
 const s=setup();vm.runInContext('setPreviewMediaGain(media,2,false)',s.context);
 assert.equal(s.created,1);assert.equal(s.gain,2);
 vm.runInContext("previewAudioContext.state='interrupted';setPreviewMediaGain(media,.5,false)",s.context);
 assert.equal(s.created,1);assert.equal(s.resumed,2);assert.equal(s.gain,.5);assert.equal(s.media.volume,1);
});

test('asynchronous audio activation keeps the native route until the graph is running',()=>{
 let connected=0,resolveResume;
 class AudioContext {
  constructor(){this.state='suspended';this.destination={};this.currentTime=0;}
  resume(){return new Promise(resolve=>{resolveResume=()=>{this.state='running';resolve();};});}
  createMediaElementSource(){connected++;return {connect(){}};}
  createGain(){return {connect(){},gain:{setTargetAtTime(){}}};}
 }
 const media={volume:0,muted:true};const context=vm.createContext({window:{AudioContext},media,console,clamp:(v,a,b)=>Math.max(a,Math.min(b,v))});
 vm.runInContext(code,context);vm.runInContext('setPreviewMediaGain(media,2,false)',context);
 assert.equal(connected,0);assert.equal(media.muted,false);assert.equal(media.volume,1);
 resolveResume();vm.runInContext('setPreviewMediaGain(media,2,false)',context);assert.equal(connected,1);
});

const syncCode=source.slice(source.indexOf('      function syncOneAudio('),source.indexOf('      const previewAudioLanes ='));
function audioSyncSetup(){
 const events=new Map();let currentTime=0,plays=0;
 const player={dataset:{sourceUrl:'original'},src:'original',readyState:0,seeking:false,paused:true,
  pause(){this.paused=true;},play(){plays++;this.paused=false;return Promise.resolve();},
  addEventListener(name,callback){events.set(name,callback);},
  get currentTime(){return currentTime;},set currentTime(value){currentTime=value;this.seeking=true;}};
 const state={playing:true},rates=[],failures=[];
 const context=vm.createContext({player,state,rulerScrub:false,pendingPlayRequest:0,previewAudioSyncGeneration:0,
  failPreviewAudio(error){failures.push(error);},setPreviewMediaGain(){},applyMediaPlaybackRate(media,rate){rates.push(rate);}});
 vm.runInContext(syncCode,context);
 return {player,state,context,rates,failures,setClock(value){currentTime=value;},get plays(){return plays;},sync(active,time=3){vm.runInContext(`syncOneAudio(player,${time},${active},{mappingKey:'clip'})`,context);},
  event(name){events.get(name)?.();}};
}
test('late decoder events cannot revive an independent track after routing is cancelled',()=>{
 const s=audioSyncSetup();s.sync(true);s.sync(false);s.player.readyState=4;
 for(const name of ['loadedmetadata','loadeddata','canplay','seeked'])s.event(name);
 assert.equal(s.plays,0);assert.equal(s.player.paused,true);
});
test('independent audio waits for metadata and positioning, then obeys pause during pending play',async()=>{
 const s=audioSyncSetup();s.sync(true);assert.equal(s.plays,0);
 s.player.readyState=4;s.event('loadedmetadata');assert.equal(s.player.seeking,true);assert.equal(s.plays,0);
 s.player.seeking=false;s.event('seeked');assert.equal(s.plays,1);
 s.state.playing=false;s.sync(true);await Promise.resolve();assert.equal(s.player.paused,true);
});
test('transport readiness gate prepositions audio without starting it',()=>{
 const s=audioSyncSetup();s.player.readyState=4;vm.runInContext('pendingPlayRequest=1',s.context);s.sync(true);
 s.player.seeking=false;s.event('seeked');assert.equal(s.plays,0);
 vm.runInContext('pendingPlayRequest=0',s.context);s.sync(true);assert.equal(s.plays,1);
});
test('a cold native play request is not repeatedly cancelled by an advancing master',()=>{
 const s=audioSyncSetup();s.player.readyState=4;s.sync(true);s.player.seeking=false;s.event('seeked');
 assert.equal(s.plays,1);s.sync(true,3.2);assert.equal(s.player.seeking,false);assert.equal(s.plays,1);assert.equal(s.player.paused,false);
});
test('steady small drift is corrected with bounded rate changes without another seek',async()=>{
 const s=audioSyncSetup();s.player.readyState=4;s.sync(true);s.player.seeking=false;s.event('seeked');await Promise.resolve();
 s.setClock(3.12);s.sync(true,3);assert.ok(s.rates.at(-1)>=.95&&s.rates.at(-1)<1);assert.equal(s.player.seeking,false);
 s.setClock(3);s.sync(true,3.12);assert.ok(s.rates.at(-1)>1&&s.rates.at(-1)<=1.05);assert.equal(s.player.seeking,false);
 s.setClock(3.12);s.sync(true,3.12);assert.equal(s.rates.at(-1),1);
});
test('audible decoder errors are surfaced while cancelled tracks stay silent',()=>{
 const s=audioSyncSetup();s.sync(true);s.player.error={code:4};s.event('error');assert.equal(s.failures.length,1);
 s.sync(false);s.event('error');assert.equal(s.failures.length,1);
});
test('running drift recovery seeks without stopping the native playback pipeline',async()=>{
 const s=audioSyncSetup();s.player.readyState=4;s.sync(true);s.player.seeking=false;s.event('seeked');await Promise.resolve();
 s.setClock(3);s.sync(true,3.5);assert.equal(s.player.seeking,true);assert.equal(s.player.paused,false);assert.equal(s.plays,1);
 s.player.seeking=false;s.event('seeked');assert.equal(s.player.paused,false);assert.equal(s.plays,1);
});
