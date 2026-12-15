import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/05-stage-objects.js',import.meta.url),'utf8');
const start=source.indexOf('        const sceneKey = JSON.stringify('),end=source.indexOf('        // `activeVideoLayers`',start),code=source.slice(start,end);
const key=(prepared,visible=[])=>vm.runInNewContext('(()=>{'+code+'return sceneKey;})()',{
 state:{video:{url:'original'},trackVisibility:{},trackOrder:['video'],spliceRegions:[],selected:{type:'video',id:'main'}},
 activeMainClip:null,activeMainTrack:'video',activeVideoLayers:prepared,previewScene:{visibleVideoLayers:visible},activeImages:[],activeTitles:[],caption:null,review:null,selectionKey:(type,id)=>type+':'+id
});
test('an approaching standby decoder invalidates the scene before the visible cut changes',()=>{
 const outgoing={id:'out'},incoming={id:'in'};
 assert.notEqual(key([outgoing],[outgoing]),key([outgoing,incoming],[outgoing]));
});
test('decoder readiness changes do not reconstruct the prepared scene every frame',()=>{
 const clip={id:'in',seeking:true,readyState:0};const before=key([clip]);clip.seeking=false;clip.readyState=4;
 assert.equal(key([clip]),before);
});
test('a preroll picture stays hidden until the first kept source frame is decoded',()=>{
 const start=source.indexOf('      function syncLayerVideoVisibility('),end=source.indexOf('      function syncLayerVideoElement(',start);
 const context=vm.createContext({});vm.runInContext(source.slice(start,end),context);
 const video={readyState:4,seeking:false,currentTime:4.98,dataset:{},style:{},_clipAssistantMedia:{sourceStart:5}};
 context.syncLayerVideoVisibility(video,false);assert.equal(video.style.visibility,'hidden');
 context.syncLayerVideoVisibility(video,true);assert.equal(video.style.visibility,'hidden');
 video.seeking=true;video.currentTime=5.01;
 context.syncLayerVideoVisibility(video,true);assert.equal(video.style.visibility,'hidden','the target timestamp is not a decoded picture');
 video.seeking=false;context.syncLayerVideoVisibility(video,true);assert.equal(video.style.visibility,'visible');
 video.seeking=true;video.readyState=1;context.syncLayerVideoVisibility(video,true);assert.equal(video.style.visibility,'visible','retain a previously valid picture during the next seek');
});
