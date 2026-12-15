# coding: utf-8
from pathlib import Path
import sys, unittest, queue, json
from types import SimpleNamespace
from unittest.mock import Mock, patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'core/downloader_runtime'))
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'core'))
import app, desktop_ui, embedded_editor_macos as host

class InteractionTests(unittest.TestCase):
    def test_title_outside_close_cancels_pending_reopen_even_with_old_focus(self):
        obj=object.__new__(app.App)
        obj.root=Mock();obj.title_preview_after='open';obj.title_preview_render_after='render'
        obj.title_preview_popup=Mock();popup=obj.title_preview_popup
        obj._title_preview_has_focus=lambda:True
        obj._end_title_font_interaction=Mock()
        obj.hide_title_preview()
        obj.root.after_cancel.assert_any_call('open');obj.root.after_cancel.assert_any_call('render')
        popup.destroy.assert_called_once();self.assertIsNone(obj.title_preview_popup)
    def test_title_edit_keeps_existing_color_ranges(self):
        self.assertEqual(app.App._remap_title_ranges("Bondye", "Bon Bondye", [(0,6,"#ffffff")]), [(4,10,"#ffffff")])
    def test_owned_color_dialog_does_not_close_title_editor(self):
        obj=object.__new__(app.App);popup=SimpleNamespace(master=None)
        obj.title_preview_popup=popup;obj.title_preview_index=0;obj.title_entries=[object()]
        obj.title_preview_font_pick=None;obj._dismiss_title_editor=Mock()
        obj._title_editor_outside_click(SimpleNamespace(widget=SimpleNamespace(master=SimpleNamespace(master=popup))))
        obj._dismiss_title_editor.assert_not_called()
        obj._title_editor_outside_click(SimpleNamespace(widget=SimpleNamespace(master=None)))
        obj._dismiss_title_editor.assert_called_once()
    def test_pointer_watch_closes_without_leave_events_but_preserves_crossing(self):
        owner=Mock();root=Mock();owner.winfo_toplevel.return_value=root
        menu=desktop_ui.DarkPopupMenu(owner,{})
        menu.popup=object();menu._contains_point=Mock(return_value=False);menu._close=Mock()
        menu._watch_pointer();menu._watch_pointer();menu._close.assert_not_called()
        menu._contains_point.return_value=True;menu._watch_pointer();self.assertEqual(menu._outside_samples,0)
        menu._contains_point.return_value=False
        for _ in range(3):menu._watch_pointer()
        menu._close.assert_called_once()
    def test_two_queued_projects_capture_separate_languages_and_cleanup(self):
        obj=object.__new__(app.App);obj.root=SimpleNamespace();obj.status=Mock();obj.events=queue.Queue()
        received=[]
        obj.project_callback=lambda rid,name,script,done:received.append((rid,obj.root._download_project_languages[rid],done))
        obj._begin_project_creation('fr','0','French','texte','fr')
        obj._begin_project_creation('ht','1','Haitian','tèks','ht')
        self.assertEqual([(r,l) for r,l,_ in received],[('fr','fr'),('ht','ht')])
        received[0][2](True,'','p1');self.assertEqual(obj.root._download_project_languages,{'ht':'ht'})
        received[1][2](False,'failed');self.assertEqual(obj.root._download_project_languages,{})
    def test_legacy_bridge_posts_request_language_in_rpc(self):
        obj=object.__new__(host.MacEmbeddedEditor);obj.root=SimpleNamespace(_download_project_languages={'r':'ht'},after=Mock())
        obj.is_ready=lambda:True;obj._download_project_pending=set();obj._url='http://localhost:123';obj._token='qa'
        response=Mock();response.__enter__=Mock(return_value=response);response.__exit__=Mock(return_value=False)
        response.read.return_value=b'{"ok":true,"value":{"id":"qa"}}'
        class Thread:
            def __init__(self,target,**kw):self.target=target
            def start(self):self.target()
        with patch.object(host.threading,'Thread',Thread),patch.object(host,'urlopen',return_value=response) as call:
            obj.create_download_project('r','Title','Script')
            self.assertEqual(json.loads(call.call_args.args[0].data)[0]['language'],'ht')
