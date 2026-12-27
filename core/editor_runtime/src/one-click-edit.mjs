// This workflow edits an already prepared source: no denoise, silence removal or export.
export const ONE_CLICK_EDIT_DEFAULTS = Object.freeze({name:'一键剪辑',denoise:false,trimPauses:false,autoExport:false});
export const oneClickWords = value => String(value || '').normalize('NFKC').toLocaleLowerCase()
  .match(/[\p{L}\p{N}]+(?:[’'][\p{L}\p{N}]+)*/gu)?.map(word=>word.replace(/[’']/g,'')) || [];
const occurrences = (words, phrase) => {
  let count=0;
  for(let i=0;i<=words.length-phrase.length;i++) if(phrase.every((word,j)=>word===words[i+j])) count++;
  return count;
};

export function literalRetakeCandidates({operations=[],script=''}={}) {
  const live=operations.filter(op=>op?.spoken && Number.isFinite(op.spoken.start) && Number.isFinite(op.spoken.end))
    .sort((a,b)=>a.spoken.start-b.spoken.start || a.spoken.end-b.spoken.end);
  const reference=oneClickWords(script), candidates=[];
  for(let index=0;index<live.length;index++) {
    for(let length=Math.min(12,Math.floor((live.length-index)/2));length>=3;length--) {
      const earlier=live.slice(index,index+length),later=live.slice(index+length,index+length*2);
      if([...earlier,...later].some(op=>op.expected?.strict || op.expected?.scriptureReference || op.spoken?.recoveredFromManuscript)) continue;
      const phrase=oneClickWords(earlier.map(op=>op.spoken.display).join(' '));
      if(phrase.length<3 || phrase.join(' ')!==oneClickWords(later.map(op=>op.spoken.display).join(' ')).join(' ')) continue;
      if(occurrences(reference,phrase)!==1) continue; // Respect deliberate manuscript repetition.
      if(earlier.every(op=>op.expected)&&later.every(op=>op.expected)) continue;
      if(![...earlier,...later].some(op=>op.expected)) continue;
      const start=earlier[0].spoken.start,end=earlier.at(-1).spoken.end, keepStart=later[0].spoken.start,keepEnd=later.at(-1).spoken.end;
      if(!(end>start && keepStart>=end-.04 && keepStart-end<=1.5 && keepEnd-start<=12)) continue;
      candidates.push({id:`oneclick-repeat-${index}-${length}`,type:'repeat',start,end,keepStart,keepEnd,phrase,
        spokenText:earlier.map(op=>op.spoken.display).join(' '),expectedText:later.map(op=>op.spoken.display).join(' ')});
      index+=length*2-1;break;
    }
  }
  return candidates.slice(0,8);
}

export async function verifiedRetakePlan(input={}, verify=async()=>[]) {
  const candidates=literalRetakeCandidates(input),cuts=[],pending=[];
  for(const candidate of candidates) {
    let evidence=[];
    try { evidence=await verify(candidate); } catch { /* Keep the issue visible if verification fails. */ }
    const agreed=evidence.length>=2 && new Set(evidence.map(item=>item.model)).size>=2 &&
      evidence.every(item=>!item.error && occurrences(oneClickWords(item.transcript),candidate.phrase)>=2 &&
        (!item.takes || item.takes.length===2 && item.takes.every(text=>occurrences(oneClickWords(text),candidate.phrase)>=1)));
    if(agreed) cuts.push({...candidate,confirmedCut:true,audioVerified:true,reason:'两种本地模型复听均确认同一短句重复，保留后一次'});
    else pending.push({...candidate,confirmedCut:false,needsAudioReview:true,reason:'重复候选尚未取得一致复听证据，保留原片供人工确认'});
  }
  return {...ONE_CLICK_EDIT_DEFAULTS,cuts,pending};
}

export function uncertainCorrectedRetakes(operations=[]) {
  const live=operations.filter(op=>op.spoken).sort((a,b)=>a.spoken.start-b.spoken.start);
  const result=[];
  for(let i=0;i<live.length-1;i++){
    const first=live[i],next=live[i+1],expected=oneClickWords(first.expected?.display).join(' ');
    if(first.reviewResolved || !expected || oneClickWords(first.spoken.display).join(' ')===expected || next.expected)continue;
    if(oneClickWords(next.spoken.display).join(' ')!==expected || next.spoken.start-first.spoken.end>2)continue;
    result.push({id:`oneclick-retake-${i}`,type:'mismatch',label:'疑似读错后重读',start:first.spoken.start,end:first.spoken.end,
      spokenText:first.spoken.display,expectedText:first.expected.display,confirmedCut:false,needsAudioReview:true,action:'review',
      reason:'后一次可能是正确重录；保留两次原声和问题标签，先试听确认，不能直接剪掉后一次。'});
  }
  return result;
}
