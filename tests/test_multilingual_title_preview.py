from pathlib import Path
import sys
import unittest
from unittest.mock import patch, Mock
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'core/downloader_runtime'))
import app
class Value:
    def __init__(self,value):self.value=value
    def get(self):return self.value
class MultilingualTitlePreviewTests(unittest.TestCase):
    def instance(self,title,language):
        obj=object.__new__(app.App);obj.cache_path=Path('/qa/pages.json');obj.rows=[(Value(''),Value(title),Value(''))];obj.page_vars=[Value('1')];obj.theme=Value('白天');obj.layout=Value('自动');obj.title_layout_vars=[Value('全局')];obj.selected_template_language_code=lambda _:language;obj.supplied_phone=lambda _:'+509 1234 5678';return obj
    def test_missing_contact_template_still_renders_the_original_non_english_title(self):
        for language,title in [('ht','Lè Jezi retounen, gen 3 kategori moun.'),('fr','N’abandonnez pas — Dieu connaît votre cœur.'),('es','Jesús conoce tu corazón: no te rindas.')]:
            with self.subTest(language=language),patch.dict(sys.modules,{'page_cache':SimpleNamespace(read_style=lambda _: {},read_pages=lambda _: {1:{'template_language':'en'}},row_design=Mock(side_effect=ValueError('缺少对应语种引流模板')))}):
                obj=self.instance(title,language);design=obj.title_preview_design(0,allow_title_only=True);result=design
                self.assertEqual(obj.rows[0][1].get(),title)
                self.assertEqual(result['template_language'],language);self.assertEqual(result['footer'],'');self.assertTrue(result['_title_preview_warning'])
                with self.assertRaises(ValueError):obj.title_preview_design(0)
    def test_available_localized_template_keeps_contact_content(self):
        obj=self.instance('Bondye renmen w.','ht');expected={'footer':'Etid biblik gratis','phone':'+509 1234 5678'}
        with patch.dict(sys.modules,{'page_cache':SimpleNamespace(read_style=lambda _: {},read_pages=lambda _: {},row_design=Mock(return_value=expected.copy()))}):
            self.assertEqual(obj.title_preview_design(0,allow_title_only=True),expected)
