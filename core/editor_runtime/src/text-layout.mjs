export const CLIPASSIST_TEXT_LAYOUT_VERSION = 4;

// Preview CSS: words are joined with a space and each .word has margin-right: 0.24em.
export const CAPTION_WORD_SPACE_EM = 0.28;
export const CAPTION_WORD_MARGIN_EM = 0.24;

export function normalizedFontWeight(value) {
  const n = Math.max(100, Math.min(900, Number(value || 400)));
  if (n < 350) return 300;
  if (n < 550) return 400;
  if (n < 700) return 600;
  if (n < 850) return 700;
  return 900;
}

export function wordGap(style, fontSize) {
  const size = Math.max(10, Number(fontSize || 54));
  return Math.max(
    0,
    size * (CAPTION_WORD_SPACE_EM + CAPTION_WORD_MARGIN_EM) + Number(style?.wordSpacing || 0),
  );
}

export function estimatedWordWidth(word, style, fontSize, scale = 1) {
  const chars = Array.from(String(word || ""));
  const size = Math.max(10, Number(fontSize || 54));
  const letterSpacing = Number(style?.letterSpacing || 0) * Math.max(0.2, Number(scale || 1));
  const weight = Number(style?.fontWeight || 400);
  const weightScale = weight >= 800 ? 1.2 : weight >= 600 ? 1.1 : 1;
  const stroke = Math.max(0, Number(style?.stroke || 0)) * Math.max(0.2, Number(scale || 1));
  const glyphWidth = chars.reduce((sum, ch) => {
    if (/\s/.test(ch)) return sum;
    if (/[MW@#%&]/.test(ch)) return sum + size * 0.8;
    if (/[—–―]/.test(ch)) return sum + size * 0.72;
    if (/[ilI1'`.,:;!|]/.test(ch)) return sum + size * 0.36;
    if (/[A-Z0-9]/.test(ch)) return sum + size * 0.66;
    return sum + size * 0.62;
  }, 0);
  return Math.max(
    size * 0.15,
    glyphWidth * weightScale + Math.max(0, chars.length - 1) * letterSpacing + stroke * 2,
  );
}

export function paintedWordWidth(word, style, fontSize, scale = 1) {
  const chars = Array.from(String(word || ""));
  const size = Math.max(10, Number(fontSize || 54));
  const letterSpacing = Number(style?.letterSpacing || 0) * Math.max(0.2, Number(scale || 1));
  const weight = Number(style?.fontWeight || 400);
  const weightScale = weight >= 800 ? 1.07 : weight >= 600 ? 1.03 : 1;
  const glyphWidth = chars.reduce((sum, ch) => {
    if (/\s/.test(ch)) return sum;
    if (/[MW@#%&]/.test(ch)) return sum + size * 0.72;
    if (/[—–―]/.test(ch)) return sum + size * 0.62;
    if (/[ilI1'`.,:;!|]/.test(ch)) return sum + size * 0.3;
    if (/[A-Z0-9]/.test(ch)) return sum + size * 0.56;
    return sum + size * 0.48;
  }, 0);
  return Math.max(size * 0.15, glyphWidth * weightScale + Math.max(0, chars.length - 1) * letterSpacing);
}

export function paintedLineWidth(displays = [], style = {}, fontSize, scale = 1) {
  const items = (displays || []).map((item) => String(item || "").trim()).filter(Boolean);
  if (!items.length) return 0;
  const size = Math.max(10, Number(fontSize || style.fontSize || 54));
  const gap = wordGap(style, size);
  const trailing = size * CAPTION_WORD_MARGIN_EM;
  let width = 0;
  items.forEach((word, index) => {
    const wordWidth = paintedWordWidth(word, style, size, scale);
    width = index ? width + gap + wordWidth : wordWidth;
  });
  return width + trailing;
}

export function estimatedLineWidth(displays = [], style = {}, fontSize, scale = 1) {
  const items = (displays || []).map((item) => String(item || "").trim()).filter(Boolean);
  if (!items.length) return 0;
  const size = Math.max(10, Number(fontSize || style.fontSize || 54));
  const gap = wordGap(style, size);
  const trailing = size * CAPTION_WORD_MARGIN_EM;
  let width = 0;
  items.forEach((word, index) => {
    const wordWidth = estimatedWordWidth(word, style, size, scale);
    width = index ? width + gap + wordWidth : wordWidth;
  });
  return width + trailing;
}

export function normalizeCaptionLines(value) {
  const raw = String(value ?? "2").trim().toLowerCase();
  if (raw === "1" || raw === "one" || raw === "single") return 1;
  if (raw === "3" || raw === "three") return 3;
  if (raw === "0" || raw === "multi" || raw === "many" || raw === "auto") return 0;
  const numeric = Number(raw);
  if (numeric === 1) return 1;
  if (numeric === 3) return 3;
  if (numeric === 0 || numeric >= 4) return 0;
  return 2;
}

export function captionWrapLineLimit(value) {
  const mode = normalizeCaptionLines(value);
  if (mode === 1) return 1;
  if (mode === 3) return 3;
  if (mode === 0) return 8;
  return 2;
}

export function captionMatchLineLimit(value) {
  return captionWrapLineLimit(value);
}

export function captionSafeBoxWidth(input = {}) {
  const canvas = Math.max(320, Number(input.canvasWidth || input.width || 1080));
  const style = input.style || {};
  const pad = style.backgroundEnabled
    ? Math.max(0, Number(style.backgroundWidth ?? style.padding ?? 0) * 2)
    : 0;
  const requested = Number(input.boxWidth || input.captionWidth);
  const usable = Number.isFinite(requested) && requested > 0 ? requested : canvas * 0.8;
  // Preserve the 2.1 safe width: the extra reserve prevents grouped captions
  // from reaching the frame edge after browser font rasterization.
  const boxed = Math.max(120, Math.min(canvas * 0.92, usable) - pad);
  return Math.max(80, boxed * 0.94);
}

export const KINSOKU_LINE_START_PROHIBITED = /^["”’」』》〉）】〕〗)\]}。，、；：！？…—～.,!?:;-]/u;
export const KINSOKU_LINE_END_PROHIBITED = /["“‘「『《〈（【〔〖(\[{]$/u;

const ENGLISH_CHINESE_SCRIPTURE_BOOK_PATTERN =
  /^(?:Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1\s*Samuel|2\s*Samuel|1\s*Kings|2\s*Kings|1\s*Chronicles|2\s*Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|Song\s*of\s*Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1\s*Corinthians|2\s*Corinthians|Galatians|Ephesians|Philippians|Colossians|1\s*Thessalonians|2\s*Thessalonians|1\s*Timothy|2\s*Timothy|Titus|Philemon|Hebrews|James|1\s*Peter|2\s*Peter|1\s*John|2\s*John|3\s*John|Jude|Revelation|创世记|出埃及记|利未记|民数记|申命记|约书亚记|士师记|路得记|撒母耳记上|撒母耳记下|列王纪上|列王纪下|历代志上|历代志下|以斯拉记|尼希米记|以斯帖记|约伯记|诗篇|箴言|传道书|雅歌|以赛亚书|耶利米书|耶利米哀歌|以西结书|但以理书|何西阿书|约珥书|阿摩司书|俄巴底亚书|约拿书|弥迦书|那鸿书|哈巴谷书|西番雅书|哈该书|撒迦利亚书|玛拉基书|马太福音|马可福音|路加福音|约翰福音|使徒行传|罗马书|哥林多前书|哥林多后书|加拉太书|以弗所书|腓立比书|歌罗西书|帖撒罗尼迦前书|帖撒罗尼迦后书|提摩太前书|提摩太后书|提多书|腓利门书|希伯来书|雅各书|彼得前书|彼得后书|约翰一书|约翰二书|约翰三书|犹大书|启示录)$/i;

// Explicit book names protect display boundaries without translating the text.
const FRENCH_SCRIPTURE_BOOKS = /^(?:(?:[123]\s*)?(?:Samuel|Rois|Chroniques|Corinthiens|Thessaloniciens|Timothée|Pierre|Jean)|Genèse|Exode|Lévitique|Nombres|Deutéronome|Josué|Juges|Ruth|Esdras|Néhémie|Esther|Job|Psaumes?|Proverbes|Ecclésiaste|Cantique(?:\s+des\s+Cantiques)?|Ésaïe|Jérémie|Lamentations|Ézéchiel|Daniel|Osée|Joël|Amos|Abdias|Jonas|Michée|Nahum|Habacuc|Sophonie|Aggée|Zacharie|Malachie|Matthieu|Marc|Luc|Actes|Romains|Galates|Éphésiens|Philippiens|Colossiens|Tite|Philémon|Hébreux|Jacques|Jude|Apocalypse)$/iu;
const HAITIAN_SCRIPTURE_BOOKS = /^(?:(?:[123]\s*)?(?:Jan|Korentyen|Pyè|Timote|Tesalonisyen)(?:\s+Yo)?|Sòm(?:\s+Yo)?|Matye|Mak|Lik|Travay|Women|Wòm|Galat|Efezyen|Filipyen|Filipyè|Kolosyen|Tit|Filemon|Ebre|Jak|Jid|Revelasyon|Jenèz|Egzòd|Levitik|Nonb|Detewonòm|Jozye|Jij|Rit|Jòb|Pwovèb|Eklezyas|Ezayi|Jeremi|Ezekyèl|Danyèl|Oze|Jowèl|Amòs|Jonas|Miche|Nahoum|Abakouk|Sofoni|Aje|Zakari|Malachi)$/iu;
export const SCRIPTURE_BOOK_PATTERN = new RegExp(`(?:${ENGLISH_CHINESE_SCRIPTURE_BOOK_PATTERN.source}|${FRENCH_SCRIPTURE_BOOKS.source}|${HAITIAN_SCRIPTURE_BOOKS.source})`, 'iu');

export const CHAPTER_VERSE_PATTERN = /^\d+:\d+(?:[–—-]\d+)?$/;

export function normalizeLanguagePunctuation(text) {
  let str = String(text || "");
  const protectedText = [];
  str = str.replace(/(?:https?:\/\/|www\.)[^\s<>"“”]+[^\s<>"“”.,!?;:)]|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|\b(?:[A-Za-z]\.){2,}|\b[\w-]+\.(?:com|org|net|edu|gov|io|co\.nz)\b(?:\/[^\s,]*)?|\b\d+(?:,\d{3})+(?:\.\d+)?\b|\b\d+[.,]\d+\b/gi, value => {
    const key = `\uE000${protectedText.length}\uE001`;
    protectedText.push(value);
    return key;
  });
  // Keep digit:digit (scripture e.g. 24:36, clock time e.g. 10:30) compact
  str = str.replace(/(\d)\s*:\s*(\d)/g, "$1:$2");

  // 1. English context: convert full-width Chinese punctuation adjacent to Latin letters/numbers to half-width
  str = str.replace(/([a-zA-Z0-9])([，,])(?:\s*)([a-zA-Z0-9])/gu, (match, before, comma, after, offset, source) => {
    // Keep contiguous thousands groups, but preserve spaced numeric lists.
    if (comma === ',' && /^\d,\d$/.test(match)
      && /^\d{3}(?=,\d{3}|\.|\b)/.test(source.slice(offset + 2))) return match;
    return `${before}, ${after}`;
  });
  str = str.replace(/([a-zA-Z])([：:])(?:\s*)([a-zA-Z0-9])/gu, "$1: $3");
  str = str.replace(/(\d)([：:])(?:\s*)([a-zA-Z])/gu, "$1: $3");
  str = str.replace(/([a-zA-Z0-9])([；;])(?:\s*)([a-zA-Z0-9])/gu, "$1; $3");
  str = str.replace(/([a-zA-Z0-9])，/gu, "$1, ");
  str = str.replace(/([a-zA-Z0-9])。/gu, "$1. ");
  str = str.replace(/([a-zA-Z0-9])！/gu, "$1! ");
  str = str.replace(/([a-zA-Z0-9])？/gu, "$1? ");
  str = str.replace(/([a-zA-Z])：/gu, "$1: ");
  str = str.replace(/([a-zA-Z0-9])；/gu, "$1; ");

  // 2. Chinese context: convert half-width punctuation between/after CJK characters to full-width Chinese punctuation
  str = str.replace(/([\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]),([\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF])/gu, "$1，$2");
  str = str.replace(/([\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]):([\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF])/gu, "$1：$2");
  str = str.replace(/([\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]);([\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF])/gu, "$1；$2");
  str = str.replace(/([\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]),(?!\s*[a-zA-Z0-9])/gu, "$1，");
  str = str.replace(/([\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF])!(?!\s*[a-zA-Z0-9])/gu, "$1！");
  str = str.replace(/([\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF])\?(?!\s*[a-zA-Z0-9])/gu, "$1？");
  str = str.replace(/([\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]);(?!\s*[a-zA-Z0-9])/gu, "$1；");

  // Clean redundant spaces before English punctuation
  str = str.replace(/\s+([.,!?;:])/g, "$1");
  // Clean redundant spaces around Chinese punctuation
  str = str.replace(/\s*([，。、！？；：])\s*/gu, "$1");
  str = str.replace(/\s+([”’」』》〉）】〕〗])/gu, "$1");
  str = str.replace(/([“‘「『《〈（【〔〖])\s+/gu, "$1");
  str = str.replace(/([\u3400-\u9FFF])\s+([“‘「『《〈（【〔〖])/gu, "$1$2");
  str = str.replace(/([”’」』》〉）】〕〗])\s+([\u3400-\u9FFF])/gu, "$1$2");

  // A manuscript newline after English punctuation is a word separator too.
  // Lookahead keeps consecutive short items (a,b,c) from skipping a comma.
  str = str.replace(/([A-Za-z0-9\uE001][,.]["'”’)]*)\s*(?=[A-Za-z0-9“‘(\uE000])/g,
    (match, before) => (match.match(/\n/g) || []).length > 1 ? match : `${before} `);
  return str.replace(/\uE000(\d+)\uE001/g, (_, index) => protectedText[Number(index)]);
}

export function formatPanguSpacing(text) {
  let str = String(text || "");
  str = str.replace(/([\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF])([a-zA-Z0-9])/gu, "$1 $2");
  str = str.replace(/([a-zA-Z0-9])([\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF])/gu, "$1 $2");
  str = str.replace(/ {2,}/g, " ");
  return str;
}

export function stripTrailingCaptionPunctuation(text) {
  return String(text || "")
    .replace(/[，,。.]$/u, "")
    .trim();
}

// Find explicit citation spans before wrapping. A citation remains one unit even
// when its book name arrived as several timed recognition tokens.
export function scriptureBoundary(items, boundary) {
  const left=items[boundary-1]?.word||items[boundary-1],right=items[boundary]?.word||items[boundary];
  if(left?.captionUnitKind==='scripture'&&left.captionUnitId&&left.captionUnitId===right?.captionUnitId)return true;
  const display = item => String(typeof item === 'string' ? item : item?.display || '').trim();
  for (let from=Math.max(0,boundary-12);from<boundary;from++) {
    for (let to=boundary;to<Math.min(items.length,from+16);to++) {
      const text=items.slice(from,to+1).map(display).join(' ').normalize('NFC')
        .replace(/(\d)\s*:\s*(\d)/g,'$1:$2').replace(/\s*([–—-])\s*(?=\d)/g,'$1')
        .replace(/^[“"'(]+|[”"'),.;!?:]+$/gu,'');
      const match=text.match(/^(.+?)\s+(\d+(?::\d+(?:[–—-]\d+)?)?)$/u);
      if(match && SCRIPTURE_BOOK_PATTERN.test(match[1].replace(/^First\s+/i,"1 ").replace(/^Second\s+/i,"2 ").replace(/^Third\s+/i,"3 ")))return true;
    }
  }
  return false;
}

export function markCaptionUnits(words=[],language='en') {
  const output=words.map(word=>({...word}));
  const boundaries=output.map((_,index)=>index>0&&scriptureBoundary(output,index));
  for(let start=0;start<output.length;) {
    if(!boundaries[start+1]&&!output[start].scriptureReference&&!output[start].scriptureCitation){start++;continue;}
    let end=start+1;
    while(end<output.length&&boundaries[end])end++;
    const id=output[start].captionUnitId||`scripture:${output[start].scriptIndex??start}:${output[end-1].scriptIndex??end-1}`;
    for(let i=start;i<end;i++)Object.assign(output[i],{captionUnitId:id,captionUnitKind:'scripture',
      isolateCaptionUnit:true,scriptureUnit:true,scriptureReference:true,keepWithPrevious:i>start});
    start=end;
  }
  const phrases=language==='fr'?['saint esprit','esprit saint','jésus christ','parole de dieu','étude biblique','livre de vie']:
    language==='ht'?['jezi kris','pawòl bondye','etid biblik','liv lavi']:
    language==='en'?['holy spirit','jesus christ','word of god','bible study','book of life']:[];
  const key=value=>String(value||'').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu,'');
  for(let start=0;start<output.length;start++)for(const phrase of phrases) {
    const terms=phrase.split(' '),span=output.slice(start,start+terms.length);
    if(span.length!==terms.length||span.some((word,i)=>word.captionUnitId||key(word.referenceExpected||word.expectedDisplay||word.display)!==terms[i]))continue;
    const id=`phrase:${output[start].scriptIndex??start}:${output[start+terms.length-1].scriptIndex??start+terms.length-1}`;
    span.forEach((word,i)=>Object.assign(word,{captionUnitId:id,captionUnitKind:'phrase',keepWithPrevious:i>0}));
  }
  return output;
}

export function attachReferenceCaptionUnits(operations=[]) {
  let previousSpokenUnit='';
  for(let index=0;index<operations.length;index++) {
    const op=operations[index];if(!op.spoken)continue;
    let reference=op.expected;
    if(!reference?.captionUnitId) {
      const before=operations.slice(0,index).reverse().find(item=>item.expected)?.expected;
      const after=operations.slice(index+1).find(item=>item.expected)?.expected;
      if(before?.captionUnitId&&before.captionUnitId===after?.captionUnitId)reference=before;
    }
    if(reference?.captionUnitId) {
      const id=reference.captionUnitId;
      Object.assign(op.spoken,{captionUnitId:id,captionUnitKind:reference.captionUnitKind,
        isolateCaptionUnit:!!reference.isolateCaptionUnit,scriptureUnit:reference.captionUnitKind==='scripture',
        scriptureReference:reference.captionUnitKind==='scripture',keepWithPrevious:previousSpokenUnit===id,
        referenceScriptIndex:op.expected?.scriptIndex});
      previousSpokenUnit=id;
    } else previousSpokenUnit='';
  }
  return operations;
}

export function captionUnitBoundary(previous,current) {
  return !!previous&&!!current&&!!(previous.isolateCaptionUnit||current.isolateCaptionUnit)&&
    previous.captionUnitId!==current.captionUnitId;
}

export function cohesiveBreak(items, boundary, start) {
  let point=boundary;
  while(point>start && shouldCohesionStepBack(items,point,start))point--;
  // When the protected unit begins this line, let the complete unit fit as a
  // whole. Never emit an empty line or fall back to splitting its first word.
  return point===start ? null : point;
}

export function shouldCohesionStepBack(items, breakPoint, start) {
  if (breakPoint <= start) return false;
  if (scriptureBoundary(items,breakPoint)) return true;
  const curr = items[breakPoint];
  const prev = items[breakPoint - 1];
  const a=prev?.word||prev,b=curr?.word||curr;
  if(a?.captionUnitId&&a.captionUnitId===b?.captionUnitId)return true;
  const currDisp = typeof curr === "string" ? curr : (curr?.display || "");
  const prevDisp = typeof prev === "string" ? prev : (prev?.display || "");

  if (KINSOKU_LINE_END_PROHIBITED.test(prevDisp)) return true;
  if (curr?.word?.keepWithPrevious || curr?.keepWithPrevious) return true;
  if (/^\d+:$/.test(prevDisp) && /^\d+$/.test(currDisp)) return true;
  if (/^\d+$/.test(prevDisp) && /^:\d+/.test(currDisp)) return true;
  if (
    (/^\d+:/.test(currDisp) || /^:\d+/.test(currDisp) || /^\d+$/.test(currDisp) || CHAPTER_VERSE_PATTERN.test(currDisp.replace(/^[^\d]+|[^\d]+$/g, ""))) &&
    SCRIPTURE_BOOK_PATTERN.test(prevDisp.replace(/[^\p{L}\p{N}]/gu, ""))
  ) {
    return true;
  }
  if (KINSOKU_LINE_START_PROHIBITED.test(currDisp)) return true;

  return false;
}

export function packWordsIntoLines(words = [], style = {}, maxWidth = 860, scale = 1) {
  const items = (words || [])
    .map((word, index) => ({
      index,
      display: typeof word === "string" ? word : String(word?.display || "").trim(),
      word: typeof word === "string" ? { display: word } : word,
    }))
    .filter((item) => item.display);
  if (!items.length) return [];
  const fontSize = Math.max(10, Number(style.fontSize || 54) * Math.max(0.2, Number(scale || 1)));
  const lines = [];
  let start = 0;
  items.forEach((item, offset) => {
    const candidate = estimatedLineWidth(
      items.slice(start, offset + 1).map((entry) => entry.display),
      style,
      fontSize,
      scale,
    );
    if (offset > start && candidate > maxWidth) {
      const breakPoint = cohesiveBreak(items, offset, start);
      if (breakPoint === null) return;
      lines.push({
        startIndex: start,
        endIndex: breakPoint,
        words: items.slice(start, breakPoint).map((entry) => entry.word),
      });
      start = breakPoint;
    }
  });
  lines.push({
    startIndex: start,
    endIndex: items.length,
    words: items.slice(start).map((entry) => entry.word),
  });
  return lines;
}

export function wrapCaptionWordList(words = [], style = {}, boxWidth = 860, lineMode = 2, scale = 1) {
  if(normalizeCaptionLines(lineMode)===1)return [words.map(word=>typeof word==='string'?word:String(word.display||word.text||''))];
  return packWordsIntoLines(words,style,Math.max(80,Number(boxWidth||860)),scale)
    .map(line=>line.words.map(word=>typeof word==='string'?word:String(word.display||'')));
}

export function wrapWords(text, style, maxWidth, maxLines = 2, scale = 1) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  return wrapCaptionWordList(words, style, maxWidth, maxLines, scale).map((line) => line.join(" "));
}

export function captionLayoutMetrics(caption, style, canvasWidth, layout = {}) {
  const scale = Math.max(0.2, Number(caption?.scale || 1));
  const widthScale = Math.max(0.5, Math.min(2.5, Number(style?.captionWidthScale || 1)));
  const maxWidth = Math.max(160, Math.min(canvasWidth, Number(caption?.width || canvasWidth * 0.90 * widthScale)));
  const maxLines = captionWrapLineLimit(layout?.maxLines ?? style?.captionLines ?? 2);
  const lines = wrapWords(caption?.text || "", style, maxWidth, maxLines, scale);
  return { scale, widthScale, maxWidth, maxLines, lines };
}

export function applyCaptionTextCase(text, textCase) {
  const value = String(text || "");
  if (textCase === "upper") return value.toUpperCase();
  if (textCase === "lower") return value.toLowerCase();
  if (textCase === "title") {
    return value.replace(/\S+/g, (word) => {
      const [first, ...rest] = Array.from(word);
      return `${String(first || "").toUpperCase()}${rest.join("").toLowerCase()}`;
    });
  }
  return value;
}

export function captionPaintOverflow(style = {}, scale = 1) {
  const sized = Math.max(0.2, Number(scale || 1));
  const stroke = Math.max(0, Number(style.stroke || 0)) * sized;
  const shadowDistance = Math.max(0, Number(style.shadowDistance ?? 0)) * sized;
  const shadowBlur = Math.max(0, Number(style.shadowBlur || 0)) * sized;
  const glow = Math.max(0, Number(style.glow || 0)) * sized;
  const shadow = Math.max(0, Number(style.shadow || 0));
  return Math.ceil(stroke + shadowDistance + shadowBlur * 0.75 + glow * 1.6 + (shadow > 0.01 ? 6 : 4));
}

export function captionHighlightSegments(caption = {}, highlightEnabled = true) {
  const start = Number(caption.start || 0);
  const end = Math.max(start + 0.04, Number(caption.end || start));
  if (highlightEnabled === false) return [{ start, end }];
  const times = [start, end];
  for (const word of Array.isArray(caption.words) ? caption.words : []) {
    const at = Number(word?.start);
    if (Number.isFinite(at) && at >= start && at < end) times.push(at);
  }
  const unique = [...new Set(times.map((value) => Math.round(Number(value) * 1000) / 1000))].sort(
    (left, right) => left - right,
  );
  const segments = [];
  for (let index = 0; index < unique.length - 1; index += 1) {
    if (unique[index + 1] - unique[index] > 0.01) {
      segments.push({ start: unique[index], end: unique[index + 1] });
    }
  }
  return segments.length ? segments : [{ start, end }];
}

export function layoutCaptionPaint(input = {}) {
  const style = input.style || {};
  const scale = Math.max(0.2, Number(input.scale || 1));
  let fontSize = Math.max(8, Number(style.fontSize || 54) * scale);
  const items = (Array.isArray(input.words) ? input.words : [])
    .map((word, index) => {
      const source = typeof word === "string" ? { display: word } : word || {};
      const display = applyCaptionTextCase(
        String(source.display || source.text || source.word || "").trim(),
        style.textCase,
      );
      return display
        ? {
            ...source,
            index,
            display,
            start: Number(source.start || 0),
            end: Number(source.end || 0),
            emphasis: source.emphasis === true,
          }
        : null;
    })
    .filter(Boolean);
  if (!items.length) {
    return {
      lines: [],
      fontSize,
      lineHeight: fontSize,
      gap: 0,
      padX: 0,
      padY: 0,
      radius: 0,
      contentWidth: 0,
      contentHeight: 0,
      boxWidth: 0,
      boxHeight: 0,
      backgroundMode: String(style.backgroundMode || "block"),
      fitText: style.backgroundFitText !== false,
      backgroundEnabled: !!style.backgroundEnabled,
    };
  }
  const measure =
    typeof input.measure === "function"
      ? (text, word) => Math.max(1, Number(input.measure(text, style, fontSize, scale, word)) || 1)
      : (text) => paintedWordWidth(text, style, fontSize, scale);
  let gap = Number.isFinite(Number(input.gap))
    ? Math.max(0, Number(input.gap))
    : wordGap(style, fontSize);
  // Single-line mode is a hard display constraint. Cue regrouping handles
  // width by creating successive captions instead of extra simultaneous rows.
  const backgroundEnabled = !!style.backgroundEnabled;
  const configuredPadding = backgroundEnabled
    ? Math.max(0, Number(style.backgroundWidth ?? style.padding ?? 14) * scale)
    : 0;
  const maxWidth = Math.max(80, Number(input.boxWidth || 860) - configuredPadding * 2);
  let widths = items.map((item) => measure(item.display, item));
  const isZeroGapWord = (item) => /^[:;,.)!?]/.test(typeof item === "string" ? item : item?.display || "");
  const gapBefore = (index) => index > 0 && !isZeroGapWord(items[index]) ? gap : 0;
  const lineWidthOf = (from, to) => {
    let width = 0;
    for (let index = from; index < to; index += 1) {
      width += widths[index] + (index > from ? gapBefore(index) : 0);
    }
    return width;
  };
  const ranges = [];
  let start = 0;
  for (let index = 0; index < items.length; index += 1) {
    if (normalizeCaptionLines(input.lineMode ?? style.captionLines ?? 2)!==1 && index > start && lineWidthOf(start, index + 1) > maxWidth) {
      const breakPoint = cohesiveBreak(items, index, start);
      if (breakPoint === null) continue;
      ranges.push([start, breakPoint]);
      start = breakPoint;
    }
  }
  ranges.push([start, items.length]);
  const lineHeight = fontSize * Math.max(0.8, Number(style.lineHeight || 1.15));
  const padX = backgroundEnabled
    ? Math.max(0, Number(style.backgroundWidth ?? style.padding ?? 14) * scale)
    : 0;
  const padY = backgroundEnabled
    ? Math.max(0, Number(style.backgroundHeight ?? style.padding ?? 14) * scale)
    : 0;
  const radius = backgroundEnabled ? Math.max(0, Number(style.radius || 0) * scale) : 0;
  const align = String(style.textAlign || "center");
  const lines = ranges.map(([from, to], lineIndex) => ({
    index: lineIndex,
    width: lineWidthOf(from, to),
    y: padY + lineIndex * lineHeight,
    words: items.slice(from, to).map((item, offset) => ({
      ...item,
      width: widths[from + offset],
    })),
  }));
  const contentWidth = Math.max(0, ...lines.map((line) => line.width));
  const contentHeight = Math.max(lineHeight, lines.length * lineHeight);
  for (const line of lines) {
    let x = padX;
    if (align === "center") x = padX + (contentWidth - line.width) / 2;
    else if (align === "right") x = padX + (contentWidth - line.width);
    for (let i = 0; i < line.words.length; i += 1) {
      const word = line.words[i];
      if (i > 0) x += gapBefore(start + i);
      word.x = x;
      word.y = line.y;
      word.height = fontSize;
      x += word.width;
    }
    line.x = line.words[0]?.x ?? padX;
    line.height = lineHeight;
  }
  return {
    lines,
    fontSize,
    lineHeight,
    gap,
    padX,
    padY,
    radius,
    contentWidth,
    contentHeight,
    boxWidth: contentWidth + padX * 2,
    boxHeight: contentHeight + padY * 2,
    backgroundMode: String(style.backgroundMode || "block"),
    fitText: style.backgroundFitText !== false,
    backgroundEnabled,
  };
}


// Use the edited wording for display and keep the recognition timings when its
// tokens cover that wording. A recognition token boundary is not a line break.
export function captionDisplaySegment(caption, timedWords, time, manuscript = "") {
  const segments = captionDisplaySegments(caption, timedWords, manuscript);
  return segments.findLast(segment => segment.start <= time + 0.00051) ?? segments[0];
}

export function captionDisplaySegments(caption, timedWords, manuscript = "") {
  let text = String(caption.text || "").replace(/(\d)[ \t]*:[ \t]*(?=\d)/gu, "$1:");
  // Restore an omitted number only when the manuscript contains one unique
  // explicit citation matching the whole cue, including its lead-in.
  const leadIn = text.match(/^\s*(?:but\s+)?(?:in|from)\s+(.+?)\s*$/iu);
  if (manuscript && leadIn && SCRIPTURE_BOOK_PATTERN.test(leadIn[1])) {
    const literal = text.trim().split(/\s+/u).map(word => word.replace(/[.*+?^$${}()|[\]\\]/g, "\\$&")).join("[ \t]+");
    const citations = [...String(manuscript).matchAll(new RegExp(`\\b${literal}[ \\t]+(\\d+[ \\t]*:[ \\t]*\\d+(?:[–—-]\\d+)?)([,.:;]?)`, "giu"))];
    if (citations.length === 1) {
      const number = citations[0][1].replace(/\s+/gu, "") + citations[0][2];
      const finalWord = timedWords.at(-1);
      timedWords = [...timedWords, { display: number, start: finalWord?.start ?? caption.start, end: finalWord?.end ?? caption.end }];
      text = `${text.trimEnd()} ${number}`;
    }
  }
  const tokens = Array.from(text.matchAll(/\S+/gu));
  const start = Number(caption.start || 0);
  const end = Number(caption.end ?? start);
  if (!tokens.length) return [{ text, edited_text: text, start, end, words: [] }];
  const key = value => String(value || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, "");
  const timingText = timedWords.map(word => key(word.display || word.text));
  const matchesTiming = timingText.join("") === tokens.map(token => key(token[0])).join("");
  let timingIndex = 0, timingOffset = 0, textOffset = 0;
  const words = tokens.map((token, index) => {
    const nextOffset = textOffset + key(token[0]).length;
    while (matchesTiming && timingIndex < timingText.length - 1 &&
      timingOffset + timingText[timingIndex].length <= textOffset) {
      timingOffset += timingText[timingIndex++].length;
    }
    const first = timingIndex;
    while (matchesTiming && timingIndex < timingText.length - 1 &&
      timingOffset + timingText[timingIndex].length < nextOffset) {
      timingOffset += timingText[timingIndex++].length;
    }
    textOffset = nextOffset;
    const firstWord = matchesTiming ? timedWords[first] : timedWords.length === tokens.length ? timedWords[index] : null;
    const lastWord = matchesTiming ? timedWords[timingIndex] : firstWord;
    return {
      word: token[0],
      captionUnitId: firstWord?.captionUnitId,
      captionUnitKind: firstWord?.captionUnitKind,
      start: Number(firstWord?.start ?? start + (end - start) * index / tokens.length),
      end: Number(lastWord?.end ?? start + (end - start) * (index + 1) / tokens.length),
    };
  });

  const boundaries = [{ index: 0, time: start }];
  let foundCitation = false;
  for (let index = 1; index < tokens.length; index++) {
    const verse = tokens[index][0].replace(/[”"'),.;:!?。]+$/gu, "");
    if (!CHAPTER_VERSE_PATTERN.test(verse)) continue;
    for (let from = Math.max(boundaries.at(-1).index, index - 5); from < index; from++) {
      const book = text.slice(tokens[from].index, tokens[index].index).trim()
        .replace(/^[“"'(]+/u, "").replace(/^First\s+/i, "1 ").replace(/^Second\s+/i, "2 ").replace(/^Third\s+/i, "3 ");
      if (!SCRIPTURE_BOOK_PATTERN.test(book)) continue;
      const leadInIndex = from > boundaries.at(-1).index && /^in$/iu.test(tokens[from - 1][0]) ? from - 1 : from;
      if (leadInIndex > boundaries.at(-1).index) boundaries.push({ index: leadInIndex, time: words[leadInIndex].start });
      boundaries.at(-1).isCitation = true;
      foundCitation = true;
      if (index + 1 < words.length) boundaries.push({ index: index + 1, time: words[index + 1].start });
      break;
    }
  }
  if (!foundCitation) return [{ text, edited_text: text, start, end, words }];
  return boundaries.map((current, index) => {
    const next = boundaries[index + 1];
    const display = text.slice(tokens[current.index].index, next ? tokens[next.index].index : undefined).trim();
    return {
      text: display, edited_text: display, start: current.time, end: next?.time ?? end,
      words: words.slice(current.index, next?.index), isCitation: current.isCitation === true,
    };
  });
}

export function captionManuscriptNames(manuscript) {
  const names = new Set();
  for (const match of String(manuscript || "").matchAll(/(?:\p{Lu}[\p{L}\p{M}’'-]*[ \t]+)+\p{Lu}[\p{L}\p{M}’'-]*/gu)) {
    names.add(match[0].replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").toLowerCase());
  }
  return names;
}

export function paginateCaptionDisplay(segment, { maxLines, maxWidth, measure, language, names = new Set() }) {
  const { words } = segment;
  if (!words.length) return [{ ...segment, lines: [], fit: 1 }];
  if (segment.isCitation) return [{ ...segment, lines: [segment.text], fit: Math.min(1, maxWidth / Math.max(1, measure(segment.text))) }];
  const marked = markCaptionUnits(words.map(word => ({ ...word, display: word.word })), language);
  const key = text => text.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().toLowerCase();
  const groups = [];
  for (let start = 0; start < words.length;) {
    let end = start + 1;
    while (marked[start].captionUnitId && marked[end]?.captionUnitId === marked[start].captionUnitId) end++;
    for (let candidate = Math.min(words.length, start + 8); candidate > end; candidate--) {
      if (names.has(key(words.slice(start, candidate).map(word => word.word).join(" ")))) {
        end = candidate;
        break;
      }
    }
    groups.push({ start, end, text: words.slice(start, end).map(word => word.word).join(" ") });
    start = end;
  }
  const pages = [];
  let pos = 0;
  while (pos < groups.length) {
    const first = pos;
    const lines = [];
    let fit = 1;
    while (lines.length < maxLines && pos < groups.length) {
      const from = pos++;
      let text = groups[from].text;
      if (measure(text) > maxWidth) {
        fit = Math.min(fit, maxWidth / measure(text));
      } else {
        let semanticBreak = -1;
        while (pos < groups.length) {
          if (/[,.!?;:，。！？；：][”"')]*$/u.test(text) || words[groups[pos].start].start - words[groups[pos - 1].end - 1].end > 0.16)
            semanticBreak = pos;
          const candidate = `${text} ${groups[pos].text}`;
          if (measure(candidate) > maxWidth) break;
          text = candidate;
          pos++;
        }
        if (pos < groups.length && lines.length + 1 === maxLines && semanticBreak > from) {
          const natural = groups.slice(from, semanticBreak).map(group => group.text).join(" ");
          if (measure(natural) >= maxWidth * 0.48) {
            text = natural;
            pos = semanticBreak;
          }
        }
      }
      lines.push(text);
    }
    const from = groups[first].start;
    const to = groups[pos - 1].end;
    const text = lines.join("\n");
    pages.push({
      ...segment, text, edited_text: text, lines, fit,
      words: words.slice(from, to),
      start: from === 0 ? segment.start : Math.max(segment.start, words[from].start),
      end: to === words.length ? segment.end : Math.min(segment.end, words[to].start),
    });
  }
  return pages;
}
