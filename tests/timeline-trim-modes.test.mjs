import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {editTrim,editSlip} from '../core/editor_runtime/src/edit-decisions.mjs';

const text=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/01-core-state.js',import.meta.url),'utf8');
const source=text.slice(text.indexOf('      let editTool ='),text.indexOf('      function updateTrimModeHint()'));
test('trim modes distinguish handles from clip content and keep selection independent',()=>{
 const context=vm.createContext({});vm.runInContext(source,context);
 const kind=(tool,mode,edge,event={})=>vm.runInContext(`editTool=${JSON.stringify(tool)};trimGestureMode=${JSON.stringify(mode)};trimGestureKind(${JSON.stringify(edge)},${JSON.stringify(event)})`,context);
 assert.equal(kind('select','roll','end'),'regular');
 assert.equal(kind('trim','ripple','end'),'ripple');
 assert.equal(kind('trim','roll','end'),'roll');
 assert.equal(kind('trim','roll',null),'regular');
 assert.equal(kind('trim','slip',null),'slip');
 assert.equal(kind('trim','slide',null),'slide');
 assert.equal(kind('trim','ripple','end',{shiftKey:true}),'roll');
 assert.equal(kind('trim','ripple',null,{shiftKey:true}),'slide');
 assert.equal(kind('trim','ripple',null,{altKey:true}),'slip');
});
test('trim can restore the original source handle without modifying source or neighboring data',()=>{
 const clip={id:'c',path:'/original.mp4',start:5,end:9,sourceStart:3,sourceEnd:7,sourceDuration:20};
 const snapshot=structuredClone(clip);
 const trimmed=editTrim(clip,'end',7,{fps:30});
 const restored=editTrim(trimmed,'end',9,{fps:30});
 assert.deepEqual(restored,clip);assert.deepEqual(clip,snapshot);
 const slipped=editSlip(clip,2,{fps:30});
 assert.equal(slipped.start,clip.start);assert.equal(slipped.end,clip.end);
 assert.equal(slipped.sourceStart,5);assert.equal(slipped.path,clip.path);
});
