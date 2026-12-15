from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'core/downloader_runtime'))
from title_text import clean_title_text

class TitleCleanupTests(unittest.TestCase):
    def test_reported_sheet_title_keeps_words_but_removes_transport_quotes(self):
        value='"""A Warning from God！\\\nThe Chosen Won\'t Skip This."""'
        self.assertEqual(clean_title_text(value),"A Warning from God!\nThe Chosen Won't Skip This.")
    def test_internal_quotes_and_apostrophes_are_preserved(self):
        self.assertEqual(clean_title_text('"Say “Lord, help me!” — Don’t give up."'),'Say “Lord, help me!” — Don’t give up.')
    def test_french_and_haitian_accents_survive_cleanup(self):
        for value in ['“Lè Jezi retounen！”','“Dieu connaît votre cœur！”']:
            self.assertEqual(clean_title_text(value),value[1:-2]+'!')
    def test_existing_markdown_and_hashtag_cleanup_stays_active(self):
        self.assertEqual(clean_title_text(' **A Warning！** #Bible #Study'),'A Warning!')
    def test_cleanup_is_idempotent(self):
        value='""A Warning from God！""'
        self.assertEqual(clean_title_text(clean_title_text(value)),clean_title_text(value))


class WrappedHashtagTests(unittest.TestCase):
    def test_quote_cleanup_happens_before_removing_trailing_hashtags(self):
        self.assertEqual(clean_title_text('"**A Warning！** #Bible"'),'A Warning!')

class LocalizedTitleRulesTests(unittest.TestCase):
    def test_english_uses_half_width_punctuation(self):
        self.assertEqual(clean_title_text('“Warning from God！ Won＇t you listen？”','en'),"Warning from God! Won't you listen?")
    def test_french_keeps_accents_decimal_comma_and_french_spacing(self):
        self.assertEqual(clean_title_text('“Dieu connaît votre cœur！ Il reste 3,5 minutes： venez？”','fr'),'Dieu connaît votre cœur\u00a0! Il reste 3,5 minutes\u00a0: venez\u00a0?')
    def test_haitian_keeps_words_and_apostrophes_without_french_spacing(self):
        self.assertEqual(clean_title_text('“Lè Jezi retounen！ M＇ap tann li。”','ht'),"Lè Jezi retounen! M'ap tann li.")
    def test_chinese_and_japanese_keep_their_native_punctuation(self):
        self.assertEqual(clean_title_text('“神爱世人！请相信他。”','zh-Hans'),'神爱世人！请相信他。')
        self.assertEqual(clean_title_text('“神を信じてください。”','ja'),'神を信じてください。')
    def test_arabic_uses_arabic_question_and_comma(self):
        self.assertEqual(clean_title_text('“مرحبا，كيف حالك？”','ar'),'مرحبا،كيف حالك؟')
    def test_links_and_scripture_are_not_reformatted_as_french_punctuation(self):
        result=clean_title_text('Jean 3:16 — https://example.com/a?x=1&y=2','fr')
        self.assertEqual(result,'Jean 3:16 — https://example.com/a?x=1&y=2')
    def test_all_locale_rules_are_idempotent(self):
        for language,title in [('fr','Il dit « bonjour »！'),('ht',"Lè Jezi retounen！"),('en','God！'),('ar','كيف حالك？'),('zh','你好！')]:
            with self.subTest(language=language):
                cleaned=clean_title_text(title,language);self.assertEqual(clean_title_text(cleaned,language),cleaned)

class TitleCleanupRegressionTests(unittest.TestCase):
    def test_full_width_and_padded_quotes_are_removed_in_one_pass(self):
        for value in ['＂Warning！＂', '  "Warning！"  ', '＂＂Warning！＂＂']:
            cleaned=clean_title_text(value,'en')
            self.assertEqual(cleaned,'Warning!')
            self.assertEqual(clean_title_text(cleaned,'en'),cleaned)
    def test_inline_hashes_numbers_and_url_fragments_survive(self):
        for value in ['Use #1 to begin!', 'Learn C# today!',
                      'Read https://example.com/page#section', 'Use #Bible in your message.']:
            self.assertEqual(clean_title_text(value,'en'),value)
    def test_only_trailing_word_hashtags_are_removed(self):
        self.assertEqual(clean_title_text('Use #1 to begin！ #Bible #Study','en'),'Use #1 to begin!')
        self.assertEqual(clean_title_text('Lè Jezi retounen！ #Lafwa','ht'),'Lè Jezi retounen!')
        self.assertEqual(clean_title_text('Dieu connaît votre cœur！ #Foi','fr'),'Dieu connaît votre cœur\u00a0!')

class TitleFieldTraceRegressionTests(unittest.TestCase):
    def test_cleanup_remaps_foreground_and_background_exactly_once(self):
        # Load the real field/trace methods without launching the GUI or its
        # network dependencies. The fake variable dispatches the same write trace.
        import ast, difflib, tkinter as tk
        from types import SimpleNamespace
        tree=ast.parse((Path(__file__).resolve().parents[1]/'core/downloader_runtime/app.py').read_text())
        names={'clean_title_field','refresh_title_preview','_remap_title_ranges','_merge_title_ranges'}
        methods=[]
        for node in ast.walk(tree):
            if isinstance(node,ast.FunctionDef) and node.name in names:
                node.decorator_list=[];methods.append(node)
        app_type=type('App',(),{})
        scope={'App':app_type,'difflib':difflib,'tk':tk,'clean_video_title':clean_title_text}
        exec(compile(ast.fix_missing_locations(ast.Module(body=methods,type_ignores=[])),'title-field-test','exec'),scope)
        for name in names:
            setattr(app_type,name,staticmethod(scope[name]) if name.startswith('_') else scope[name])
        app=app_type();raw='"A Warning from God！"';start=raw.index('God')
        class Variable:
            def get(self):return self.value
            def set(self,value):self.value=value;app.refresh_title_preview(0)
        variable=Variable();variable.value=raw
        app.rows=[(None,variable,None)];app.title_clean_after=[None]
        app.title_manual_lines=[None];app.title_last_values=[raw]
        app.title_color_ranges=[[(start,start+3,'#e15f35')]]
        app.title_background_ranges=[[(start,start+3,'#ffffff')]]
        app.title_entries=[SimpleNamespace(index=lambda _:len(raw),icursor=lambda _:None)]
        app.title_preview_index=None;app.history_paused=False
        app._title_language_for_row=lambda _:'en'
        snapshots=[];app.record_edit=lambda:snapshots.append(variable.get())
        app.status=SimpleNamespace(config=lambda **_:None)
        app.clean_title_field(0)
        self.assertEqual(variable.get(),'A Warning from God!')
        for ranges in [app.title_color_ranges,app.title_background_ranges]:
            left,right,_=ranges[0][0];self.assertEqual(variable.get()[left:right],'God')
        self.assertEqual(snapshots,[raw,variable.get()])
        before=list(app.title_color_ranges[0]);app.clean_title_field(0)
        self.assertEqual(app.title_color_ranges[0],before)

if __name__=='__main__':unittest.main()
