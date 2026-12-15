import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {ONE_CLICK_EDIT_DEFAULTS,literalRetakeCandidates,verifiedRetakePlan,uncertainCorrectedRetakes} from '../core/editor_runtime/src/one-click-edit.mjs';
import {retakeWindows,placeRetakeChunk} from '../core/editor_runtime/src/retake-chunks.mjs';
const fixture=()=>({script:'We can learn together every day.',operations:['We','can','learn','We','can','learn','together','every','day'].map((display,i)=>({spoken:{display,start:i*.3,end:i*.3+.24},...(i>=3?{expected:{display}}:{})}))});
test('one-click edit never enables noise, pause or export stages',()=>{
 assert.deepEqual(ONE_CLICK_EDIT_DEFAULTS,{name:'一键剪辑',denoise:false,trimPauses:false,autoExport:false});
 const source=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/35-one-click-edit.js',import.meta.url),'utf8');
 assert.doesNotMatch(source,/nativeCall\(['"](?:startExport|applyDenoiseTrack|analyzePauses|smartFinishAnalyze)['"]/);
});
test('only a manuscript-backed repeated phrase becomes a candidate',()=>{
 assert.equal(literalRetakeCandidates(fixture()).length,1);
 assert.equal(literalRetakeCandidates({...fixture(),script:'We can learn, we can learn together every day.'}).length,0);
});
test('single word repetitions and scripture are preserved',()=>{
 const input=fixture();input.operations[0].expected={strict:true,display:'We'};
 assert.equal(literalRetakeCandidates(input).length,0);
 assert.equal(literalRetakeCandidates({script:'Yes we can',operations:[{spoken:{display:'Yes',start:0,end:.2}},{spoken:{display:'Yes',start:.3,end:.5},expected:{display:'Yes'}}]}).length,0);
});
test('two independent agreeing re-listens are required before deletion',async()=>{
 const good=model=>({model,transcript:'We can learn, we can learn together.'});
 assert.equal((await verifiedRetakePlan(fixture(),async()=>[good('turbo'),good('large')])).cuts.length,1);
 for(const evidence of [[good('turbo')],[good('turbo'),good('turbo')],[good('turbo'),{model:'large',transcript:'We can learn together'}],[good('turbo'),{...good('large'),error:'timeout'}]]){
  const plan=await verifiedRetakePlan(fixture(),async()=>evidence);assert.equal(plan.cuts.length,0);assert.equal(plan.pending.length,1);
 }
});
test('verification failure leaves normal pending issue instead of failing open',async()=>{
 const plan=await verifiedRetakePlan(fixture(),async()=>{throw Error('unavailable')});
 assert.equal(plan.cuts.length,0);assert.equal(plan.pending[0].confirmedCut,false);
});
test('a corrected retake is labelled on the wrong first word, never auto-deleted',()=>{
 const result=uncertainCorrectedRetakes([{spoken:{display:'repeated',start:10,end:10.5},expected:{display:'repented'}},{spoken:{display:'repented',start:11,end:11.5},type:'extra'}]);
 assert.equal(result.length,1);assert.equal(result[0].start,10);assert.equal(result[0].confirmedCut,false);assert.equal(result[0].type,'mismatch');
});
test('button placement and configuration-before-start remain explicit',()=>{
 const html=fs.readFileSync(new URL('../core/editor_runtime/src/ui/html/03-topbar.html',import.meta.url),'utf8');
 assert.ok(html.indexOf('id="exportAllOpenProjects"')<html.indexOf('id="oneClickEdit"'));
 assert.ok(html.indexOf('id="oneClickEdit"')<html.indexOf('id="matchAllOpenProjects"'));
});
test('the final assembled HTML does not insert dialog markup inside JavaScript',()=>{
 const html=fs.readFileSync(new URL('../core/editor_runtime/src/ui.html',import.meta.url),'utf8');
 let count=0;
 for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
  if(!/\bsrc\s*=/i.test(match[1])&&match[2].trim()){new vm.Script(match[2]);count++;}
 }
 assert.ok(count>0);
});
test('local chunk placement keeps genuine repeated takes and removes overlap context',()=>{
 const windows=retakeWindows(13);
 assert.equal(windows.length,3);assert.equal(windows[1].start,5);assert.equal(windows[2].coreEnd,13);
 const first=placeRetakeChunk([{text:'Welcome',start:.3,end:.8}],windows[0],0);
 const second=placeRetakeChunk([{text:'Welcome',start:1.3,end:1.8},{text:'previous',start:0,end:.1}],windows[1],1);
 assert.equal(first.length,1);assert.equal(second.length,1);assert.equal(second[0].text,'Welcome');assert.equal(second[0].start,6.3);
});
