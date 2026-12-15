import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const runtime=process.env.CAPTION_RUNTIME_SRC?pathToFileURL(process.env.CAPTION_RUNTIME_SRC+'/'):new URL('../core/editor_runtime/src/',import.meta.url);
const {mergeManuscriptFragments}=await import(new URL('manuscript-boundaries.mjs',runtime));
const {alignScript}=await import(new URL('alignment/engine.mjs',runtime));
const {pendingCaptionPlan}=await import(new URL('alignment/pending.mjs',runtime));
const {buildCaptions,regroupCaptions,regroupProjectCaptions}=await import(new URL('alignment/regroup.mjs',runtime));
const timed=text=>text.split(' ').map((display,i)=>({display,start:i*.2,end:(i+1)*.2}));
for(const [heard,script,expected] of [
 ['Do some thing now.','Do something now.','something'],
 ['Say any thing now.','Say anything now.','anything'],
 ['Please com ment below.','Please comment below.','comment'],
 ['It is com mon now.','It is common now.','common'],
 ['Please some body listen.','Please somebody listen.','somebody'],
])test('manuscript restores one lexical unit: '+script,()=>{
 const aligned=alignScript({segments:timed(heard).map(w=>({...w,text:w.display})),script,duration:3,recoverMissing:false});
 const plan=pendingCaptionPlan(aligned);
 assert.ok(plan.words.some(w=>w.display===expected));
 assert.ok(!plan.issues.some(i=>i.type==='missing'||i.type==='mismatch'));
 for(const fn of [buildCaptions,regroupCaptions]){
  const cues=fn(timed(heard),{script,maxWords:2,maxChars:12,captionLines:1,maxLines:1});
  assert.ok(cues.some(c=>c.words.some(w=>w.display===expected)));
 }
});
test('real two-word spelling, pauses and manual decisions are not silently merged',()=>{
 for(const [script,words] of [
  ['You can buy some thing.',timed('some thing')],
  ['something',[{display:'some.',start:0,end:.2},{display:'thing',start:.2,end:.4}]],
  ['something',[{display:'some',start:0,end:.2},{display:'thing',start:2,end:2.2}]],
  ['something',timed('some thing').map(w=>({...w,userKept:true}))],
 ])assert.equal(mergeManuscriptFragments(words,script).length,2);
});
test('uncertain com in remains a review unit rather than a forced spelling correction',()=>{
 const words=timed('Please com in below').map((w,i)=>i===1||i===2?{...w,issueId:'review',expectedDisplay:'comment',matchType:'mismatch',issueType:'mismatch'}:w);
 for(const fn of [buildCaptions,regroupCaptions]){
  const cues=fn(words,{script:'Please comment below',maxWords:2,maxChars:12,maxLines:1,captionLines:1});
  const cue=cues.find(c=>c.words.some(w=>w.display==='com'));
  assert.ok(cue.words.some(w=>w.display==='in'));assert.ok(!cue.text.includes('comment'));
  assert.equal(cue.words.filter(w=>w.issueId==='review').length,2);
 }
});
for(const [language,citation] of [['en','1 Corinthians 6 : 9 – 10'],['fr','1 Corinthiens 6 : 9 – 10'],['ht','1 Korentyen 6 : 9 – 10'],['en','Psalm 51']]){
 test('citation survives limits, pauses and issue boundaries: '+citation,()=>{
  const words=timed('Read '+citation+' today');words.forEach((w,i)=>{w.start=i*2;w.end=i*2+.2;if(i>1&&i<words.length-1){w.reviewGapBefore=true;w.issueType='mismatch';w.issueId='reference';}});
  for(const fn of [buildCaptions,regroupCaptions])for(const naturalPunctuation of [false,true]){
   const cues=fn(words,{language,maxWords:2,maxChars:12,maxLines:1,captionLines:1,naturalPunctuation});
   const first=cues.find(c=>c.words.some(w=>w.display===citation.split(' ')[0]));
   assert.ok(first?.words.some(w=>w.display===citation.split(' ').at(-1)),JSON.stringify({citation,naturalPunctuation,cues:cues.map(c=>c.text)}));
  }
 });
}
test('regroup keeps owner scope and preserves outer source timings of an exact joined word',()=>{
 const words=timed('some thing').map((w,i)=>({...w,sourceStart:10+w.start,sourceEnd:10+w.end}));
 const [cue]=regroupProjectCaptions([{id:'c',ownerClipId:'v',sourceMediaId:'source',words,start:0,end:.4}],{script:'something',captionLines:1});
 assert.equal(cue.text,'something');assert.equal(cue.words[0].start,0);assert.equal(cue.words[0].end,.4);assert.equal(cue.words[0].sourceStart,10);assert.equal(cue.words[0].sourceEnd,10.4);
 const separate=regroupProjectCaptions(words.map((w,i)=>({id:String(i),ownerClipId:String(i),sourceMediaId:'source',words:[w]})),{script:'something'});
 assert.equal(separate.length,2);
});

test('script digits are not a license to merge separate chapter or numeric tokens',()=>{
 assert.equal(mergeManuscriptFragments(timed('6 9'),'69').length,2);
});
test('diagnostic counters report grouping decisions without manuscript or ASR text',()=>{
 const reports=[];buildCaptions(timed('say some thing'),{script:'say something',onBoundaryDiagnostics:r=>reports.push(r)});
 assert.equal(reports[0].joinedFragments,1);assert.ok(!JSON.stringify(reports).includes('something'));
});
