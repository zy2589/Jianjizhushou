import {captionHaitianOrthographyKey,captionLanguageCardinalValue,captionLanguageReviewDiffers} from '../caption-comparison.mjs';
const text=words=>words.map(w=>w.display||w.text||'').join(' ');
const raw=value=>String(value||'').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu,'');
const canonical=value=>raw(captionHaitianOrthographyKey(value));
const keys=(value,language='ht')=>new Set([raw(value),language==='ht'?canonical(value):raw(value)].filter(Boolean));
const overlaps=(a,b)=>[...a].some(key=>b.has(key));
const distinct=proof=>[...new Map(proof.filter(Boolean).map(p=>[p.model,p])).values()];
const sufficient=proof=>proof.length>=2&&proof.some(p=>p.timingSource==='dtw');
const boundaryKey=value=>raw(value).replace(/([bcdfghjklmnpqrstvwxz])\1+/g,'$1');
function distance(a,b){let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next;}return row[b.length];}
function spans(evidence,query,{boundary=false,anchor=false}={}) {
 const language=evidence.language||'ht',sourceRows=evidence.segments||[];
 if(sourceRows.length&&(sourceRows[0].start>query.end+2||sourceRows.at(-1).end<query.start-2))return [];
 const wanted=new Set((query.forms||[query.text]).flatMap(value=>[...keys(value,language)])),result=[],rows=(evidence.segments||[]).filter(w=>raw(w.text||w.display));
 for(let first=0;first<rows.length;first++) {
  if(rows[first].start>query.end+1.4||rows[first].end<query.start-1.4)continue;
  for(let end=first+1;end<=Math.min(rows.length,first+12);end++) {
   const part=rows.slice(first,end);if(part.some((w,i)=>i&&w.start-part[i-1].end>.8))break;
   if(part.at(-1).end-part[0].start>Math.max(4,query.end-query.start+1))break;
   const heard=text(part),found=keys(heard,language),timed=part.every(w=>w.timingSource==='dtw');
   const hit=overlaps(wanted,found)||boundary&&boundaryKey(heard)===boundaryKey(query.text)||anchor&&[...wanted].some(a=>[...found].some(b=>{
    const x=a.normalize('NFD').replace(/\p{M}/gu,''),y=b.normalize('NFD').replace(/\p{M}/gu,'');
    return x===y||Math.min(x.length,y.length)>=4&&distance(x,y)<=1||
      Math.min(x.length,y.length)>=5&&x.slice(0,2)===y.slice(0,2)&&distance(x,y)<=2||['non:nou','nou:non'].includes(x+':'+y);
   }));
   if(!hit)continue;
   const padding=timed?.65:1.5,mid=(part[0].start+part.at(-1).end)/2;
   if(Math.abs(mid-(query.start+query.end)/2)>padding+(query.end-query.start)/2)continue;
   result.push({model:evidence.model,start:part[0].start,end:part.at(-1).end,transcript:heard,timingSource:timed?'dtw':'segment',
    wordTimes:part.map(w=>({text:w.text||w.display,start:w.start,end:w.end})),first,rowEnd:end,rows});
  }
 }
 return result.sort((a,b)=>Math.abs((a.start+a.end)-(query.start+query.end))-Math.abs((b.start+b.end)-(query.start+query.end)));
}
const proofFor=(queries,evidence,options={})=>{
 for(const query of queries){const proof=distinct(evidence.map(e=>spans(e,query,options)[0]));if(sufficient(proof))return proof.map(({rows,first,rowEnd,...p})=>p);}
 return [];
};
const referenceForms={
 toupre:['toupri','tout pri'],bondoktrin:['bo doktrin'],biblik:['blik'],
 prepareou:['peparou','peparo','preparo'],pokofèmen:['pa ko fèmen','pa kou feme','pa kou fermi'],
};
const speechForms={osiri:{forms:['ou siri','oserye','osèrye'],display:'oserye'},pouswiv:{forms:['pousuiv']},etidbiblik:{forms:['etude biblik','etu biblik','etil biblik']}};
function citationKey(value) {
 const clean=String(value||'').normalize('NFC').toLowerCase().replace(/(\p{L})(\d)|(\d)(\p{L})/gu,'$1$3 $2$4').replace(/[^\p{L}\p{M}\p{N} ]/gu,' ').trim();
 const match=clean.match(/^(?:(1|2|3|de|twa)\s+)?(revelasyon|apokalips|matye|matche|mathieu|jan|timote|filipyen|filipyè|filipye)\s+(.+)$/u);
 if(!match)return '';
 const book={apokalips:'revelasyon',matche:'matye',mathieu:'matye',filipyè:'filipyen',filipye:'filipyen'}[match[2]]||match[2];
 const terms=match[3].split(/\s+/).filter(w=>!['vèsè','vesè','verset','versets','verse','chapit','vè','sè'].includes(w));
 const numbers=terms.map(w=>/^\d+$/.test(w)?String(Number(w)):captionLanguageCardinalValue(w,'ht'));
 if(numbers.some(n=>n===null)||numbers.length<1||numbers.length>3)return '';
 return (match[1]?captionLanguageCardinalValue(match[1],'ht')||match[1]:'')+book+'|'+numbers.join(':');
}
function citationProof(issue,operations,evidence) {
 const group=operations.filter(o=>o.issueId===issue.id),unit=group.find(o=>o.expected?.captionUnitKind==='scripture')?.expected?.captionUnitId;
 if(!unit)return [];
 const whole=operations.filter(o=>o.expected?.captionUnitId===unit),target=citationKey(text(whole.map(o=>o.expected)));
 const heard=operations.filter(o=>o.spoken?.captionUnitId===unit).map(o=>o.spoken);if(!target||!heard.length)return [];
 const query={start:heard[0].start,end:heard.at(-1).end};const proof=[];
 for(const e of evidence){const rows=(e.segments||[]).filter(w=>raw(w.text||w.display));let found=null;
  for(let i=0;i<rows.length&&!found;i++){if(rows[i].start>query.end+1.2||rows[i].end<query.start-1)continue;
   for(let j=i+1;j<=Math.min(rows.length,i+12);j++){const part=rows.slice(i,j);if(part.at(-1).end>query.end+1.4)break;if(citationKey(text(part))===target){found={model:e.model,start:part[0].start,end:part.at(-1).end,transcript:text(part),timingSource:part.every(w=>w.timingSource==='dtw')?'dtw':'segment'};break;}}
  }if(found)proof.push(found);
 }const unique=distinct(proof);return sufficient(unique)?unique:[];
}
function surrounding(issue,words) {
 const heard=words.filter(w=>w.issueId===issue.id);
 const before=[...words].reverse().find(w=>w.issueId!==issue.id&&w.end<=issue.start+.025);
 const after=words.find(w=>w.issueId!==issue.id&&w.start>=issue.end-.025);
 return {heard,before,after};
}
export function decideAcceptedSpeechReview(issue,words,operations,evidence,language='ht') {
 evidence=evidence.map(e=>({...e,language}));
 const expected=issue.expectedText||issue.expected||'',spoken=issue.spokenText||issue.spoken||'',{heard,before,after}=surrounding(issue,words);
 const keep=(action,rule,proof,displayText)=>({issueId:issue.id,action,rule,evidence:proof,expectedText:expected,spokenText:spoken,...(displayText?{displayText}:{})});
 if(heard.some(w=>w.userKept||w.reviewDismissed||w.matchType==='edited'))return keep('manual','existing-user-word-decision',[]);
 if(issue.confirmedError||issue.confirmedCut)return keep('manual','explicit-review-decision',[]);
 if(issue.type==='missing') {
  // A reference-only word may be fused into its adjacent spoken word (n+a=na).
  if(before&&after) {
   const positiveQueries=[{text:before.display+' '+expected,start:before.start,end:issue.end},
    {text:expected+' '+after.display,start:issue.start,end:after.end}];
   if(language==='ht'&&raw(expected)==='a'&&raw(before.display)==='n'){
    const proof=proofFor(positiveQueries,evidence);
    if(proof.length)return {...keep('expand-before','audible-fused-word',proof),wordStart:before.start,wordEnd:before.end,
      expandedEnd:Math.max(before.end,Math.min(after.start,...proof.map(p=>p.end))),displayText:before.display+' '+expected};
   }
   const absent=[];let contradictoryAudio=false;
   const afterNext=words.find(w=>w.start>=after.end-.01&&w!==after);
   for(const e of evidence){const left=spans(e,{text:before.display,start:before.start,end:before.end},{anchor:true}),right=[...spans(e,{text:after.display,start:after.start,end:after.end},{anchor:true}),
      ...(afterNext?spans(e,{text:after.display+' '+afterNext.display,start:after.start,end:afterNext.end},{anchor:true}):[])];let found=null;
    for(const a of left){for(const b of right){if(b.first<a.rowEnd||b.start-a.end>.8)continue;const middle=a.rows.slice(a.rowEnd,b.first);
     if(a.timingSource==='dtw'&&b.timingSource==='dtw'&&middle.some(w=>overlaps(keys(w.text||w.display,language),keys(expected,language))||
       captionLanguageCardinalValue(expected,language)!==null&&captionLanguageCardinalValue(w.text||w.display,language)===captionLanguageCardinalValue(expected,language)))contradictoryAudio=true;
     if(middle.length)continue;
     found={model:e.model,start:a.end,end:b.start,transcript:a.transcript+' | '+b.transcript,timingSource:a.timingSource==='dtw'&&b.timingSource==='dtw'?'dtw':'segment',absentReference:expected};break;}if(found)break;}
    if(found)absent.push(found);
   }
   const proof=distinct(absent);if(!contradictoryAudio&&sufficient(proof))return keep('clear-reference-only','no-corresponding-reference-speech',proof);
  }
  return keep('manual','reference-audio-not-resolved',[]);
 }
 if(!heard.length)return keep('manual','no-linked-spoken-word',[]);
 if(expected&&expected!=='—'&&!captionLanguageReviewDiffers(spoken,expected,language))return keep('keep-spoken','accepted-orthographic-form',[]);
 const referenceOps=operations.filter(o=>o.issueId===issue.id&&o.expected),reference=referenceOps.map(o=>o.expected);
 if(reference.some(w=>w.captionUnitKind==='scripture')) {
  const proof=citationProof(issue,operations,evidence);return proof.length?keep('use-reference','exact-citation-audio',proof):keep('manual','citation-audio-disagreement',[]);
 }
 const hasReference=!!expected&&expected!=='—';
 const referenceQueries=hasReference&&raw(expected).length>=3?[{text:expected,start:issue.start,end:issue.end}]:[];
 if(hasReference){if(after)referenceQueries.push({text:expected+' '+after.display,start:issue.start,end:after.end});if(before)referenceQueries.push({text:before.display+' '+expected,start:before.start,end:issue.end});}
 const special=language==='ht'?referenceForms[canonical(expected)]||[]:[];
 if(special.length)referenceQueries.unshift({text:expected,forms:[expected,...special],start:issue.start,end:issue.end});
 const proofReference=proofFor(referenceQueries,evidence);
 if(proofReference.length)return keep('use-reference','reference-reading-corroborated',proofReference);
 const literalReference=referenceQueries.length?distinct(evidence.map(e=>spans(e,referenceQueries[0])[0])):[];
 const actual=text(heard),queries=[];
 if(raw(actual).length>=4)queries.push({text:actual,start:issue.start,end:issue.end});
 if(before)queries.push({text:before.display+' '+actual,start:before.start,end:issue.end});
 if(after)queries.push({text:actual+' '+after.display,start:issue.start,end:after.end});
 if(before&&after)queries.unshift({text:before.display+' '+actual+' '+after.display,start:before.start,end:after.end});
 const actualForm=language==='ht'?speechForms[canonical(actual)]:null;if(actualForm)queries.push({text:actual,forms:[actual,...actualForm.forms],start:issue.start,end:issue.end});
 const numericReference=captionLanguageCardinalValue(expected,language);
 if(numericReference!==null&&!/^\d+$/.test(raw(actual)))return keep('manual','unresolved-number-pronunciation',[]);
 if(language==='ht'&&expected&&spoken.split(/\s+/).length!==expected.split(/\s+/).length&&raw(spoken).length>=5&&boundaryKey(spoken)===boundaryKey(expected)){
  const proof=proofFor([...queries,{text:expected,start:issue.start,end:issue.end}],evidence,{boundary:true});
  if(proof.length)return keep('use-reference','accepted-word-boundary-grammar',proof);
 }
 const actualProof=proofFor(queries,evidence);
 if(actualProof.length){
  if(literalReference.length&&raw(expected)!==raw(actual)&&captionLanguageReviewDiffers(actual,expected,language))return keep('manual','independent-readings-conflict',[]);
  return keep('keep-spoken','recording-matches-spoken-caption',actualProof,actualForm?.display);
 }
 // Optional demonstrative/possessive article is already audible in the
 // primary caption and is an accepted grammar form, not a deletion request.
 if(language==='ht'&&((raw(actual)==='a'&&raw(before?.display)==='sa')||(raw(actual)==='an'&&['mwen','nou','ou'].includes(canonical(before?.display))))){
  const proof=proofFor([{text:before.display,start:before.start,end:before.end}],evidence);
  if(proof.length)return keep('keep-spoken','accepted-article-grammar',proof);
 }
 return keep('manual','independent-readings-not-conclusive',[]);
}

