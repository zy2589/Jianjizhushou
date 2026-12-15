"""Title-field cleanup shared by clipboard input, preview and PNG export."""
import re
import unicodedata


def title_language(language, text=''):
    code=str(language or 'auto').lower().replace('_','-')
    if code=='auto':
        if re.search(r'[\u3040-\u30ff]',text):return 'ja'
        if re.search(r'[\u3400-\u9fff]',text):return 'zh'
        return 'en'
    return code.split('-',1)[0]


def localize_title_punctuation(text, language='auto'):
    language=title_language(language,text)
    if language in ('zh','yue','ja'):
        return text
    text=text.translate(str.maketrans({'！':'!','？':'?','，':',','。':'.',
        '：':':','；':';','（':'(','）':')','＂':'"','＇':"'",'　':' '}))
    # Protect literal addresses before changing punctuation spacing.
    protected=[]
    def protect(match):
        protected.append(match.group(0));return '\ue000'+str(len(protected)-1)+'\ue001'
    text=re.sub(r'https?://[^\s<>]+|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|\d+[.,:]\d+(?:[–—-]\d+)?',protect,text)
    text=re.sub(r'[ \t\u00a0\u202f]+([,.!?;:])',r'\1',text)
    if language=='fr':
        text=re.sub(r'(?<=\S)[ \t]*([:;!?])',lambda match:'\u00a0'+match[1],text)
        text=re.sub(r'«[ \t\u00a0\u202f]*','«\u00a0',text)
        text=re.sub(r'[ \t\u00a0\u202f]*»','\u00a0»',text)
    elif language in ('ar','fa','ur'):
        text=text.translate(str.maketrans({',':'،',';':'؛','?':'؟'}))
    for index,value in enumerate(protected):text=text.replace('\ue000'+str(index)+'\ue001',value)
    return text


def clean_title_text(value, language='auto'):
    text = unicodedata.normalize('NFC', str(value or '')).strip()
    text = text.translate(str.maketrans({
        '＃': '#', '＊': '*',
    }))
    text = re.sub(r'\\[ \t]*\r?\n', '\n', text)
    # Sheets/CSV exports can leave one or several enclosing quote pairs.
    # Preserve quotation marks inside the title and apostrophes in words.
    pairs = {'"': '"', '“': '”', '«': '»', '＂': '＂'}
    while len(text) >= 2 and pairs.get(text[0]) == text[-1]:
        text = text[1:-1].strip()
    # Only remove a trailing group of actual word hashtags. A number (#1),
    # a URL fragment, or an inline hash belongs to the title itself.
    text = re.sub(r'(?:\s+#[^\W\d_][\w-]*)+\s*$', '', text, flags=re.UNICODE)
    text = text.replace('*', '').strip()
    while len(text) >= 2 and pairs.get(text[0]) == text[-1]:
        text = text[1:-1].strip()
    return localize_title_punctuation(text,language)
