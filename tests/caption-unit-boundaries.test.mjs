import test from 'node:test';import assert from 'node:assert/strict';
import {alignScript,formatDisplayWords} from '../core/editor_runtime/src/alignment/engine.mjs';
import {pendingCaptionPlan} from '../core/editor_runtime/src/alignment/pending.mjs';
import {buildCaptions,regroupCaptions,regroupProjectCaptions} from '../core/editor_runtime/src/alignment/regroup.mjs';
import {packWordsIntoLines,wrapCaptionWordList,layoutCaptionPaint,captionDisplaySegment,paginateCaptionDisplay,captionManuscriptNames} from '../core/editor_runtime/src/text-layout.mjs';
import {splitReviewCaptionBoundaries} from '../core/editor_runtime/src/review-caption-boundaries.mjs';
const timed=text=>text.split(/\s+/).map((text,i)=>({text,start:i*.35,end:(i+1)*.35}));
for(const [language,citation,prefix,suffix] of [['en','1 Corinthians 6:9–10','Read','today.'],['fr','2 Timothée 4:3–4','Lisez','maintenant.'],['ht','2 Timote 4:3-4','Li','kounye a.']])test(language+' citation is one independent cue in generation, reflow, preview and export layout',()=>{
 const script=`${prefix} ${citation} ${suffix}`;const plan=pendingCaptionPlan(alignScript({segments:timed(script),script,language}));
 for(const naturalPunctuation of [false,true])for(const fn of [buildCaptions,regroupCaptions]){
  const cues=fn(plan.words,{language,script,maxWords:2,maxChars:12,maxLines:1,captionLines:1,naturalPunctuation});
  assert.ok(cues.some(c=>c.text===citation),JSON.stringify(cues.map(c=>c.text)));
  const cue=cues.find(c=>c.text===citation);assert.ok(cue.words.every(w=>w.captionUnitKind==='scripture'));
  assert.equal(packWordsIntoLines(cue.words,{fontSize:75},80).length,1);
  assert.equal(wrapCaptionWordList(cue.words,{fontSize:75},80,1).length,1);
  const again=regroupProjectCaptions(cues,{language,script,maxWords:2,maxChars:12,captionLines:1,naturalPunctuation});assert.ok(again.some(c=>c.text===citation));
 }
});
test('saved spoken chapter and verse words are repaired as one citation on reflow',()=>{
 const words=timed('In Matthew chapter four verse four').slice(1).map(w=>({display:w.text,start:w.start,end:w.end}));
 const cues=regroupProjectCaptions([{id:'old',start:words[0].start,end:words.at(-1).end,text:'Matthew chapter four verse four',words}],{language:'en',script:'In Matthew chapter four verse four',maxWords:2,maxChars:12,maxLines:1,captionLines:1});
 assert.equal(cues.length,1,JSON.stringify(cues.map(c=>c.text)));
 assert.equal(cues[0].text,'Matthew 4:4');
 assert.ok(cues[0].words.every(w=>w.captionUnitKind==='scripture'));
});
for(const [language,script,heard] of [['fr','Lisez 2 Timothée 4:3-4 maintenant.','Lisez deux Timothée quatre versets trois quatre maintenant.'],['ht','Li 2 Timote 4:3-4 kounye a.','Li de Timote kat vèsè twa kat kounye a.']])test(language+' manuscript citation metadata survives spoken number and verse-word variants',()=>{
 const plan=pendingCaptionPlan(alignScript({segments:timed(heard),script,language}));
 const cues=buildCaptions(plan.words,{language,script,maxWords:2,maxChars:12,maxLines:1});
 const ref=cues.filter(c=>c.words.some(w=>w.captionUnitKind==='scripture'));assert.equal(ref.length,1);
 assert.ok(ref[0].words.every(w=>w.captionUnitKind==='scripture'));
 assert.ok(!ref[0].text.includes(language==='fr'?'maintenant':'kounye'));
 assert.equal(packWordsIntoLines(ref[0].words,{fontSize:75},80).length,1);
  assert.equal(layoutCaptionPaint({words:ref[0].words,style:{fontSize:75},boxWidth:80,measure:()=>60}).lines.length,1);
});
for(const [language,phrase,prefix] of [['en','Holy Spirit','The'],['fr','Saint-Esprit','Le'],['ht','Pawòl Bondye','Se']])test(language+' fixed phrase is not broken to satisfy cue length',()=>{
 const script=`${prefix} ${phrase} reste.`;const plan=pendingCaptionPlan(alignScript({segments:timed(script),script,language}));
 const cues=buildCaptions(plan.words,{language,script,maxWords:2,maxChars:12,maxLines:1});
 const units=cues.flatMap(c=>c.words.filter(w=>w.captionUnitKind==='phrase').map(w=>[w.captionUnitId,c.id]));
 assert.ok(units.length);assert.equal(new Set(units.map(x=>x[1])).size,1);
});
test('review spanning two cues is split with local reference text and unchanged source words',()=>{
 const captions=[{id:'a',trackId:'caption',start:0,end:1,words:[{display:'one',referenceExpected:'first',start:0,end:1,sourceStart:10,sourceEnd:11,issueId:'old'}]},
 {id:'b',trackId:'caption',start:1,end:2,words:[{display:'two',referenceExpected:'second',start:1,end:2,sourceStart:11,sourceEnd:12,issueId:'old'}]}];
 const before=JSON.stringify(captions),review={id:'r',issueId:'old',type:'mismatch',start:0,end:2,expectedText:'first second'};
 const result=splitReviewCaptionBoundaries([review],captions);assert.equal(result.reviews.length,2);
 assert.deepEqual(result.reviews.map(r=>r.expectedText),['first','second']);assert.equal(new Set(result.reviews.map(r=>r.issueId)).size,2);
 for(const r of result.reviews){const c=captions.find(c=>c.id===r.reviewCaptionId);assert.ok(r.start>=c.start&&r.end<=c.end);}
 assert.equal(JSON.stringify(captions),before);assert.equal(result.wordLinks.length,2);
});
test('missing marker at a cue boundary belongs to one cue without crossing its bounds',()=>{
 const cues=[{id:'a',start:0,end:1},{id:'b',start:1,end:2}];
 const result=splitReviewCaptionBoundaries([{id:'m',type:'missing',start:.98,end:1.1,expectedText:'missing'}],cues);
 assert.equal(result.reviews.length,1);assert.equal(result.reviews[0].reviewCaptionId,'a');assert.ok(result.reviews[0].end<=1);
});
test('atomic scripture stays visible in ASS animated exports without splitting into two lines',async()=>{
 const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'caption-unit-ass-')),old=process.env.CLIPASSIST_SUPPORT_ROOT;process.env.CLIPASSIST_SUPPORT_ROOT=folder;
 try{
  const {writeAssSubtitleFile}=await import('../core/editor_runtime/src/media/ass.mjs');
  const script='2 Timothée 4:3-4',plan=pendingCaptionPlan(alignScript({segments:timed(script),script,language:'fr'}));
  for(const animation of ['line-pulse','line-rise']){
   const file=writeAssSubtitleFile({width:1080,height:1920,captions:[{start:0,end:3,text:script,words:plan.words,style:{fontFamily:'Helvetica',fontSize:75,animation}}]},path.join(folder,animation+'.ass'));
   const ass=fs.readFileSync(file,'utf8');assert.match(ass,/Dialogue: 2,/);assert.ok(ass.includes('Timothée'));assert.ok(!ass.includes('\\N'));
  }
 }finally{if(old===undefined)delete process.env.CLIPASSIST_SUPPORT_ROOT;else process.env.CLIPASSIST_SUPPORT_ROOT=old;fs.rmSync(folder,{recursive:true,force:true});}
});