export function applyAcceptedSpeechReviews(plan,aligned,evidence,language='ht') {
 if(!['en','fr','ht'].includes(language))return plan;
 let words=(plan.words||[]).map(w=>({...w}));const removed=new Set(),decisions=[];
 for(const issue of plan.issues||[]){
  const decision=decideAcceptedSpeechReview(issue,words,aligned.operations||[],evidence,language);
  decisions.push(decision);if(decision.action==='manual')continue;
  const linked=words.filter(w=>w.issueId===issue.id);
  const common={issueId:'',action:'',audioVerification:decision.evidence,acceptedUnderSpeechPolicy:true,
   reviewResolution:decision.rule,audioVerified:sufficient(decision.evidence)};
  if(decision.action==='expand-before'){
   const at=words.findIndex(w=>Math.abs(w.start-decision.wordStart)<.002&&Math.abs(w.end-decision.wordEnd)<.002);
   if(at<0)continue;
   words[at]={...words[at],...common,display:decision.displayText,text:decision.displayText,
    end:decision.expandedEnd,
    ...(Number.isFinite(words[at].sourceStart)&&Number.isFinite(words[at].sourceEnd)?{
     sourceEnd:words[at].sourceStart+(decision.expandedEnd-words[at].start)*(words[at].sourceEnd-words[at].sourceStart)/(words[at].end-words[at].start)}:{}),
    expectedDisplay:decision.displayText,referenceExpected:decision.displayText,
    matchType:'match',issueType:'',autoCorrected:true,pronunciationEquivalent:true};
  }else if(decision.action==='use-reference'){
   const expected=(aligned.operations||[]).filter(o=>o.issueId===issue.id&&o.expected).map(o=>o.expected);
   if(!expected.length||!linked.length)continue;
   const first=linked[0],last=linked.at(-1),span=last.end-first.start;
   const measured=decision.evidence.find(p=>p.timingSource==='dtw'&&p.wordTimes?.length===expected.length&&
    p.wordTimes.every(w=>w.end>first.start&&w.start<last.end))?.wordTimes;
   const boundary=(index,end=false)=>linked.length===expected.length?linked[index][end?'end':'start']:
    measured?Math.max(first.start,Math.min(last.end,measured[index][end?'end':'start'])):
    first.start+span*(index+(end?1:0))/expected.length;
   const replacement=expected.map((reference,i)=>({...first,...reference,...common,
    ...(linked.length===expected.length?linked[i]:{}),...common,
    display:reference.display,text:reference.display,expectedDisplay:reference.display,referenceExpected:reference.display,
    norm:reference.norm,
    captionUnitId:reference.captionUnitId||(expected.length>1?'accepted:'+issue.id:first.captionUnitId),
    captionUnitKind:reference.captionUnitKind||(expected.length>1?'phrase':first.captionUnitKind),
    keepWithPrevious:reference.keepWithPrevious||i>0,
    start:boundary(i),end:boundary(i,true),
    ...(Number.isFinite(first.sourceStart)&&Number.isFinite(last.sourceEnd)?{
     sourceStart:linked.length===expected.length?linked[i].sourceStart:first.sourceStart+(last.sourceEnd-first.sourceStart)*(boundary(i)-first.start)/span,
     sourceEnd:linked.length===expected.length?linked[i].sourceEnd:first.sourceStart+(last.sourceEnd-first.sourceStart)*(boundary(i,true)-first.start)/span}:{}),
    matchType:'match',issueType:'',autoCorrected:true,pronunciationEquivalent:true,manuscriptPreferred:true}));
   words=words.flatMap(w=>w===first?replacement:w.issueId===issue.id?[]:[w]);
  }else if(decision.action==='keep-spoken'){
   if(!linked.length)continue;
   words=words.map(w=>w.issueId===issue.id?{...w,...common,
    display:decision.displayText&&linked.length===1?decision.displayText:w.display,
    text:decision.displayText&&linked.length===1?decision.displayText:w.display,
    matchType:'spoken_variant',issueType:'audio_verified_variant',semanticVariant:true,
    autoCorrected:!!decision.displayText,verifiedExpectedText:decision.expectedText}:w);
  }
  // A reference-only decision removes the placeholder only; no word or audio
  // segment is created, deleted or moved to fill a missing manuscript phrase.
  removed.add(issue.id);
 }
 return {...plan,words,issues:(plan.issues||[]).filter(i=>!removed.has(i.id)),
  reviewResolutions:[...(plan.reviewResolutions||[]),...decisions.filter(d=>removed.has(d.issueId))],
  speechReviewDecisions:decisions};
}
