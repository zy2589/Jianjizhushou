# coding: utf-8
from pathlib import Path
from types import SimpleNamespace as S
from unittest.mock import Mock
import sys,unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'core'))
from embedded_editor_macos import MacEmbeddedEditor
class NativeResizeTests(unittest.TestCase):
 def test_native_view_is_repaired_even_when_cached_tk_rectangle_did_not_change(self):
  obj=object.__new__(MacEmbeddedEditor);page=Mock();page.master.winfo_children.return_value=[page]
  obj.frame=Mock(master=page);obj.frame.winfo_rootx.return_value=10;obj.frame.winfo_rooty.return_value=20;obj.frame.winfo_width.return_value=100;obj.frame.winfo_height.return_value=200
  obj.root=Mock();obj.root.state.return_value='normal';obj.root.winfo_rootx.return_value=0;obj.root.winfo_rooty.return_value=0
  view=Mock();view.isFlipped.return_value=True;obj._window=Mock();obj._window.contentView.return_value=view
  obj._webview=Mock();obj._webview.frame.return_value=S(origin=S(x=10,y=20),size=S(width=80,height=150));obj._webview.isHidden.return_value=False
  obj._ready=True;obj._surface_visible=True;obj._last_rect=(10,20,100,200)
  obj._sync_surface();obj._webview.setFrame_.assert_called_once_with(((10,20),(100,200)))
 def test_configure_coalesces_live_frames_and_refreshes_after_native_animation(self):
  obj=object.__new__(MacEmbeddedEditor);obj.root=Mock();jobs=[]
  obj.root.after.side_effect=lambda delay,callback:jobs.append((delay,callback)) or len(jobs)
  obj._surface_sync_scheduled=False;obj._surface_settle_job=None;obj._webview=object();obj._sync_surface=Mock();obj._evaluate=Mock()
  obj._on_configure();obj._on_configure();self.assertEqual(sum(delay==16 for delay,_ in jobs),1)
  [callback for delay,callback in jobs if delay==16][-1]();[callback for delay,callback in jobs if delay==180][-1]()
  self.assertEqual(obj._sync_surface.call_count,2);obj._evaluate.assert_called_once();self.assertIsNone(obj._surface_settle_job)
