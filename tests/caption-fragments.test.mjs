import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {packWordsIntoLines,wrapCaptionWordList,scriptureBoundary} from '../core/editor_runtime/src/text-layout.mjs';
import {limitCaptionWords} from '../core/editor_runtime/src/batch-captions.mjs';
const inspector=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/10-caption-inspector-presets.js',import.meta.url),'utf8');
const review=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/15-ai-review-polish.js',import.meta.url),'utf8');
const context=vm.createContext({});
vm.runInContext(inspector.slice(inspector.indexOf('      function editableCaptionTokens('),inspector.indexOf('      function ',inspector.indexOf('      function editableCaptionTokens(')+20)),context);
vm.runInContext(inspector.slice(inspector.indexOf('      function anytimeCaptionRange('),inspector.indexOf('      function timedCaptionWords(')),context);
vm.runInContext(review.slice(review.indexOf('      function planReviewCaptionReplacement('),review.indexOf('      function replaceReviewCaption(')),context);
const tokens=text=>Array.from(context.editableCaptionTokens(text));
test('edited words retain apostrophes, accented letters and en-dash verse ranges',()=>{
 assert.deepEqual(tokens('You’ve péché e\u0301ternel 6:9–10'),['You’ve','péché','éternel','6:9–10']);
});
test('narrow caption layouts keep numbered scripture books with their chapter and range',()=>{
 const words=['Read','1','Corinthians','6:9–10','today'].map((display,i)=>({display,start:i,end:i+1}));
 assert.equal(scriptureBoundary(words,2),true);assert.equal(scriptureBoundary(words,3),true);
 const lines=packWordsIntoLines(words,{fontSize:54},100).map(l=>l.words.map(w=>w.display).join(' '));
 assert.ok(lines.includes('1 Corinthians 6:9–10'),JSON.stringify(lines));
 const wrapped=wrapCaptionWordList(words,{fontSize:54},100).map(l=>l.join(' '));
 assert.ok(wrapped.includes('1 Corinthians 6:9–10'),JSON.stringify(wrapped));
 const cues=limitCaptionWords([{id:'c',start:0,end:5,text:'Read 1 Corinthians 6:9–10 today',words}],2);
 assert.ok(cues.some(c=>c.text.includes('1 Corinthians 6:9–10')));
 const merged=limitCaptionWords([{id:'c',start:0,end:3,text:'Read 1 Corinthians 6:9–10 today',words:[{display:'Read',start:0,end:1},{display:'1 Corinthians 6:9–10',scriptureReference:true,start:1,end:2},{display:'today',start:2,end:3}]}],1);
 assert.equal(merged[1].words[0].display,'1 Corinthians 6:9–10');
});
test('correction stays within its original owner scope',()=>{
 const captions=['left','right'].map((ownerClipId,i)=>({ownerClipId,trackId:'caption',words:[{display:i?'inthians':'Cor',start:i*.4,end:(i+1)*.4,issueId:'issue',expectedDisplay:i?'inthians':'Cor'}]}));
 const review={id:'issue',ownerClipId:'left',captionTrackId:'caption',start:0,end:.8};
 const result=context.planReviewCaptionReplacement(captions,review,'Corinthians',true);
 assert.equal(result.length,1);assert.equal(result[0].caption.ownerClipId,'left');
 assert.equal(captions[1].words[0].display,'inthians');
});

test('any time correction replaces the whole pair and spans both words',()=>{
 const words=[{display:'back',start:0,end:1},{display:'any',start:1,end:1.4},{display:'time.',start:1.41,end:2,issueId:'i',expectedDisplay:'anytime.'}];
 const caption={ownerClipId:'v',words};
 const issue={id:'i',ownerClipId:'v',start:1.41,end:2,words:[{...words[2]}]};
 const changes=context.planReviewCaptionReplacement([caption],issue,'anytime.',true);
 assert.deepEqual(Array.from(changes[0].words,w=>w.display),['back','anytime.']);
 assert.equal(changes[0].words[1].start,1);assert.equal(changes[0].words[1].end,2);
});
test('joining anytime preserves manual edits and rejects long pauses or sentence boundaries',()=>{
 for(const words of [
  [{display:'any',start:1,end:1.4,userKept:true},{display:'time',start:1.4,end:2}],
  [{display:'any',start:1,end:1.4},{display:'time',start:2.4,end:3}],
  [{display:'any,',start:1,end:1.4},{display:'time',start:1.4,end:2}],
 ])assert.equal(context.anytimeCaptionRange(words,1,'anytime'),null);
});
