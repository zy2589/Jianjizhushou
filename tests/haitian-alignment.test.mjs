import test from 'node:test';
import assert from 'node:assert/strict';
import {alignScript} from '../core/editor_runtime/src/alignment/engine.mjs';
import {pendingCaptionPlan} from '../core/editor_runtime/src/alignment/pending.mjs';
import {haitianRelation,haitianWordKey} from '../core/editor_runtime/src/alignment/language-specific.mjs';
const segments=text=>text.split(/\s+/).map((text,i)=>({text,start:i*.3,end:(i+1)*.3-.02}));
const align=(heard,script)=>alignScript({segments:segments(heard),script,language:'ht'});
test('Haitian identity preserves accents and Unicode canonical equivalence',()=>{
 assert.equal(haitianWordKey('de\u0300ye\u0300'),'dèyè');assert.notEqual(haitianWordKey('ke'),haitianWordKey('kè'));
 assert.equal(haitianRelation('ka','deye'),null);assert.equal(haitianRelation('Jezi','jesi'),'near');
});
test('wrong short-word pairing does not pull the next sentence into the title',()=>{
 const result=align('Le jesi retoune gen 3 kategori moun ki karite deye. Rete jist ka la fin.', 'Lè Jezi retounen, gen 3 kategori moun ki ka rete dèyè. Rete jiska lafen.');
 assert.ok(!result.operations.some(op=>op.expected?.display==='ka'&&op.spoken?.display==='deye.'));
 const rete=result.operations.find(op=>op.expected?.display==='Rete');assert.equal(rete.spoken.display,'Rete');
 assert.ok(result.operations.filter(op=>op.spoken?.start>=3.3&&op.expected).every(op=>op.expected.scriptIndex>=12));
 assert.ok(result.issues.every(issue=>!issue.confirmedCut&&!issue.confirmedError&&issue.reviewOnly));
});
test('orthographic two/three-word splits retain the complete source interval',()=>{
 for(const [heard,script] of [['an pil','anpil'],['ki jan','kijan'],['la fen','lafen'],['w ap','wap']]) {
  const r=align(heard,script),plan=pendingCaptionPlan(r);
  assert.equal(plan.words.length,1);assert.equal(plan.words[0].display,script);
  assert.equal(plan.words[0].start,0);assert.equal(plan.words[0].end,.58);
 }
 const inverse=pendingCaptionPlan(align('wap','w ap'));
 assert.deepEqual(inverse.words.map(w=>w.display),['w','ap']);assert.ok(Math.abs(inverse.words.at(-1).end-.28)<1e-9);
});
test('joins never bridge sentence punctuation or a long pause',()=>{
 for(const input of [[{text:'an.',start:0,end:.2},{text:'pil',start:.2,end:.4}],[{text:'an',start:0,end:.2},{text:'pil',start:1,end:1.2}]]) {
  const result=alignScript({segments:input,script:'anpil',language:'ht'});
  assert.ok(!result.operations.some(op=>op.orthographicJoin));
 }
});
test('uncertain variants and unrecognized words remain visible for review',()=>{
 const result=align('Le jesi foobar retoune','Lè Jezi retounen');const plan=pendingCaptionPlan(result);
 assert.ok(plan.words.some(word=>word.display==='foobar'));assert.ok(plan.words.some(word=>word.display==='jesi'));
 assert.ok(plan.issues.every(issue=>issue.action==='review'&&!issue.confirmedCut));
 assert.ok(plan.words.every(word=>word.action!=='cut'));
});
test('a genuine omitted phrase stays missing rather than manufactured from reference',()=>{
 const result=align('Bondye renmen ou.','Bondye renmen ou. Priye chak jou.');const plan=pendingCaptionPlan(result);
 assert.ok(plan.issues.some(issue=>issue.type==='missing'&&issue.expectedText.includes('Priye')));
 assert.ok(!plan.words.some(word=>word.display==='Priye'));
});
test('English alignment still uses the existing path',()=>{
 const result=alignScript({segments:segments('you are saved'),script:"You're saved",language:'en'});
 assert.notEqual(result.language,'ht');assert.ok(result.operations.some(op=>op.contraction));
});

for (const language of ['fr','ht']) test(`${language} does not inherit English semantic or contraction equivalences`,()=>{
 const result=alignScript({segments:segments('child return help'),script:'kid coming assist',language});
 assert.equal(result.alignmentProfile,'language-specific');
 assert.equal(result.operations.filter(op=>op.type==='match').length,0);
 assert.ok(pendingCaptionPlan(result).issues.every(issue=>!issue.confirmedCut));
});
test('French apostrophe splits and Unicode accents use French rules',()=>{
 const result=alignScript({segments:segments("J ai aujourd hui l amour de Dieu."),script:"J’ai aujourd’hui l’amour de Dieu.",language:'fr'});
 const plan=pendingCaptionPlan(result);
 assert.equal(plan.words.map(w=>w.display).join(' '),"J’ai aujourd’hui l’amour de Dieu.");
 assert.equal(plan.issues.length,0);
});

test('language-specific review markers survive rendering without English auto-correction',async()=>{
 const fs=await import('node:fs'), vm=await import('node:vm');
 const code=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/10a-caption-review.js',import.meta.url),'utf8');
 const begin=code.indexOf('function syncCaptionCorrectionReviews()');const end=code.indexOf('\nfunction ',begin+10);
 for(const language of ['ht','fr']) {
  let synced=false;const context=vm.createContext({state:{manuscriptLanguage:language,reviewCaptions:[{reviewOnly:true}],issues:[]},syncReviewCaptionTimesFromWords(){synced=true;},deduplicateReviewCaptionMarkers(){},normalizeCaptionPhraseReviews(){throw Error('English phrase rule invoked');}});
  vm.runInContext(code.slice(begin,end),context);vm.runInContext('syncCaptionCorrectionReviews()',context);assert.equal(synced,true);
 }
});
test('French and Haitian meaning requests do not use the English dictionary',async()=>{
 const {reviewCaptionMeanings}=await import('../core/editor_runtime/src/caption-meaning-review.mjs');
 for(const language of ['ht','fr']) {
  const result=await reviewCaptionMeanings({language,items:[{id:'a',spoken:'men',expected:'moun'}]},()=>{throw Error('must not invoke cloud');},()=>false);
  assert.equal(result.status,'unavailable');assert.equal(result.items[0].spokenZh,'');assert.equal(result.items[0].meaningImpact,'uncertain');
 }
});
