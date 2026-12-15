import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/05-stage-objects.js',import.meta.url),'utf8');
function setup(){
 let removed=0,callback,timer,cancelled=0;
 const incoming={readyState:4,seeking:false,style:{visibility:'visible'},_clipAssistantMedia:{sourceStart:5},
 requestVideoFrameCallback(fn){callback=fn;return 1;},cancelVideoFrameCallback(){cancelled++;}};
 const old={style:{},remove(){removed++;}};
 const ctx=vm.createContext({setTimeout(fn){timer=fn;return 2;},clearTimeout(){}});
 vm.runInContext(source.slice(source.indexOf('      function cancelLayerDecoderRetirement('),source.indexOf('      function syncLayerVideoVisibility(')),ctx);
 return {ctx,incoming,old,frame(time){callback(0,{mediaTime:time});},timer(){timer();},get removed(){return removed;},get cancelled(){return cancelled;}};
}
test('outgoing video stays attached until a kept replacement frame reaches the compositor',()=>{
 const s=setup();s.ctx.retireLayerDecoder(s.old,s.incoming);assert.equal(s.removed,0);
 s.frame(4.99);assert.equal(s.removed,0);s.frame(5);assert.equal(s.removed,1);s.timer();assert.equal(s.removed,1);
});
test('reusing an outgoing decoder cancels the old retirement callback',()=>{
 const s=setup();s.ctx.retireLayerDecoder(s.old,s.incoming);s.ctx.cancelLayerDecoderRetirement(s.old);
 s.frame(5);s.timer();assert.equal(s.removed,0);assert.equal(s.cancelled,1);
});
test('paused media retirement is bounded and does not remove the hold while replacement is seeking',()=>{
 const s=setup();s.ctx.retireLayerDecoder(s.old,s.incoming);s.timer();assert.equal(s.removed,1);
 const waiting=setup();waiting.ctx.retireLayerDecoder(waiting.old,waiting.incoming);waiting.incoming.seeking=true;waiting.timer();assert.equal(waiting.removed,0);
});

test('transparent cuts and geometry changes never double the previous picture',()=>{
 const transparent=setup();transparent.incoming.style.opacity='.5';transparent.ctx.retireLayerDecoder(transparent.old,transparent.incoming);assert.equal(transparent.removed,1);
 const moved=setup();moved.incoming.style.transform='translateX(10px)';moved.ctx.retireLayerDecoder(moved.old,moved.incoming);assert.equal(moved.removed,1);
});
