// The supplied manuscript defines lexical units; ASR boxes only provide time.
const letters = value => String(value || '').normalize('NFC').toLocaleLowerCase()
  .replace(/[’']/g,"'").replace(/[^\p{L}\p{M}\p{N}']/gu,'');
const tokens = value => String(value || '').normalize('NFC').match(/[\p{L}\p{M}\p{N}]+(?:[’'][\p{L}\p{M}\p{N}]+)*/gu) || [];
const stopped = value => /[.!?;:,…]["”’)]*$/u.test(String(value || ''));
export function mergeManuscriptFragments(words = [], script = '', {normalize = letters, preserveDisplay = false} = {}) {
  const reference = tokens(script), vocabulary = new Map(reference.map(display=>[letters(display),display]));
  const phrases = new Set();
  for(let i=0;i<reference.length;i++)for(let n=2;n<=4&&i+n<=reference.length;n++)phrases.add(reference.slice(i,i+n).map(letters).join(' '));
  const output=[];
  for(let i=0;i<words.length;i++){
    let match=null;
    for(let n=2;n<=4&&i+n<=words.length;n++){
      const span=words.slice(i,i+n),keys=span.map(w=>letters(w.display));
      if(keys.some(k=>!k)||span.some(w=>tokens(w.display).length!==1||!Number.isFinite(Number(w.start))||!Number.isFinite(Number(w.end))||Number(w.end)<=Number(w.start))||
        span.slice(0,-1).some(w=>stopped(w.display))||
        span.slice(1).some((w,j)=>Number(w.start)-Number(span[j].end)>.45||Number(w.start)<Number(span[j].start)||w.reviewGapBefore||span[j].reviewGapAfter))break;
      const joined=keys.join(''),target=vocabulary.get(joined);
      if(!target||!/[\p{L}]/u.test(joined)||phrases.has(keys.join(' ')))continue;
      // Existing review decisions survive reflow. Keep those token records,
      // rather than discarding separate issue IDs while combining text.
      match={n,span,target,preserve:span.some(w=>w.issueId||w.userKept||w.reviewDismissed||w.matchType==='edited')};break;
    }
    if(!match){output.push({...words[i]});continue;}
    const {n,span,target}=match,first=span[0],last=span.at(-1);
    if(match.preserve){
      const id=`word:${i}:${first.sourceStart??first.start}:${target}`;
      output.push(...span.map((word,index)=>({...word,captionUnitId:id,captionUnitKind:'word',
        manuscriptWord:target,keepWithPrevious:index>0||!!word.keepWithPrevious})));
      i+=n-1;continue;
    }
    const prefix=String(first.display).match(/^[^\p{L}\p{M}\p{N}]*/u)?.[0]||'';
    const suffix=String(last.display).match(/[^\p{L}\p{M}\p{N}]*$/u)?.[0]||'';
    const display=preserveDisplay?span.map(w=>w.display).join(" "):prefix+target+suffix;
    output.push({...first,display,norm:normalize(prefix+target+suffix),end:last.end,
      ...(Number.isFinite(last.sourceEnd)?{sourceEnd:last.sourceEnd}:{}),
      originalDisplay:span.map(w=>w.originalDisplay||w.display).join(' '),
      recognizedDisplay:span.map(w=>w.recognizedDisplay||w.display).join(' '),
      manuscriptWord:target,manuscriptJoined:true,sourceWords:span.flatMap(w=>w.sourceWords||[{...w}])});
    i+=n-1;
  }
  return output;
}
