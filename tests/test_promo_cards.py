import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'core/downloader_runtime'))
import page_cache


class PromoCardTests(unittest.TestCase):
    def setUp(self):
        # Synthetic contacts/templates: clean CI must never depend on local Canva data.
        def page(number, language, text, local_style=None):
            return {'page_number':number,'template_language':language,
                    'text_elements':[{'type':'TEXT','role':'LOCAL_FOOTER','text':text}],
                    'local_style':local_style or {}}
        self.pages = {
            1:page(1,'en','Message us on Whats/App at\n+1(202)555-0100\nto join our FREE online Bible study.\nLINK IN MY BIO'),
            2:page(2,'fr','Écrivez-nous sur Whats/App au\n+33 6 39 98 00 00\nÉtude biblique en ligne GRATUITE\nLIEN DANS MA BIO',{'phone_size':91}),
        }
        self.style = json.loads((ROOT/'macos/defaults/global-template.json').read_text(encoding='utf8'))

    def card(self, language, phone):
        return page_cache.row_design(self.pages, 1, language, '白天', '自动', self.style, phone)

    def test_french_pairs_use_phone_size(self):
        card = self.card('fr', '+33 6 39 98 00 01')
        self.assertEqual(card['footer_roles'][1], 'phone')
        self.assertEqual(card['phone_size'], 91)
        self.assertEqual(card['footer'].splitlines(), [
            'Écrivez-nous sur Whats/App au', '+33 6 39 98 00 01',
            'Étude biblique en ligne GRATUITE', 'LIEN DANS MA BIO'])

    def test_mixed_rows_keep_own_contact(self):
        a = self.card('en', '+1 202 555 0101')
        b = self.card('fr', '+1 202 555 0102')
        self.assertEqual(a['footer'].splitlines()[1], '+1(202)555-0101')
        self.assertIn('FREE online Bible study', a['footer'])
        self.assertNotIn('0101', b['footer'])
        self.assertNotIn('{phone}', b['footer'])
        for language in ('en', 'fr'):
            self.assertFalse(self.card(language, '')['footer'])

    def test_ambiguous_and_partial_input(self):
        for value in ['+1 2025550102 / +1 2025550103', '123', '021 000 0000']:
            with self.assertRaises(ValueError):
                self.card('en', value)

    def test_international_prefix_and_label(self):
        fmt = page_cache.format_phone_like
        self.assertEqual(fmt('+1', '0064 21 000 0000'), fmt('+1', '+64 21 000 0000'))
        self.assertEqual(fmt('+64 21 000 0000', '1.25倍+ IG輪播圖合拍 電話： ＋64 27 000 0000'),
                         '+64 27 000 0000')
