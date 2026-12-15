import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch
RUNTIME = Path(__file__).resolve().parents[1] / 'core/downloader_runtime'
sys.path.insert(0, str(RUNTIME))
import native_input as ni
import app

class Variable:
    def __init__(self, value=''): self.value=value
    def get(self): return self.value
    def set(self, value): self.value=value
class Status:
    def config(self, **kwargs): self.text=kwargs.get('text')

class NativeInputTests(unittest.TestCase):
    def make_app(self):
        obj=object.__new__(app.App);obj.active=False;obj.rows=[tuple(Variable() for _ in range(3)) for _ in range(3)]
        obj.phone_vars=[Variable() for _ in range(3)];obj.script_vars=[Variable() for _ in range(3)];obj.status=Status()
        obj.format_phone_cell=lambda *_: None
        return obj
    def test_unicode_manuscripts_are_lossless_across_languages(self):
        text='If You’ve sinned—God’s Word.\nFrançais : Écrivez-nous.\nBondye renmen w. Ou mèt repanti.'
        self.assertEqual(ni.unicode_text(text.replace('\n','\r\n')),text)
        self.assertEqual(ni.unicode_text('e\u0301'), 'é')
        with self.assertRaises(ValueError): ni.unicode_text('You\ufffdve')
        with self.assertRaises(UnicodeError): ni.decode_unicode(b'\xffbroken')
    def test_native_folder_and_browser_rules(self):
        self.assertEqual(ni.validate_folder_name('CON?','darwin'),'CON?')
        with self.assertRaises(ValueError):ni.validate_folder_name('CON','win32')
        for name in ['../other','a/b','a\x00b']:
            with self.assertRaises(ValueError):ni.validate_folder_name(name,'darwin')
        self.assertEqual(ni.browser_open_command('https://example.com','darwin'),['/usr/bin/open','https://example.com'])
        self.assertEqual(ni.command_label('darwin'),'⌘')
    def test_private_sheet_preserves_rows_blank_cells_and_multiple_links(self):
        payload={'rows':[{'cells':[{'text':'Alice'},{'text':'视频','hyperlink':'https://example.com/a'}]},
                         {'cells':[{'text':''},{'text':'两个视频','links':[{'url':'https://example.com/b'},{'url':'https://example.com/c'}]}]}]}
        fragment=app._sheets_clipboard_json_fragment(json.dumps(payload).encode())
        matrix=app.clipboard_matrix('',fragment)
        self.assertEqual(len(matrix),2);self.assertEqual(matrix[1][0]['text'],'')
        self.assertEqual(matrix[1][1]['links'],['https://example.com/b','https://example.com/c'])
    def test_explicit_single_cell_preserves_both_links_without_guessing_rows(self):
        payload={'cell':{'text':'video.mov','links':[{'uri':'https://example.com/a'},{'uri':'https://example.com/b'}]}}
        fragment=app._sheets_clipboard_json_fragment(json.dumps(payload).encode())
        matrix=app.clipboard_matrix('',fragment)
        self.assertEqual(len(matrix),1)
        self.assertEqual(matrix[0][0]['links'],['https://example.com/a','https://example.com/b'])
        self.assertEqual(ni.sheet_json_matrix({'first':payload,'second':payload}),None)
    def test_unknown_private_format_cannot_mix_multiple_rows(self):
        raw=json.dumps({'unknown':['https://example.com/a','https://example.com/b']}).encode()
        self.assertEqual(app._sheets_clipboard_json_fragment(raw,'first\nsecond'),'')
    def test_multiline_quoted_tsv_and_rich_text_blocks(self):
        matrix=app.clipboard_matrix('正确文案\t视频链接\n"If You’ve\nFrançais"\thttps://example.com/a','')
        self.assertEqual(app.clipboard_field_rows(matrix)[0]['script'],'If You’ve\nFrançais')
        matrix=app.clipboard_matrix('', '<table><tr><td><p>Première</p><p>Deuxième</p></td></tr></table>')
        self.assertEqual(matrix[0][0]['text'],'Première\nDeuxième')
    def test_recognized_redirect_wrappers_only(self):
        from urllib.parse import quote
        target='https://drive.google.com/file/d/ABC/view'
        self.assertEqual(app.unwrap('https://www.google.com/url?q='+quote(target)),target)
        self.assertEqual(app.unwrap('https://nam01.safelinks.protection.outlook.com/?url='+quote(target)),target)
        with self.assertRaises(ValueError): app.unwrap('https://www.google.com/url?q=file:///etc/passwd')
        self.assertEqual(app.unwrap('https://example.com/?url='+quote(target)),'https://example.com/?url='+quote(target))
    def test_invalid_text_leaves_all_rows_untouched(self):
        obj=self.make_app()
        self.assertFalse(obj.apply_clipboard_rows(0,[{'name':'Alice'},{'script':'bad\ufffd'}]))
        self.assertEqual(obj.rows[0][0].get(),'')
    def test_bulk_paste_fills_rows_without_opening_a_preview(self):
        obj=self.make_app()
        with patch.object(app.tk,'Toplevel',side_effect=AssertionError('paste must not open a preview')):
            self.assertTrue(obj.apply_clipboard_rows(0,[{'link':'https://drive.google.com/file/d/ABC/view'}, {'link':'https://drive.google.com/file/d/DEF/view'}]))
        self.assertEqual(obj.rows[0][2].get(),'https://drive.google.com/file/d/ABC/view')
        self.assertEqual(obj.rows[1][2].get(),'https://drive.google.com/file/d/DEF/view')
    def test_batch_commit_keeps_fields_aligned_and_checks_capacity(self):
        obj=self.make_app();assignments=[{'name':'Alice','script':'You’ve\nÉcrivez','link':'https://example.com/a'}, {'name':'Bob','phone':'+509 1234 5678'}]
        self.assertTrue(obj.apply_clipboard_rows(1,assignments))
        self.assertEqual(obj.rows[1][0].get(),'Alice');self.assertEqual(obj.script_vars[1].get(),'You’ve\nÉcrivez');self.assertEqual(obj.phone_vars[2].get(),'+509 1234 5678')
        self.assertFalse(obj.apply_clipboard_rows(2,assignments))
    def test_active_download_blocks_direct_paste(self):
        obj=self.make_app();obj.active=True
        self.assertFalse(obj.apply_clipboard_rows(0,[{'name':'Alice'},{'name':'Bob'}]))
        self.assertEqual(obj.rows[0][0].get(),'')
    def test_invalid_clipboard_is_consumed_without_native_paste_fallback(self):
        obj=self.make_app()
        with patch.object(app,'read_clipboard_text',side_effect=ValueError('damaged')):
            self.assertEqual(obj.paste_column_values(SimpleNamespace(widget=object()),0,'name'),'break')
            self.assertEqual(obj.paste_rich_links(SimpleNamespace(widget=object())),'break')

