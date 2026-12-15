from pathlib import Path
import sys, unittest
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'core/downloader_runtime'))
import app
class Value:
    def __init__(self,value=''):self.value=value
    def get(self,*_):return self.value
    def set(self,value):self.value=value
    def delete(self,*_):self.value=''
    def insert(self,_,value):self.value=value
    def edit_modified(self,*_):pass
class TaskHistoryMetadataTests(unittest.TestCase):
    def instance(self):
        obj=object.__new__(app.App);obj.active=False;obj.history_paused=False
        obj.bulk_text=Value();obj.rows=[(Value('Guerlin'),Value('Lè Jezi retounen'),Value('https://example.com'))]
        for name in ['page_vars','language_vars','background_vars','phone_vars','title_layout_vars','denoise_vars','script_vars','create_project_vars']:
            setattr(obj,name,[Value('ht' if name=='language_vars' else '')])
        obj.phone_vars[0].set('+509 1234 5678');obj.page_vars[0].set('3')
        obj.title_font_paths=[''];obj.title_color_ranges=[[]];obj.title_manual_lines=[None]
        obj.title_background_ranges=[[(0,2,'#ffffff')]];obj.title_effects=['']
        obj.auto_page_values=['3'];obj.auto_page_people=['Guerlin'];obj.suggested_page_values=['3'];obj.page_match_issues=['']
        obj.phone_source_numbers=[7];obj.original_phone_values=['+509 1234 5678'];obj.auto_phone_values=['+509 1234 5678']
        obj.title_last_values=[obj.rows[0][1].get()];obj.row_statuses=['待下载'];obj.title_preview_index=None
        obj._set_row_progress=lambda i,v:obj.row_statuses.__setitem__(i,v)
        obj.refresh_title_preview=lambda _:None
        obj.undo_stack=[];obj.redo_stack=[];obj.last_snapshot=obj.snapshot()
        return obj
    def test_undo_redo_restore_language_number_and_automatic_matching_together(self):
        obj=self.instance();original=obj.snapshot()
        obj.phone_vars[0].set('+1 555 123 4567');obj.language_vars[0].set('en');obj.page_vars[0].set('1')
        obj.phone_source_numbers[0]=9;obj.auto_phone_values[0]='+1 555 123 4567';obj.auto_page_values[0]='1'
        changed=obj.snapshot();obj.record_edit();obj.restore_edit()
        self.assertEqual(obj.snapshot(),original)
        obj.restore_edit(True);self.assertEqual(obj.snapshot(),changed)
    def test_history_is_an_independent_copy_of_nested_formatting(self):
        obj=self.instance();saved=obj.snapshot();obj.title_background_ranges[0].append((3,4,'#000000'))
        metadata=dict(saved[1][0][14]);self.assertEqual(metadata['title_background_ranges'],[(0,2,'#ffffff')])
        self.assertNotEqual(obj.snapshot(),saved)
    def test_failed_paste_restores_page_matching_changed_by_name_trace(self):
        obj=self.instance();obj.status=SimpleNamespace(config=lambda **_:None)
        before=obj.snapshot();name=obj.rows[0][0];original_set=name.set
        def name_trace(value):
            original_set(value);obj.page_vars[0].set('9');obj.auto_page_values[0]='9';obj.auto_page_people[0]=value
        name.set=name_trace
        def fail_format(_):raise ValueError('simulated phone formatting failure')
        obj.format_phone_cell=fail_format
        self.assertFalse(obj.apply_clipboard_rows(0,[{'name':'Other','phone':'+1 555 123 4567'}]))
        self.assertEqual(obj.snapshot(),before)
        self.assertFalse(obj.history_paused)
    def test_clear_list_resets_hidden_task_state_and_undo_restores_it(self):
        obj=self.instance();obj.status=SimpleNamespace(config=lambda **_:None)
        before=obj.snapshot();obj.clear_list()
        self.assertEqual(obj.auto_phone_values,['']);self.assertEqual(obj.phone_source_numbers,[None])
        self.assertEqual(obj.auto_page_people,['']);self.assertEqual(obj.title_background_ranges,[[]])
        obj.restore_edit();self.assertEqual(obj.snapshot(),before)
