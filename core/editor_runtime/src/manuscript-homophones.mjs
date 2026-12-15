// Acoustic evidence cannot choose the spelling of an actual homophone. The
// supplied manuscript owns that choice. Dictionaries stay language-specific;
// no fuzzy phonetic matching or accent folding is used for this policy.
const key = value => String(value || '').normalize('NFC').toLocaleLowerCase()
  .replace(/[’']/g,"'").replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu,'');
const groups = {
 en:[['to','too','two','2'],['there','their',"they're"],['your',"you're"],['its',"it's"],
  ['here','hear'],['no','know'],['right','write'],['one','won','1'],['son','sun'],
  ['see','sea'],['buy','by','bye'],['whole','hole'],['peace','piece'],['for','four','fore','4']],
 fr:[['a','à'],['ou','où'],['ces','ses'],['ce','se'],["c'est","s'est"],['son','sont'],
  ['on','ont'],['leur','leurs'],['ça','sa'],['la','là',"l'a"],['mais','mets','met'],
  ['écouter','écouté','écoutez'],['parler','parlé','parlez'],['aimer','aimé','aimez']],
 ht:[],
};
export function manuscriptHomophones(spoken, expected, language='en') {
 const a=key(spoken),b=key(expected);if(!a||!b||a===b)return false;
 return (groups[String(language||'en').toLowerCase()]||[]).some(group=>group.includes(a)&&group.includes(b));
}
export function preferManuscriptHomophones(plan={},language='en') {
 const touched=new Set();
 const words=(plan.words||[]).map(word=>{
  const spoken=word.recognizedDisplay || word.originalDisplay || word.display;
  const expected=word.expectedDisplay || word.referenceExpected || '';
  if(!manuscriptHomophones(spoken,expected,language))return word;
  // Repeated takes and omissions still require their existing review/cut policy.
  if(['repeat','missing'].includes(word.issueType))return word;
  if(word.issueId)touched.add(word.issueId);
  return {...word,display:expected,text:expected,originalDisplay:spoken,recognizedDisplay:spoken,
   expectedDisplay:expected,referenceExpected:expected,autoCorrected:true,ccReferenceReview:true,
   manuscriptPreferred:true,pronunciationEquivalent:true,matchType:'match',issueType:'',issueId:'',action:'',
   audioVerified:false,...(word.audioVerification?{homophoneAudioEvidence:word.audioVerification}:{}),
   audioVerification:undefined};
 });
 const unresolved=new Set(words.map(w=>w.issueId).filter(Boolean));
 return {...plan,words,issues:(plan.issues||[]).filter(i=>!touched.has(i.id)||unresolved.has(i.id)),
  ...(plan.audioVerifiedVariants?{audioVerifiedVariants:plan.audioVerifiedVariants.filter(item=>!touched.has(item.id)&&!manuscriptHomophones(item.spokenText,item.expectedText,language))}:{})};
}
