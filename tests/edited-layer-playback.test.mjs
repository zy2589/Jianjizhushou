import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {editRate,editRipple} from '../core/editor_runtime/src/edit-decisions.mjs';

const source=fs.readFileSync(process.env.CLIPASSIST_PLAYBACK_SOURCE || new URL('../core/editor_runtime/src/ui/scripts/05-stage-objects.js',import.meta.url),'utf8');
const sync=source.slice(source.indexOf('      function syncLayerVideoElement('),source.indexOf('      function updateCaptionWordStates('));
const handlers=source.slice(source.indexOf('          el.onloadedmetadata = el.onloadeddata = el.onseeked = el.oncanplay ='),source.indexOf('          el.style.zIndex =',source.indexOf('          el.onloadedmetadata = el.onloadeddata = el.onseeked = el.oncanplay =')));

test('decoder events use the current edit mapping after a cached scene refresh',()=>{
  const old={id:'clip',start:10,end:20,sourceStart:10,sourceEnd:20};
  // Editing an earlier audio/subtitle range can ripple this retained clip.
  // Use the editor's actual ripple operation, which replaces clip objects.
  const edited=editRipple([old],5,-1)[0];
  const el={isConnected:true,readyState:4,seeking:false,dataset:{},style:{},_clipAssistantMedia:old};
  const targets=[];
  const context=vm.createContext({old,el,state:{audio:{speed:1},playing:false,currentTime:12,videoLayers:[edited]},
    window:{},rulerScrub:false,layerSeekHold:null,gapPlayback:null,
    previewSampleTime:()=>12,editRate,nativeLayerAudioBinding:()=>null,
    syncOneAudio:(_el,time)=>targets.push(time),syncLayerVideoVisibility(){},
    updateSelectionBox(){},schedulePreviewRender(){},$:()=>({clientWidth:100,clientHeight:100})});
  vm.runInContext(sync+'\n{ const item=old; '+handlers+' }',context);
  context.syncLayerVideoElement(el,edited);
  assert.equal(targets.at(-1),13);
  for(const name of ['onloadedmetadata','onloadeddata','onseeked','oncanplay']) {
    el[name]();
    assert.equal(targets.at(-1),13,`${name} restored the obsolete source position`);
  }
  assert.equal(el._clipAssistantMedia,edited);
});

test('mapping changes invalidate prepared scenes even when clip IDs stay the same',()=>{
  const start=source.indexOf('        const sceneKey = JSON.stringify(');
  const code=source.slice(start,source.indexOf('        // `activeVideoLayers`',start));
  const key=clip=>vm.runInNewContext('(()=>{'+code+'return sceneKey;})()',{
    state:{video:{url:'source'},trackVisibility:{},trackOrder:['video'],spliceRegions:[],selected:{}},
    activeMainClip:null,activeMainTrack:'video',activeVideoLayers:[clip],
    previewScene:{visibleVideoLayers:[]},activeImages:[],activeTitles:[],caption:null,review:null,
    selectionKey:()=>'',editRate:()=>1});
  const clip={id:'standby',url:'source',start:10,end:20,sourceStart:10,sourceEnd:20};
  for(const change of [{start:9},{end:21},{sourceStart:11},{sourceEnd:21},{url:'new-source'},{speed:2}])
    assert.notEqual(key(clip),key({...clip,...change}),JSON.stringify(change));
});

test('blade-only cuts with floating point roundoff retain the same playback identity',()=>{
 const clips=[
  {id:'a',url:'source',start:11.366666666666667,end:14.366666666666667,sourceStart:11.9,sourceEnd:14.9},
  {id:'b',url:'source',start:14.366666666666667,end:16.366666666666667,sourceStart:14.9,sourceEnd:16.9},
  {id:'c',url:'source',start:16.366666666666667,end:71.56666666666666,sourceStart:16.9,sourceEnd:72.1},
 ];
 const keys=[],el={readyState:4,seeking:false,dataset:{},style:{}};
 const state={audio:{speed:1},previewUseOriginal:true,playing:true,videoLayers:[],currentTime:0};
 const ctx=vm.createContext({state,window:{},rulerScrub:false,layerSeekHold:null,gapPlayback:null,editRate,
  previewSampleTime:()=>state.currentTime,nativeLayerAudioBinding:()=>null,
  syncOneAudio:(_el,_time,_active,options)=>keys.push(options.mappingKey),syncLayerVideoVisibility(){}});
 vm.runInContext(sync,ctx);
 for(const clip of clips){state.currentTime=clip.start+.1;ctx.syncLayerVideoElement(el,clip);}
 assert.equal(new Set(keys).size,1,'continuous source cuts must not pause/seek due to roundoff');
 const changed={...clips[2],sourceStart:17,sourceEnd:72.2};ctx.syncLayerVideoElement(el,changed);
 assert.notEqual(keys.at(-1),keys[0],'a real source jump must replace the playback identity');
});
