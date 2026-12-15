import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/07-timeline-ruler-tracks.js',import.meta.url),'utf8');
const context=vm.createContext({});
vm.runInContext(source.slice(source.indexOf('      function timelineTrackHeightPlan('),source.indexOf('      function fitTimelineTrackHeights(')),context);
const plan=(heights,available)=>Array.from(context.timelineTrackHeightPlan(heights,available));
test('many inserted tracks retain usable rows and overflow vertically',()=>{
 const heights=plan(Array(15).fill(68),225);assert.ok(heights.every(h=>h>=56));assert.ok(heights.reduce((a,b)=>a+b,0)>225);
});
test('small track stacks fit without losing configured relative sizing',()=>{
 assert.deepEqual(plan([68,68,68],225),[68,68,68]);assert.deepEqual(plan([68,68,68,68],225),[56,56,56,56]);
 const mixed=plan([68,136],160);assert.ok(mixed[1]>=mixed[0]*1.9);assert.ok(mixed.every(h=>h>=56));
});
test('dragging near the lower edge can reach additional track rows without shifting time',()=>{
 const gestures=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/18-timeline-gestures-commands.js',import.meta.url),'utf8');
 const scroll={scrollLeft:100,scrollTop:0,getBoundingClientRect:()=>({left:0,right:800,top:100,bottom:300,width:800,height:200})};
 const ctx=vm.createContext({timelineDrag:{moving:[{}]},$:()=>scroll,Number,Math});
 vm.runInContext(gestures.slice(gestures.indexOf('      function autoScrollTimelineDuringDrag('),gestures.indexOf('      function beginTimelineGesture(')),ctx);
 ctx.autoScrollTimelineDuringDrag(400,298);assert.ok(scroll.scrollTop>0);assert.equal(scroll.scrollLeft,100);
 ctx.timelineDrag.trim=true;const before=scroll.scrollTop;ctx.autoScrollTimelineDuringDrag(400,298);assert.equal(scroll.scrollTop,before);
});
