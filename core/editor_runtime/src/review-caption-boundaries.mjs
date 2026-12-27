// Review bars are UI annotations, never permission to alter media or cue text.
export function splitReviewCaptionBoundaries(reviews=[],captions=[]) {
 const output=[],changes=[],wordLinks=[];
 const sameScope=(review,caption)=>(!review.captionTrackId||(caption.trackId||'caption')===review.captionTrackId)&&
  (!review.transcriptId||!caption.transcriptId||review.transcriptId===caption.transcriptId)&&
  (!review.sourceMediaId||!caption.sourceMediaId||review.sourceMediaId===caption.sourceMediaId)&&
  (!review.ownerClipId||!caption.ownerClipId||review.ownerClipId===caption.ownerClipId);
 const text=words=>words.map(w=>String(w.display||w.text||'')).filter(Boolean).join(' ');
 for(const review of reviews) {
  if(!['mismatch','missing','repeat','addition','extra'].includes(review.type)){output.push(review);continue;}
  const issue=String(review.issueId||review.id||''),start=Number(review.start),end=Number(review.end);
  if(!issue||!Number.isFinite(start)||!Number.isFinite(end)){output.push(review);continue;}
  const scoped=captions.filter(c=>sameScope(review,c)&&Number.isFinite(Number(c.start))&&Number(c.end)>Number(c.start));
  const linked=scoped.filter(c=>(c.words||[]).some(w=>String(w.issueId||'')===issue&&!w.userKept&&!w.reviewDismissed));
  let targets=linked.length?linked:scoped.filter(c=>Number(c.start)<end&&Number(c.end)>start);
  if(review.type==='missing') {
   const containing=scoped.filter(c=>Number(c.start)<=start&&Number(c.end)>start).sort((a,b)=>Number(b.start)-Number(a.start))[0];
   const after=scoped.filter(c=>Number(c.start)>=start).sort((a,b)=>Number(a.start)-Number(b.start))[0];
   const before=scoped.filter(c=>Number(c.end)<=start).sort((a,b)=>Number(b.end)-Number(a.end))[0];
   targets=[containing||after||before].filter(Boolean);
  }
  if(!targets.length){output.push(review);continue;}
  const alreadyBound=targets.length===1&&start>=Number(targets[0].start)-.00001&&end<=Number(targets[0].end)+.00001;
  if(alreadyBound){output.push(review);continue;}
  const parts=[];
  for(const caption of targets) {
   const selected=(caption.words||[]).filter(w=>!w.userKept&&!w.reviewDismissed&&
    (linked.length?String(w.issueId||'')===issue:Number(w.start)<end&&Number(w.end)>start));
   let a=Math.max(Number(caption.start),selected.length?Math.min(...selected.map(w=>Number(w.start))):start);
   let b=Math.min(Number(caption.end),selected.length?Math.max(...selected.map(w=>Number(w.end))):end);
   a=Math.max(Number(caption.start),Math.min(a,Number(caption.end)-.001));b=Math.max(a+.001,Math.min(Number(caption.end),b));
   const id=targets.length>1?`${review.reviewGroupId||issue}:cue:${caption.id}:at:${Math.round(a*1000)}-${Math.round(b*1000)}`:review.id||issue;
   const part={...review,id,issueId:targets.length>1?id:issue,reviewGroupId:review.reviewGroupId||issue,
    reviewCaptionId:caption.id,start:a,end:b,ownerClipId:caption.ownerClipId||review.ownerClipId,
    ownerClipType:caption.ownerClipType||review.ownerClipType,captionTrackId:caption.trackId||review.captionTrackId||'caption',
    sourceMediaId:caption.sourceMediaId||review.sourceMediaId};
   if(review.type!=='missing'&&selected.length) {
    part.words=selected.map(w=>({...w}));part.spokenText=text(selected.map(w=>({...w,display:w.recognizedDisplay||w.originalDisplay||w.display})));part.text=part.spokenText;
    if(targets.length>1) {
     const references=selected.map(w=>w.referenceExpected||w.expectedDisplay||'');
     part.contextExpectedText=review.contextExpectedText||review.expectedText;
     part.expectedText=references.every(Boolean)?references.join(' '):'';
     part.partialReview=true;
    }
    if(selected.every(w=>Number.isFinite(Number(w.sourceStart))&&Number.isFinite(Number(w.sourceEnd)))) {
     part.sourceStart=Math.min(...selected.map(w=>Number(w.sourceStart)));part.sourceEnd=Math.max(...selected.map(w=>Number(w.sourceEnd)));
    }
    for(const word of selected)if(String(word.issueId||'')===issue)wordLinks.push({word,issueId:part.issueId});
   }
   parts.push(part);output.push(part);
  }
  changes.push({issueId:issue,parts});
 }
 return {reviews:output,changes,wordLinks};
}
