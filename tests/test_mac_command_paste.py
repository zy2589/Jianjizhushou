import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
root=Path(__file__).resolve().parents[1];sys.path[:0]=[str(root/'core/downloader_runtime'),str(root)]
import app
class Widget:
 def __init__(self):self.bindings={};self.events=[]
 def bind(self,key,handler):self.bindings[key]=handler
 def event_generate(self,*a,**kw):self.events.append((a,kw))
with patch.object(app.sys,'platform','darwin'):
 for key in ['<Command-v>','<Command-V>']:
  w=Widget();app.App.bind_mac_paste(w);assert w.bindings[key](SimpleNamespace(widget=w))=='break';assert w.events==[(('<<Paste>>',),{'when':'now'})]
with patch.object(app.sys,'platform','win32'):
 w=Widget();app.App.bind_mac_paste(w);assert not w.bindings
print('Mac shortcut routing: 3 checks passed; physical keyboard still requires UI verification')
