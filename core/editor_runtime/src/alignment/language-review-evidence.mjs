import {captionHaitianOrthographyKey} from '../caption-comparison.mjs';

// Resolve recognizer spelling only with two distinct local checkpoints, one
// with measured token times. The manuscript alone is never audio evidence.
const compact=value=>captionHaitianOrthographyKey(value).replace(/\s/g,'');
function evidenceForms(expected,language) {
 const literal=compact(expected),forms=new Set([literal]);
 if(language!=='ht')return forms;
 // Bounded recognizer spellings of a manuscript lexeme, not a general fuzzy
 // match: e.g. kriye (cry) must never become priye (pray).
 const spellings={bondye:['bodye','bòdye','bodiyo','bodie','bondieu'],
  pwofesi:['poufesi','pwofesi'],vrèman:['vreman'],jodi:['jòdi'],
  senserite:['seserite','seseriti','sensirite','seseriti'],
  '2siy':['desi','desiy','2si'],'desiy':['desi','2si','2siy'],
  suisprêt:['swipre','sipre','suipre','supre','sypre','soupre']};
 for(const value of spellings[literal]||[])forms.add(compact(value));
 return forms;
}
function supportFor(issue,forms,evidence) {
 const rows=evidence.segments||[],timed=rows.some(w=>w.timingSource==='dtw');
 const padding=timed?.65:1.6;
 for(let first=0;first<rows.length;first++) {
  if(rows[first].start>issue.end+padding||rows[first].end<issue.start-padding)continue;
  for(let last=first;last<Math.min(rows.length,first+7);last++) {
   const part=rows.slice(first,last+1);
   if(part.some((w,index)=>index&&w.start-part[index-1].end>.65))break;
   if(part.at(-1).end-part[0].start>Math.max(3,issue.end-issue.start+1))break;
   const key=compact(part.map(w=>w.text||w.display).join(' '));
   if(!forms.has(key))continue;
   const midpoint=(part[0].start+part.at(-1).end)/2;
   if(Math.abs(midpoint-(issue.start+issue.end)/2)>padding+Math.max(.1,(issue.end-issue.start)/2))continue;
   return {model:evidence.model,start:part[0].start,end:part.at(-1).end,
    transcript:part.map(w=>w.text||w.display).join(' '),timingSource:part.every(w=>w.timingSource==='dtw')?'dtw':'segment'};
  }
 }
 return null;
}
export function resolveLanguageReviewEvidence(plan,aligned,evidence=[],language='ht') {
 if(language!=='ht')return {...plan,reviewResolutions:[]};
 const resolutions=[],replacements=new Map();
 for(const issue of plan.issues||[]) {
  if(issue.type!=='mismatch'||issue.confirmedError||issue.confirmedCut||issue.strict)continue;
  const operations=(aligned.operations||[]).filter(op=>op.issueId===issue.id);
  const expected=operations.filter(op=>op.expected).map(op=>op.expected);
  const heard=(plan.words||[]).filter(word=>word.issueId===issue.id);
  if(!expected.length||!heard.length||heard.some(w=>w.userKept||w.reviewDismissed||w.matchType==='edited'))continue;
  const target=expected.map(w=>w.display).join(' '),forms=evidenceForms(target,language);
  if(expected.some(w=>w.captionUnitKind==='scripture'))continue;
  if(/\d/.test(target)&&!['2siy','desiy'].includes(compact(target)))continue;
  if(/(?:^|\s)(?:pa|p|pat|pap|poko|ni|non)(?:\s|$)/i.test(target+' '+issue.spokenText))continue;
  if(compact(target).length<3)continue;
  const proof=evidence.map(item=>supportFor(issue,forms,item)).filter(Boolean);
  const distinct=[...new Map(proof.map(item=>[item.model,item])).values()];
  if(distinct.length<2||!distinct.some(item=>item.timingSource==='dtw'))continue;
  // Never apply a numeric, polarity or person change based on approximate
  // spellings. Any non-literal form must come from the bounded list above.
  const first=heard[0],last=heard.at(-1),duration=last.end-first.start;
  const words=expected.map((reference,index)=>({...first,...reference,
   display:reference.display,text:reference.display,
   start:heard.length===expected.length?heard[index].start:first.start+duration*index/expected.length,
   end:heard.length===expected.length?heard[index].end:first.start+duration*(index+1)/expected.length,
   ...(Number.isFinite(first.sourceStart)&&Number.isFinite(last.sourceEnd)?{
    sourceStart:heard.length===expected.length?heard[index].sourceStart:first.sourceStart+(last.sourceEnd-first.sourceStart)*index/expected.length,
    sourceEnd:heard.length===expected.length?heard[index].sourceEnd:first.sourceStart+(last.sourceEnd-first.sourceStart)*(index+1)/expected.length}:{}),
   originalDisplay:heard.map(w=>w.recognizedDisplay||w.originalDisplay||w.display).join(' '),
   recognizedDisplay:heard.map(w=>w.recognizedDisplay||w.originalDisplay||w.display).join(' '),
   sourceWords:heard.map(w=>({...w})),expectedDisplay:reference.display,referenceExpected:reference.display,
   matchType:'match',issueType:'',issueId:'',action:'',autoCorrected:true,ccReferenceReview:true,
   audioVerified:true,pronunciationEquivalent:true,manuscriptPreferred:true,
   audioVerification:distinct,reviewResolution:'independent-recognizer-spelling'}));
  replacements.set(issue.id,{first,words});resolutions.push({issueId:issue.id,
   start:issue.start,end:issue.end,spokenText:issue.spokenText,expectedText:target,
   rule:'independent-recognizer-spelling',evidence:distinct});
 }
 const words=[];for(const word of plan.words||[]) {
  const replacement=replacements.get(word.issueId);
  if(!replacement)words.push(word);else if(word===replacement.first)words.push(...replacement.words);
 }
 return {...plan,words,issues:(plan.issues||[]).filter(issue=>!replacements.has(issue.id)),reviewResolutions:resolutions};
}
