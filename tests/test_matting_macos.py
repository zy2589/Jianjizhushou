import ast
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
SOURCE=Path(__file__).resolve().parents[1]/'core/rotoscope.py'
TREE=ast.parse(SOURCE.read_text())

def functions(*names, platform='darwin'):
    nodes=[node for node in TREE.body if isinstance(node,ast.FunctionDef) and node.name in names]
    namespace={'sys':SimpleNamespace(platform=platform)}
    exec(compile(ast.Module(body=nodes,type_ignores=[]),str(SOURCE),'exec'),namespace)
    return namespace

class MacMattingTests(unittest.TestCase):
    def test_only_mac_backends_are_requested_and_cpu_fallback_is_honest(self):
        calls=[]
        class Ort:
            @staticmethod
            def get_available_providers():return ['CUDAExecutionProvider','DmlExecutionProvider','CoreMLExecutionProvider','CPUExecutionProvider']
            @staticmethod
            def InferenceSession(path,**kwargs):
                calls.append(kwargs['providers'])
                if 'CoreMLExecutionProvider' in kwargs['providers']:raise RuntimeError('unsupported graph')
                return SimpleNamespace(get_providers=lambda:['CPUExecutionProvider'])
            @staticmethod
            def preload_dlls():raise AssertionError('no Windows DLL preloading on Mac')
        options=SimpleNamespace();ns=functions('_create_ort_session','_ort_provider_order')
        _,provider=ns['_create_ort_session'](Ort,'test.onnx',options)
        self.assertEqual(provider,'CPUExecutionProvider');self.assertEqual(calls,[['CoreMLExecutionProvider','CPUExecutionProvider'],['CPUExecutionProvider']])
        self.assertEqual(options.intra_op_num_threads,2)
    def test_provider_registration_is_not_mistaken_for_all_gpu_execution(self):
        ns=functions('_provider_label')
        self.assertIn('CPU',ns['_provider_label']('CoreMLExecutionProvider'))
    def test_zero_wheel_input_does_not_zoom_or_scroll(self):
        cls=next(n for n in TREE.body if isinstance(n,ast.ClassDef) and n.name=='RotoscopeWindow')
        method=next(n for n in cls.body if isinstance(n,ast.FunctionDef) and n.name=='_mouse_wheel_zoom')
        ns={'sys':SimpleNamespace(platform='darwin')};exec(compile(ast.Module(body=[method],type_ignores=[]),str(SOURCE),'exec'),ns)
        changes=[];obj=SimpleNamespace(_scroll_canvas_wheel=lambda *args:changes.append('pan'),_change_zoom=lambda *args:changes.append('zoom'))
        ns['_mouse_wheel_zoom'](obj,SimpleNamespace(state=8,delta=0));self.assertEqual(changes,[])
        ns['_mouse_wheel_zoom'](obj,SimpleNamespace(state=0,delta=2));self.assertEqual(changes,['pan'])
