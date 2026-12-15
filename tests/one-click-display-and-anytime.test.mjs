import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {captionTextDiffers,captionReviewDiffers} from '../core/editor_runtime/src/caption-comparison.mjs';
import {alignScript} from '../core/editor_runtime/src/alignment/engine.mjs';
import {layoutCaptionPaint} from '../core/editor_runtime/src/text-layout.mjs';
test('script alignment treats adjacent any time as one complete anytime match',()=>{
 const result=alignScript({script:'You can return anytime.',segments:[{text:'You can return any time.',start:0,end:2}],duration:2});
 const op=result.operations.find(o=>o.expected?.norm==='anytime');
 assert.equal(op.type,'match');assert.equal(op.spoken.display,'any time.');assert.equal(op.spoken.start,1.2);assert.equal(op.spoken.end,2);
 assert.equal(result.operations.filter(o=>o.spoken?.norm==='any'&& !o.expected).length,0);
});
test('a long pause between any and time is not silently merged',()=>{
 const result=alignScript({script:'return anytime.',segments:[{text:'return',start:0,end:.4},{text:'any',start:.4,end:.8},{text:'time.',start:2,end:2.4}],duration:2.4});
 assert.ok(!result.operations.some(o=>o.spoken?.mergedFrom?.length===2 && o.expected?.norm==='anytime'));
});
test('single-line one-click sample fits complete words without changing the saved font or editor line setting',()=>{
 const file=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/35-one-click-edit.js',import.meta.url),'utf8');
 const draft={style:{fontSize:70},lines:1,transform:{width:400}};
 const elements={scriptText:{value:"You're Saved... But You Might Not Enter the Kingdom."},oneClickEditPreview:{replaceChildren(canvas){this.canvas=canvas;}}};
 const context=vm.createContext({oneClickEditDraft:draft,state:{captionLines:2},$:id=>elements[id],oneClickEditReadDraft:()=>draft,oneClickEditEmphasis:()=>{},paintCaptionFrame(caption,style,time,width,scale){const layout=layoutCaptionPaint({words:caption.words,style,boxWidth:width*scale,scale,lineMode:2});return {layout,canvas:{layout,text:caption.text}};}});
 vm.runInContext(file.slice(file.indexOf('function oneClickEditPaint('),file.indexOf('function oneClickEditFill(')),context);
 context.oneClickEditPaint();assert.equal(elements.oneClickEditPreview.canvas.layout.lines.length,1);assert.equal(draft.style.fontSize,70);assert.equal(context.state.captionLines,2);
 assert.ok(elements.scriptText.value.startsWith(elements.oneClickEditPreview.canvas.text));
});
test('native window resize callbacks coalesce heavy preview rasterization until geometry settles',()=>{
 const source=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/03-layout-panels.js',import.meta.url),'utf8');
 const timers=new Map(),frames=[];let id=0;const renders=[];
 const ctx=vm.createContext({setTimeout:fn=>{timers.set(++id,fn);return id;},clearTimeout:n=>timers.delete(n),requestAnimationFrame:fn=>{frames.push(fn);return frames.length;},updateFrameSize:force=>renders.push(force)});
 vm.runInContext(source.slice(source.indexOf('      let previewResizeFrame'),source.indexOf('      if (typeof ResizeObserver')),ctx);
 for(let i=0;i<20;i++)ctx.schedulePreviewResize();assert.equal(frames.length,1);frames.shift()();assert.deepEqual(renders,[false]);assert.equal(timers.size,1);timers.values().next().value();assert.deepEqual(renders,[false,true]);
});

test('any time whitespace alone does not become a new read-error label',()=>{assert.equal(captionTextDiffers('any time.','anytime.'),false);assert.equal(captionReviewDiffers('Come back at any time.','Come back at anytime.'),false);assert.equal(captionTextDiffers('not anytime','anytime'),true);});