if __name__=='__main__':unittest.main()

class BatchRollbackTests(unittest.TestCase):
    make_app = NativeInputTests.make_app
    def test_unexpected_formatting_error_rolls_back_prior_rows(self):
        obj=self.make_app()
        def fail(*_):raise RuntimeError('formatter unavailable')
        obj.format_phone_cell=fail
        self.assertFalse(obj.apply_clipboard_rows(0,[{'name':'Alice'},{'phone':'+509 1234 5678'}]))
        self.assertEqual(obj.rows[0][0].get(),'');self.assertEqual(obj.phone_vars[1].get(),'')

class ClipboardLanguageTests(unittest.TestCase):
    def test_french_and_haitian_headers_preserve_body_accents(self):
        for headers in [('Nom','Numéro de téléphone','Titre','Texte correct','Lien vidéo'),('Non','Nimewo telefòn','Tit','Tèks kòrèk','Lyen videyo')]:
            text='\t'.join(headers)+'\nMarie\t+509 1234 5678\tÉcoutez\tBondye renmen w. Jésus.\thttps://example.com/a'
            row=app.clipboard_field_rows(app.clipboard_matrix(text,''))[0]
            self.assertEqual(row['name'],'Marie');self.assertEqual(row['script'],'Bondye renmen w. Jésus.');self.assertEqual(row['title'],'Écoutez')
    def test_mac_utf16_string_type_never_falls_back_to_tk_conversion(self):
        from types import SimpleNamespace
        class Board:
            def stringForType_(self,kind):return 'Écrivez-nous. Bondye renmen w.' if kind=='public.utf16-plain-text' else None
        module=SimpleNamespace(NSPasteboard=SimpleNamespace(generalPasteboard=lambda:Board()))
        with patch.dict(sys.modules,{'AppKit':module}),patch.object(app.sys,'platform','darwin'):
            self.assertEqual(app.read_clipboard_text(SimpleNamespace()),'Écrivez-nous. Bondye renmen w.')

class FilenameTests(unittest.TestCase):
    def test_mac_keeps_legal_punctuation_and_long_names_do_not_collide(self):
        self.assertEqual(ni.download_filename('CON? Écoutez.mov','darwin'),'CON? Écoutez.mov')
        self.assertEqual(ni.download_filename('CON?.mov','win32'),'_CON.mov')
        a=ni.download_filename('é'*180+'A.mov','darwin');b=ni.download_filename('é'*180+'B.mov','darwin')
        self.assertNotEqual(a,b);self.assertTrue(a.endswith('.mov'));self.assertLessEqual(len(a.encode('utf-8')),220)
