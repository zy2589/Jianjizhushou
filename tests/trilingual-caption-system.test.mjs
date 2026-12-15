import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {alignScript,displayWords,formatDisplayWords} from '../core/editor_runtime/src/alignment/engine.mjs';
import {buildCaptions,regroupCaptions,regroupProjectCaptions} from '../core/editor_runtime/src/alignment/regroup.mjs';
import {pendingCaptionPlan} from '../core/editor_runtime/src/alignment/pending.mjs';
import {scriptureBoundary,packWordsIntoLines,normalizeLanguagePunctuation} from '../core/editor_runtime/src/text-layout.mjs';
import {haitianWordKey,languageWordRelation} from '../core/editor_runtime/src/alignment/language-specific.mjs';
const timed=(text,language)=>displayWords(text,{language}).map((word,i)=>({...word,start:i*.3,end:(i+1)*.3,matchType:'match'}));
const examples={en:"You're saved, but you must repent.",fr:"J’ai reçu l’amour de Dieu, aujourd’hui.",ht:'Lè Jezi retounen, nou dwe pare pou li.'};
for(const language of ['en','fr','ht'])test(`${language}: recognition-alignment-grouping-reflow preserves every manuscript word`,()=>{
 const script=examples[language],aligned=alignScript({language,script,segments:[{text:script,start:0,end:6}],duration:6});
 const plan=pendingCaptionPlan(aligned);assert.equal(plan.issues.length,0);
 const captions=buildCaptions(plan.words,{language,maxWords:5,maxChars:24,maxLines:1});
 const reflow=regroupProjectCaptions(captions,{language,maxWords:5,maxChars:24,captionLines:1});
 assert.equal(formatDisplayWords(reflow.flatMap(c=>c.words)),formatDisplayWords(plan.words));
 assert.ok(reflow.every(c=>c.end>c.start));
});
for(const [language,citation] of [['en','1 Corinthians 6:9–10'],['fr','1 Corinthiens 6:9–10'],['fr','Jean 3:16'],['ht','Jan 3:16'],['ht','Sòm 51:10'],['ht','1 Korentyen Yo 6:9–10']])test(`${language}: ${citation} stays together in cues and visual lines`,()=>{
 const words=timed(citation,language);
 for(let index=1;index<words.length;index++)assert.equal(scriptureBoundary(words,index),true,`boundary ${index}`);
 assert.equal(packWordsIntoLines(words,{fontSize:65},90).length,1);
 for(const naturalPunctuation of [false,true]){
  const options={language,maxWords:2,maxChars:12,maxLines:1,captionLines:1,naturalPunctuation};
  for(const fn of [buildCaptions,regroupCaptions]){const cues=fn(words,options);assert.equal(cues.length,1);assert.equal(cues[0].text,citation);}
 }
});
test('French decimal comma is one token and cannot match a different integer',()=>{
 assert.equal(normalizeLanguagePunctuation('Il reste 3,5 minutes.'),'Il reste 3,5 minutes.');
 const words=timed('Il reste 3,5 minutes.','fr');assert.ok(words.some(x=>x.display==='3,5'));assert.equal(formatDisplayWords(words),'Il reste 3,5 minutes.');
 assert.notEqual(haitianWordKey('3,5'),haitianWordKey('35'));assert.notEqual(languageWordRelation('3,5','35','fr'),'match');
 assert.notEqual(languageWordRelation('3:16','316','ht'),'match');
});
test('English numeric phrase collapsing does not combine French/Haitian chapter tokens',()=>{
 for(const language of ['fr','ht'])assert.deepEqual(displayWords('3 16',{language}).map(x=>x.display),['3','16']);
});
for(const language of ['fr','ht'])test(`${language}: accents and split apostrophes remain review-safe`,()=>{
 const script=examples[language],result=alignScript({language,script,segments:[{text:script.normalize('NFD'),start:0,end:4}],duration:4});assert.equal(pendingCaptionPlan(result).issues.length,0);
 const wrong=alignScript({language,script:'Dieu aime vraiment',segments:[{text:'Dieu déteste vraiment',start:0,end:3}],duration:3});assert.ok(wrong.issues.length);assert.ok(wrong.issues.every(x=>!x.confirmedCut&&!x.confirmedError&&x.reviewOnly));
});
test('French natural grouping keeps short prepositions with their phrases',()=>{
 const words=timed('Nous parlons de la parole de Dieu parce que vous avez besoin de connaître la vérité.','fr');
 for(const fn of [buildCaptions,regroupCaptions]){const cues=fn(words,{language:'fr',naturalPunctuation:true,maxWords:10,maxChars:24,maxLines:1,captionLines:1});assert.ok(cues.length>1);assert.ok(cues.every(c=>!/(?:^|\s)(?:de|la|que)$/u.test(c.text)));assert.equal(formatDisplayWords(cues.flatMap(c=>c.words)),formatDisplayWords(words));}
});
test('UI grouping payload carries the project language through the regroup RPC',()=>{
 const code=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/18-timeline-gestures-commands.js',import.meta.url),'utf8');const fn=code.slice(code.indexOf('      function captionLayoutPayload'),code.indexOf('      function keepCaptionSelection'));
 const context=vm.createContext({state:{manuscriptLanguage:'ht',captionLines:1},$:()=>({value:'Lè Jezi retounen'}),normalizeCaptionLineMode:x=>x});vm.runInContext(fn,context);assert.equal(context.captionLayoutPayload().language,'ht');context.state.manuscriptLanguage='fr';assert.equal(context.captionLayoutPayload().language,'fr');
});
test('manual subtitle editing also keeps decimal commas as one token',()=>{
 const code=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/10-caption-inspector-presets.js',import.meta.url),'utf8');const begin=code.indexOf('      function editableCaptionTokens'),end=code.indexOf('      function anytimeCaptionRange');const context=vm.createContext({});vm.runInContext(code.slice(begin,end),context);assert.ok(context.editableCaptionTokens('Il reste 3,5 minutes.').includes('3,5'));
});
test('Haitian natural grouping preserves words while keeping particles with the following phrase',()=>{
 const words=timed('Nou pral antre nan wayòm Bondye paske li renmen nou epi li vle sove nou.','ht');
 for(const fn of [buildCaptions,regroupCaptions]){const cues=fn(words,{language:'ht',naturalPunctuation:true,maxWords:10,maxChars:24,maxLines:1,captionLines:1});assert.ok(cues.every(c=>!/(?:^|\s)(?:pral|nan|pou|ap|te)$/u.test(c.text)));assert.equal(formatDisplayWords(cues.flatMap(c=>c.words)),formatDisplayWords(words));}
});
