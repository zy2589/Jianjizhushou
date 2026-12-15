import {preferManuscriptHomophones,manuscriptHomophones} from './manuscript-homophones.mjs';
// Manuscript disagreement is not itself an error in the recording. Keep the
// actual speech only when two distinct local models independently confirm it.
const tokens = value => String(value || '').normalize('NFKC').toLocaleLowerCase()
  .match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)?.map(x=>x.replace(/['’]/g,'')) || [];
const contains = (text, phrase) => {
  const haystack=tokens(text),needle=tokens(phrase);
  return needle.length>0 && haystack.some((_,i)=>needle.every((word,j)=>haystack[i+j]===word));
};
export async function verifySpokenVariants(plan, verify, {limit=6,language='en'}={}) {
  plan=preferManuscriptHomophones(plan,language);
  const candidates=(plan?.issues || []).filter(issue=>issue.type==='mismatch' &&
    !issue.scripture && !issue.strict && !issue.confirmedError &&
    !manuscriptHomophones(issue.spokenText,issue.expectedText,language) &&
    Number(issue.end)>Number(issue.start) && Number(issue.end)-Number(issue.start)<=10 &&
    tokens(issue.spokenText).length && tokens(issue.spokenText).join(' ')!==tokens(issue.expectedText).join(' '));
  const accepted=[];
  for(const issue of candidates.slice(0,limit)) {
    const words=(plan.words||[]).filter(w=>Number(w.end)>issue.start && Number(w.start)<issue.end);
    if(!words.length || words.some(w=>w.scriptureReference))continue;
    const spoken=words.map(w=>w.recognizedDisplay || w.originalDisplay || w.display).join(' ');
    // Single-word agreements need adjacent spoken context, not a coincidental
    // occurrence elsewhere in the padded listening window.
    const all=plan.words||[],first=all.indexOf(words[0]),last=all.indexOf(words.at(-1));
    const context=all.slice(Math.max(0,first-2),Math.min(all.length,last+3));
    if(context.length<3)continue;
    const phrase=context.map(w=>w.recognizedDisplay || w.originalDisplay || w.display).join(' ');
    let evidence=[];try{evidence=await verify({...issue,verificationText:phrase});}catch{continue;}
    const valid=evidence.filter(item=>!item.error && item.model && item.window && contains(item.transcript,phrase));
    if(new Set(valid.map(item=>item.model)).size<2)continue;
    accepted.push({id:issue.id,spokenText:spoken,expectedText:issue.expectedText,
      evidence:valid.map(({model,transcript,window})=>({model,transcript,window}))});
  }
  const byId=new Map(accepted.map(item=>[item.id,item]));
  return {...plan,words:(plan.words||[]).map(word=>{
    const proof=byId.get(word.issueId);if(!proof)return word;
    const display=word.recognizedDisplay || word.originalDisplay || word.display;
    return {...word,display,text:display,autoCorrected:false,audioVerified:true,
      audioVerification:proof.evidence,verifiedExpectedText:proof.expectedText,
      matchType:'spoken_variant',issueType:'audio_verified_variant',issueId:'',action:''};
  }),issues:(plan.issues||[]).filter(issue=>!byId.has(issue.id)),audioVerifiedVariants:accepted};
}
