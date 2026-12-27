import crypto from 'node:crypto';
import {markCaptionUnits,attachReferenceCaptionUnits} from '../text-layout.mjs';
import {captionLanguageCardinalValue,captionHaitianOrthographyKey} from '../caption-comparison.mjs';

// Keep spelling (including accents) in the identity key. Accent folding is
// evidence of an ASR variant, never proof that the speaker read the right word.
export const haitianWordKey = value => {
  const text=String(value || '').normalize('NFC').toLowerCase();
  const numeric=text.trim().match(/^(\d+)([.,:])(\d+)(?:[.!?])?$/);
  if(numeric)return numeric[1]+(numeric[2]===','?'.':numeric[2])+numeric[3];
  return text
  .replace(/[’']/g, '').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
};
const folded = value => haitianWordKey(value).normalize('NFD').replace(/\p{M}/gu, '');
const frenchOrthography = value => haitianWordKey(value).replace(/œ/g,'oe').replace(/æ/g,'ae');
const numbers = new Map(Object.entries({youn:'1',de:'2',twa:'3',kat:'4',senk:'5',sis:'6',set:'7',uit:'8',nef:'9',dis:'10',premye:'1e',dezyem:'2e',twazyem:'3e'}));
const frenchNumbers = new Map(Object.entries({un:'1',une:'1',deux:'2',trois:'3',quatre:'4',cinq:'5',six:'6',sept:'7',huit:'8',neuf:'9',dix:'10',premier:'1e',premiere:'1e',deuxieme:'2e',troisieme:'3e'}));
const numericKey = (value, language) => captionLanguageCardinalValue(value,language) ?? (language === 'ht' ? numbers : language === 'fr' ? frenchNumbers : new Map()).get(folded(value)) ?? haitianWordKey(value);
function distance(a,b) {
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++) {
    const next=[i];
    for(let j=1;j<=b.length;j++) next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));
    row=next;
  }
  return row[b.length];
}
export function languageWordRelation(a,b,language) {
  const x=haitianWordKey(a), y=haitianWordKey(b);
  if(x && x===y)return 'match';
  if(!x||!y)return null;
  if(language==='ht'&&captionHaitianOrthographyKey(a)===captionHaitianOrthographyKey(b))return 'match';
  if(language==='fr' && frenchOrthography(x)===frenchOrthography(y))return 'match';
  if(numericKey(x,language)===numericKey(y,language))return 'match';
  const f=folded(x),g=folded(y);
  if(f===g)return 'near';
  // No English stemming/phoneme rules, and no fuzzy matches for short words.
  const shortest=Math.min(f.length,g.length);
  if(shortest>=4 && distance(f,g)<=1)return 'near';
  if(shortest>=8 && distance(f,g)<=2)return 'near';
  return null;
}
const endsSentence = word => /[.!?…]["”’)]*$/.test(word.display || '');
function joinedKey(words, timed=false, language="ht") {
  if(words.length<2)return '';
  for(let i=1;i<words.length;i++) {
    if(endsSentence(words[i-1]))return '';
    if(timed && (words[i].start-words[i-1].end>.45 || words[i].start<words[i-1].start))return '';
  }
  const cardinal=captionLanguageCardinalValue(words.map(w=>w.display).join(' '),language);
  if(cardinal!==null)return cardinal;
  if(words.every(word=>/^\d+$/.test(haitianWordKey(word.display))))return '';
  const key=words.map(word=>haitianWordKey(word.display)).join('');
  return key.length>=4 || (language === 'ht' && /^[wmnklt]ap$/.test(key)) || (language === 'fr' && /^(?:jai|tas|las|cest|sest)$/.test(key)) ? key : '';
}
function combined(words) {
  return {...words[0],display:words.map(w=>w.display).join(' '),norm:words.map(w=>w.norm).join(''),
    start:words[0].start,end:words.at(-1).end,sourceWords:words.map(w=>({...w}))};
}

export function alignLanguageScript({segments=[],script='',duration=0,tokenize,language='ht'}) {
  const label = language === 'ht' ? '海地语' : language === 'fr' ? '法语' : `语种 ${language}`;
  const cleanWord = word => ({...word,norm:language==='ht'?captionHaitianOrthographyKey(word.display).replace(/\s/g,''):haitianWordKey(word.display),expansion:undefined});
  const expected=markCaptionUnits(tokenize(String(script).normalize('NFC')).map(cleanWord).map((word,scriptIndex)=>({...word,scriptIndex})),language);
  const spoken=[];
  for(const segment of segments) {
    const tokens=tokenize(String(segment.text||'').normalize('NFC')).map(cleanWord);
    const start=Number(segment.start),end=Number(segment.end);
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)continue;
    if(!tokens.length && spoken.length && /^[,.;:!?…]+$/.test(String(segment.text||'').trim())) {
      spoken.at(-1).display+=String(segment.text).trim();
      continue;
    }
    tokens.forEach((word,i)=>spoken.push({...word,start:start+(end-start)*i/tokens.length,end:start+(end-start)*(i+1)/tokens.length}));
  }
  const n=expected.length,m=spoken.length;
  if((n+1)*(m+1)>4_000_000)throw new Error(`${label}文案过长，请分段匹配。`);
  const costs=Array.from({length:n+1},()=>new Float64Array(m+1));
  const steps=Array.from({length:n+1},()=>new Uint8Array(m+1));
  const relations=Array.from({length:n+1},()=>new Uint8Array(m+1));
  const ejoins=expected.map((_,i)=>[2,3].map(size=>i+1>=size?joinedKey(expected.slice(i+1-size,i+1),false,language):''));
  const sjoins=spoken.map((_,i)=>[2,3].map(size=>i+1>=size?joinedKey(spoken.slice(i+1-size,i+1),true,language):''));
  const joinMatches=(key,word)=>!!key&&(key===word.norm||key===haitianWordKey(word.display)||
    language==='ht'&&captionHaitianOrthographyKey(key).replace(/\s/g,'')===word.norm);
  for(let i=1;i<=n;i++){costs[i][0]=i;steps[i][0]=1;}
  for(let j=1;j<=m;j++){costs[0][j]=j;steps[0][j]=2;}
  for(let i=1;i<=n;i++)for(let j=1;j<=m;j++) {
    const bookVariant=language==='ht'&&expected[i-1].captionUnitKind==='scripture'&&haitianWordKey(expected[i-1].display)==='filipyen'&&
      ['filipyè','filipye','filipin'].includes(haitianWordKey(spoken[j-1].display));
    const relation=bookVariant?'match':languageWordRelation(expected[i-1].display,spoken[j-1].display,language);
    let best=costs[i-1][j]+1,step=1;
    if(costs[i][j-1]+1<best){best=costs[i][j-1]+1;step=2;}
    if(relation) {
      // Equal-cost repeated words must not jump into a later manuscript
      // sentence. This epsilon only breaks exact alignment-cost ties.
      const candidate=costs[i-1][j-1]+(relation==='match'?0:.48)+i/(n+1)*1e-6;
      if(candidate<=best){best=candidate;step=0;relations[i][j]=relation==='match'?1:2;}
    }
    for(let size=2;size<=3;size++) {
      // Join only exact orthographic splits; never span sentence/pause boundaries.
      if(j>=size && joinMatches(sjoins[j-1][size-2],expected[i-1])) {
        const candidate=costs[i-1][j-size]+.08;
        if(candidate<best){best=candidate;step=size+1;}
      }
      const citation=expected.slice(i-size,i);
      const fusedJohnTen=language==='ht'&&size===2&&i>=2&&citation.every(w=>w.captionUnitKind==='scripture')&&
        haitianWordKey(citation[0].display)==='jan'&&numericKey(citation[1].display,language)==='10'&&/^(jandis|jandiz)$/.test(haitianWordKey(spoken[j-1].display));
      if(i>=size && (joinMatches(ejoins[i-1][size-2],spoken[j-1])||fusedJohnTen)) {
        const candidate=costs[i-size][j-1]+.08;
        if(candidate<best){best=candidate;step=size+3;}
      }
    }
    costs[i][j]=best;steps[i][j]=step;
  }
  const operations=[];let i=n,j=m;
  while(i||j) {
    const step=steps[i][j];
    if(i&&j&&step===0){operations.push({type:relations[i][j]===1?'match':'near',expected:expected[--i],spoken:spoken[--j]});}
    else if(i&&j&&step>=3&&step<=4){const size=step-1;operations.push({type:'match',expected:expected[--i],spoken:combined(spoken.slice(j-size,j)),orthographicJoin:true});j-=size;}
    else if(i&&j&&step>=5){const size=step-3;const word=spoken[--j];for(let k=size-1;k>=0;k--)operations.push({type:'match',expected:expected[i-size+k],spoken:{...word,start:word.start+(word.end-word.start)*k/size,end:word.start+(word.end-word.start)*(k+1)/size},orthographicJoin:true});i-=size;}
    else if(i&&step===1)operations.push({type:'missing',expected:expected[--i]});
    else operations.push({type:'extra',spoken:spoken[--j]});
  }
  operations.reverse();
  let time=0;
  for(const op of operations){if(op.spoken)time=op.spoken.end;if(op.expected)Object.assign(op.expected,{start:op.spoken?.start??time,end:op.spoken?.end??time});}
  attachReferenceCaptionUnits(operations);
  for(let at=0;at<operations.length;at++) {
    const op=operations[at];
    if(op.type!=='extra'||!op.spoken)continue;
    const connectors=language==='ht'?['vèsè','vesè','chapit']:language==='fr'?['verset','versets','chapitre']:[];
    if(!connectors.includes(String(op.spoken.display).toLowerCase().replace(/[.,:;!?]+$/g,'')))continue;
    const before=operations.slice(0,at).reverse().find(item=>item.expected&&item.spoken);
    const after=operations.slice(at+1).find(item=>item.expected&&item.spoken);
    if(before?.type==='match'&&after?.type==='match'&&before.expected.captionUnitKind==='scripture'&&
      before.expected.captionUnitId===after.expected.captionUnitId&&/\d/.test(before.expected.display)&&/\d/.test(after.expected.display)) {
      op.type='format';op.formattingEquivalent=true;
    }
  }
  const issues=[];
  for(let cursor=0;cursor<operations.length;) {
    if(['match','format'].includes(operations[cursor].type)){cursor++;continue;}
    // Keep omitted manuscript words separate from audible substitutions or
    // insertions. Combining both into one issue made a missed word inherit
    // the red mismatch color whenever any neighboring speech was present.
    const start=cursor,operationType=operations[cursor].type;
    // A short ASR-merged phrase is a substitution candidate, not proof of an
    // omission: e.g. "desi" versus "de siy". Preserve the heard words and
    // expose both texts in one review; never manufacture manuscript speech.
    let mixedEnd=cursor;
    while(mixedEnd<operations.length && ['missing','extra'].includes(operations[mixedEnd].type))mixedEnd++;
    const mixed=operations.slice(cursor,mixedEnd),missing=mixed.filter(o=>o.expected),extra=mixed.filter(o=>o.spoken);
    const phraseKey=words=>words.map(w=>{
      const value=folded(w.display);
      const dictionary=language==='ht'?numbers:frenchNumbers;
      return [...dictionary].find(([term,n])=>n===value)?.[0]||value;
    }).join('');
    const a=phraseKey(missing.map(o=>o.expected)),b=phraseKey(extra.map(o=>o.spoken));
    const close=missing.length>0&&missing.length<=3&&extra.length>0&&extra.length<=3&&
      Math.min(a.length,b.length)>=2 && distance(a,b)<=Math.min(3,Math.floor(Math.max(a.length,b.length)*.5));
    const shortSubstitution=missing.length>0&&missing.length<=5&&extra.length>0&&extra.length<=5&&
      !missing.slice(0,-1).some(op=>endsSentence(op.expected))&&
      !extra.slice(0,-1).some(op=>endsSentence(op.spoken))&&
      extra.every((op,index)=>!index||op.spoken.start-extra[index-1].spoken.end<=.6);
    if(close||shortSubstitution)cursor=mixedEnd;
    else while(cursor<operations.length && operations[cursor].type===operationType)cursor++;
    const group=operations.slice(start,cursor),heard=group.filter(o=>o.spoken).map(o=>o.spoken),reference=group.filter(o=>o.expected).map(o=>o.expected);
    const before=operations.slice(0,start).reverse().find(o=>o.spoken)?.spoken;
    const after=operations.slice(cursor).find(o=>o.spoken)?.spoken;
    const from=heard[0]?.start??before?.end??after?.start??0;
    const to=heard.at(-1)?.end??Math.min(after?.start??from+.04,from+.25);
    const type=reference.length&&!heard.length?'missing':'mismatch';
    const issue={id:crypto.randomUUID(),type,label:`${label}待复听`,spokenText:heard.map(w=>w.display).join(' ')||'—',expectedText:reference.map(w=>w.display).join(' ')||'—',start:from,end:Math.max(from+.04,to),reviewOnly:true,suggested:false,confirmedCut:false,confirmedError:false,severity:'medium',reason:`${label}识别与文案存在差异或对应关系不确定，请复听确认；不自动删除或强行替换。`};
    if((close||shortSubstitution)&&heard.length&&reference.length)Object.assign(issue,{recognitionSubstitution:true,needsAudioReview:true,
      reason:'同一处口播与文案对应不确定，合并为一处待核对差异；不重复判为多读和漏读。'});
    for(const op of group)Object.assign(op,{issueId:issue.id,issueType:type,action:'review'});
    issues.push(issue);
  }
  return {language,alignmentProfile:'language-specific',expected,spoken,operations,issues,duration:Math.max(0,Number(duration)||0)};
}