test('timeline display keeps a scripture lead-in and isolates the citation from surrounding prose', () => {
  const text = 'Read in Matthew 24 : 40: today.';
  const words = timed(text).map(word => ({ ...word, display: word.text }));
  const caption = { text, start: 0, end: words.at(-1).end };
  assert.equal(captionDisplaySegment(caption, words, 0.1).text, 'Read');
  const citation = captionDisplaySegment(caption, words, 0.8);
  assert.equal(citation.text, 'in Matthew 24:40:');
  assert.equal(citation.isCitation, true);
  assert.equal(captionDisplaySegment(caption, words, 2.2).text, 'today.');
});

test('timeline display repairs an omitted verse from an unambiguous manuscript and preserves whole words', () => {
  const words = timed('in Isaiah').map(word => ({ ...word, display: word.text }));
  const caption = { text: 'in Isaiah', start: 0, end: words.at(-1).end };
  assert.equal(captionDisplaySegment(caption, words, 0.4, 'In Isaiah 49:8, the Lord declares:').text, 'in Isaiah 49:8,');
  assert.equal(captionDisplaySegment(caption, words, 0.4, 'In Isaiah 49:8, and in Isaiah 40:1,').text, 'in Isaiah');
  const divided = timed('Some thing matters.').map(word => ({ ...word, display: word.text }));
  const restored = captionDisplaySegment({ text: 'Something matters.', start: 0, end: 1.05 }, divided, 0.4);
  assert.deepEqual(restored.words.map(word => word.word), ['Something', 'matters.']);
  assert.equal(restored.words[0].end, divided[1].end);
});

test('timed pages respect the line limit and preserve manuscript names and fixed phrases', () => {
  const text = 'Ask Mary Magdalene about Bible study today.';
  const words = timed(text).map(word => ({ ...word, display: word.text }));
  const cue = captionDisplaySegment({ text, start: 0, end: words.at(-1).end }, words, 0);
  for (const maxLines of [1, 2]) {
    const pages = paginateCaptionDisplay(cue, {
      maxWidth: 17, maxLines, measure: line => line.length, language: 'en',
      names: captionManuscriptNames(text),
    });
    assert.ok(pages.length > 1);
    assert.ok(pages.every(page => page.lines.length <= maxLines));
    const lines = pages.flatMap(page => page.lines);
    assert.ok(lines.some(line => line.includes('Mary Magdalene')));
    assert.ok(lines.some(line => line.includes('Bible study')));
    assert.equal(lines.join(' '), text);
    assert.equal(pages[0].start, cue.start);
    assert.equal(pages.at(-1).end, cue.end);
    for (let index = 1; index < pages.length; index++) {
      assert.equal(pages[index].start, pages[index - 1].end);
      assert.equal(pages[index].start, pages[index].words[0].start);
    }
  }
});
