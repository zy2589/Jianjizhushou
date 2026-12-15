from pathlib import Path
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'core/downloader_runtime'))
import desktop_ui

class Popup:
    def configure(self, **values):self.values=values
class Style:
    def __init__(self):self.defaults={'font':('Helvetica',10),'padding':(8,3)};self.changes=[]
    def theme_names(self):return ['clam','ClipAssistant']
    def theme_use(self,*args):self.changes.append(args)
    def configure(self,*args,**values):self.changes.append((args,values))

class PopupThemeScopeTests(unittest.TestCase):
    def test_opening_a_child_keeps_existing_shell_fonts_and_padding(self):
        popup=Popup();style=Style();before=dict(style.defaults)
        with patch.object(desktop_ui.tk,'Toplevel',Popup),patch.object(desktop_ui.ttk,'Style',return_value=style):
            desktop_ui.apply_appearance(popup,'深色')
            desktop_ui.apply_appearance(popup,'深色')
        self.assertEqual(style.changes,[])
        self.assertEqual(style.defaults,before)
        self.assertEqual(popup.values['background'],desktop_ui.PALETTES['深色']['bg'])