// Keep uncertain audio and its original words. Do not run English semantic,
// contraction or surplus-take corrections over this language-specific result.
export function languageCaptionPlan(aligned) {
  const issues=(aligned.issues||[]).map(issue=>({...issue,pendingCaption:false,alreadyDisplayed:issue.type!=='missing',action:'review',words:aligned.operations.filter(op=>op.issueId===issue.id&&op.spoken).map(op=>({...op.spoken}))}));
  // Spoken citation connectors are represented by the manuscript colon;
  // retain their recognition/timing evidence, not a duplicate "vèsè :" token.
  const words=aligned.operations.filter(op=>op.spoken&&op.type!=='format').map(op=>{
    const matched=op.type==='match'||op.type==='format';
    return {...op.spoken,display:matched?(op.expected?.display||op.spoken.display):op.spoken.display,
      originalDisplay:op.spoken.display,recognizedDisplay:op.spoken.display,
      expectedDisplay:op.expected?.display||'',referenceExpected:op.expected?.display||'',
      autoCorrected:matched&&!!op.expected&&op.spoken.display!==op.expected.display,ccReferenceReview:matched,
      matchType:matched?'match':op.type,formattingEquivalent:!!op.formattingEquivalent,issueId:op.issueId||'',issueType:op.issueType||'',action:op.issueId?'review':'',
      keepWithPrevious:!!op.spoken.keepWithPrevious||!!op.expected?.keepWithPrevious};
  });
  return {words,issues,pending:[],formattingResolutions:aligned.operations.filter(op=>op.type==='format').map(op=>({
    spokenText:op.spoken.display,start:op.spoken.start,end:op.spoken.end,rule:'citation-connector'}))};
}

export const haitianRelation = (a,b) => languageWordRelation(a,b,'ht');
