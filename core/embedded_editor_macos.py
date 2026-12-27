"""macOS WebKit host for the local editor service.

The main downloader remains in Tk. The editor runs in a native WKWebView
inside the main Tk window, with its local Node service managed
here and a private per-process session cookie for WebKit subresource requests.
"""
from __future__ import annotations

import json
import os
import secrets
import subprocess
import threading
import time
import tkinter as tk
from pathlib import Path
from typing import Callable
from urllib.request import Request, urlopen

_MAC_OBJC_CLASS_CACHE = None
EDITOR_STARTUP_TIMEOUT_MS = 45_000


class MacEmbeddedEditor:
    def __init__(self, root: tk.Misc, frame: tk.Widget, engine_dir: Path,
                 storage_root: Path, node_path: Path | None = None,
                 on_error: Callable[[str], None] | None = None,
                 native_parent: tk.Widget | None = None,
                 on_main_area_requested: Callable[[str], None] | None = None,
                 on_download_project_completed: Callable[[str, bool, str, str], None] | None = None):
        self.root = root
        self.frame = frame
        self.native_parent = native_parent or frame
        self.engine_dir = Path(engine_dir)
        self.storage_root = Path(storage_root)
        self.node_path = Path(node_path) if node_path else self.engine_dir / "runtime" / "node" / "node"
        self.on_error = on_error
        self.on_main_area_requested = on_main_area_requested
        self.on_download_project_completed = on_download_project_completed
        self.workspace_mode = "edit"
        self.starting = False
        self.closing = False
        self.close_in_progress = False
        self._ready = False
        self._failed = False
        self.last_error = ""
        self._startup_timeout_job = None
        self._url = ""
        self._token = ""
        self._process: subprocess.Popen | None = None
        self._reader: threading.Thread | None = None
        self._log_lock = threading.Lock()
        self._log_path = self.storage_root / "编辑器数据" / "logs" / f"desktop-{time.strftime('%Y%m%d-%H%M%S')}.log"
        self._window = None
        self._webview = None
        self._resize_overlay = None
        self._ns_application = None
        self._appkit_pump_scheduled = False
        self._surface_visible = False
        self._resize_cover_generation = 0
        self._resize_cover_active = False
        self._pending_messages = []
        self._handler = None
        self._navigation_delegate = None
        self._close_callback: Callable[[bool], None] | None = None
        self._close_request_id = ""
        self._drop_paths: list[str] = []
        self._download_project_pending: set[str] = set()
        self._resize_cover_fallback_job = None
        self.frame.bind("<Configure>", self._on_configure, add="+")
        # A toplevel binding also receives every descendant Configure event.
        # Filter in Tcl before Tkinter allocates/converts a Python Event.
        command=self.root.register(self._on_configure)
        script=self.root.tk.call('bind',self.root._w,'<Configure>')
        self.root.tk.call('bind',self.root._w,'<Configure>',
                          str(script)+'\nif {"%W" eq "."} {'+command+'}')
        self._surface_settle_job = None

    def set_workspace_mode(self, mode: str) -> None:
        self.workspace_mode = "splice" if str(mode) == "splice" else "edit"
        self._evaluate(
            "(() => { const mode = %s; const label = document.getElementById('workspaceModeLabel'); "
            "if (label) label.textContent = mode === 'splice' ? '视频拼接' : 'DAVINCI EDITOR'; "
            "if (typeof window.setClipAssistantWorkspaceMode === 'function') "
            "window.setClipAssistantWorkspaceMode(mode); else window.__clipAssistantWorkspaceMode = mode; })();"
            % json.dumps(self.workspace_mode)
        )

    def is_running(self) -> bool:
        return self._process is not None and self._process.poll() is None

    def is_ready(self) -> bool:
        return self._ready and self.is_running()

    def has_failed(self) -> bool:
        return self._failed

    def resize(self, force: bool = False) -> bool:
        if self.is_ready():
            if force: self._last_rect = None
            self._on_configure()
        return self.is_ready()

    def show(self, *, activate: bool = True) -> bool:
        if self.closing:
            return False
        try:
            if self._failed:
                self.reset_for_retry()
            if not self.is_running():
                self._start_service()
                return True
            if not self._ready:
                if self._window is not None:
                    self._show_window(activate)
                return True
            self._show_window(activate)
            return True
        except Exception as exc:
            self.starting = False
            self._failed = True
            self._fail(f"剪辑工作区启动失败：{exc}")
            self.stop()
            return False

    def hide(self) -> None:
        if self._window is not None:
            try:
                self._evaluate("window.__clipAssistantNativeVisibility && window.__clipAssistantNativeVisibility(false);")
                self._surface_visible = False
                self._clear_resize_cover()
                self._webview.setHidden_(True)
            except Exception as exc:
                self._fail(f"无法隐藏剪辑工作区：{exc}")

    def request_close(self, callback: Callable[[bool], None]) -> None:
        if self.close_in_progress:
            return
        if not self.is_running():
            self._destroy_window()
            callback(True)
            return
        if not self._ready:
            self._stop_backend()
            self._destroy_window()
            callback(True)
            return
        self.close_in_progress = True
        self.closing = True
        self._close_callback = callback
        self._close_request_id = secrets.token_hex(16)
        self._evaluate(
            "window.__clipAssistantReceive && window.__clipAssistantReceive(%s);"
            % json.dumps({"type": "prepareClose", "id": self._close_request_id})
        )
        self.root.after(35000, self._close_timeout)

    def create_download_project(self, request_id: str, name: str, script: str, language: str = "") -> None:
        if not self.is_ready():
            raise RuntimeError("剪辑工程服务尚未就绪。")
        request_id = str(request_id)
        self._download_project_pending.add(request_id)
        url = self._url.rstrip("/") + "/rpc/createDownloadProject"
        language = language or getattr(self.root, "_download_project_languages", {}).get(request_id, "en")
        body = json.dumps([{"requestId": request_id, "name": str(name), "script": str(script), "language": language}],
                          ensure_ascii=False).encode("utf-8")
        token,process=self._token,self._process

        def post() -> None:
            succeeded, detail, project_id = False, "剪辑工程创建失败。", ""
            try:
                request = Request(url, data=body, headers={
                    "Content-Type": "application/json",
                    "X-Editor-Session": token,
                }, method="POST")
                with urlopen(request, timeout=60) as response:
                    envelope = json.loads(response.read().decode("utf-8"))
                if not envelope.get("ok"):
                    detail = envelope.get("error", {}).get("message", detail)
                else:
                    value = envelope.get("value") or {}
                    project_id = str(value.get("id") or "")
                    detail = str(value.get("name") or name)
                    succeeded = bool(project_id)
                    if not succeeded:
                        detail = "剪辑工程服务没有返回工程编号。"
            except Exception as exc:
                detail = str(exc)
            try:
                self.root.after(0, lambda: self._complete_download_project(
                    request_id, succeeded, detail, project_id) if process is self._process else None)
            except (tk.TclError,RuntimeError):
                pass

        threading.Thread(target=post, name="clipassistant-create-project", daemon=True).start()

    def stop(self) -> None:
        self.closing = True
        self.close_in_progress = False
        self._close_callback = None
        self._cancel_startup_timeout()
        self._fail_pending_projects(self.last_error or "剪辑服务已停止，请重试。")
        self._ready = False
        self._destroy_window()
        self._stop_backend()
        self.starting = False
        self.closing = False

    def reset_for_retry(self) -> None:
        self.stop()
        self._failed = False
        self.last_error = ""

    def _cancel_startup_timeout(self) -> None:
        job=getattr(self,'_startup_timeout_job',None)
        if job is not None:
            try:self.root.after_cancel(job)
            except tk.TclError:pass
        self._startup_timeout_job=None

    def _fail_pending_projects(self, detail: str) -> None:
        for request_id in tuple(self._download_project_pending):
            try:self._complete_download_project(request_id,False,detail,"")
            except Exception as exc:self._log('PROJECT_CALLBACK_FAILED '+str(exc))

    def _start_service(self) -> None:
        if self.starting or self.is_running():
            return
        if not self.node_path.is_file():
            raise RuntimeError(f"剪辑助手本地运行组件缺失：{self.node_path}")
        editor = self.engine_dir / "Modules" / "剪辑助手" / "剪辑界面"
        entry = editor / "src" / "bootstrap.mjs"
        if not entry.is_file():
            raise RuntimeError(f"剪辑助手本地剪辑资源缺失：{entry}")
        support_root = self.storage_root / "编辑器数据"
        data_root = self.storage_root / "运行配置"
        media_root = self.engine_dir / "Modules" / "剪辑助手" / "media"
        temp_root = support_root / "temp"
        for directory in (support_root, data_root, temp_root, self._log_path.parent):
            directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        self._token = secrets.token_hex(32)
        env = os.environ.copy()
        env.update({
            "CLIPASSIST_APP_EXECUTABLE": os.path.abspath(os.sys.executable),
            "CLIPASSIST_NO_WINDOW": "1",
            "CLIPASSIST_DESKTOP_PLATFORM": "macos",
            "CLIPASSIST_INSTALL_ROOT": str(self.engine_dir),
            "CLIPASSIST_STORAGE_ROOT": str(self.storage_root),
            "CLIPASSIST_SUPPORT_ROOT": str(support_root),
            "CLIPASSIST_DESKTOP_DATA": str(data_root),
            "CLIPASSIST_NODE_PATH": str(self.node_path),
            "CLIPASSIST_MEDIA_ROOT": str(media_root),
            "CLIPASSIST_DEEPFILTER_BIN": str(media_root / "deep-filter"),
            "CLIPASSIST_KEYCHAIN_HELPER": str(self.engine_dir / "runtime" / "keychain-helper"),
            "CLIPASSIST_SESSION_TOKEN": self._token,
            "TMPDIR": str(temp_root),
        })
        env["PATH"] = os.pathsep.join((str(media_root), str(self.node_path.parent), env.get("PATH", "")))
        self.starting = True
        self._failed = False
        self.last_error = ""
        self._process = subprocess.Popen(
            [str(self.node_path), str(entry)], cwd=str(editor), env=env,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding="utf-8", errors="replace", bufsize=1,
        )
        self._reader = threading.Thread(target=self._read_backend, args=(self._process,), name="clipassistant-editor-log", daemon=True)
        self._reader.start()
        process=self._process
        self._cancel_startup_timeout()
        self._startup_timeout_job=self.root.after(EDITOR_STARTUP_TIMEOUT_MS,
            lambda p=process:self._startup_timeout() if p is self._process else None)

    def _read_backend(self, process=None) -> None:
        process = process or self._process
        if process is None or process.stdout is None:
            return
        try:
            self._consume_backend_output(process)
        finally:
            process.stdout.close()

    def _consume_backend_output(self, process) -> None:
        for raw in process.stdout:
            line = raw.rstrip("\r\n")
            self._log(line)
            if line.startswith("CLIPASSIST_EDITOR_URL="):
                url = line.split("=", 1)[1]
                try:
                    self.root.after(0, lambda value=url,p=process: self._service_ready(value) if p is self._process else None)
                except (tk.TclError,RuntimeError):
                    return
        if process.poll() is None:
            try:
                process.wait(timeout=0.5)
            except subprocess.TimeoutExpired:
                return
        try:
            self._log(f"EDITOR_PROCESS_EXIT pid={process.pid} code={process.returncode}")
            self.root.after(0, lambda p=process: self._backend_exited() if p is self._process else None)
        except (tk.TclError,RuntimeError):
            pass

    def _service_ready(self, url: str) -> None:
        if not self.is_running() or self.closing:
            return
        try:
            from AppKit import (
                NSApplication, NSColor, NSDragOperationCopy, NSMakeRect, NSView,
                NSPasteboardTypeFileURL, NSPasteboardURLReadingFileURLsOnlyKey,
            )
            from Foundation import NSMutableURLRequest, NSURL, NSURLRequestReloadIgnoringLocalCacheData
            from WebKit import WKWebView, WKWebViewConfiguration

            parsed = __import__("urllib.parse", fromlist=["urlsplit"]).urlsplit(url)
            if parsed.scheme != "http" or parsed.hostname != "127.0.0.1" or not (1 <= parsed.port <= 65535):
                raise RuntimeError("剪辑助手本地服务地址无效。")
            self._url = f"http://127.0.0.1:{parsed.port}"
            self._create_window(NSApplication, NSMakeRect,
                                NSDragOperationCopy, NSPasteboardTypeFileURL,
                                NSPasteboardURLReadingFileURLsOnlyKey,
                                WKWebView, WKWebViewConfiguration, NSView, NSColor)
            request = NSMutableURLRequest.requestWithURL_cachePolicy_timeoutInterval_(
                NSURL.URLWithString_(self._url + "/"),
                NSURLRequestReloadIgnoringLocalCacheData, 60.0,
            )
            request.setValue_forHTTPHeaderField_(self._token, "X-Editor-Session")
            self._webview.loadRequest_(request)
            self._schedule_appkit_pump()
            self._show_window(True)
        except Exception as exc:
            self._failed = True
            self.starting = False
            self._fail(f"macOS 剪辑窗口初始化失败：{exc}")
            self.stop()

    def _create_window(self, NSApplication, NSMakeRect, drag_copy,
                       file_url_type, file_urls_only_key, WKWebView, WKWebViewConfiguration,
                       NSView, NSColor) -> None:
        global _MAC_OBJC_CLASS_CACHE
        from Foundation import NSObject
        from objc import python_method

        if _MAC_OBJC_CLASS_CACHE is None:
            class ScriptMessageHandler(NSObject):
                @python_method
                def setEditor_(self, value):
                    self.editor = value

                def userContentController_didReceiveScriptMessage_(self, controller, message):
                    value = getattr(self, "editor", None)
                    if value is None:
                        return
                    origin = message.frameInfo().securityOrigin()
                    if (origin.protocol() != "http" or origin.host() != "127.0.0.1" or
                            int(origin.port()) != value._port()):
                        value._log("BLOCKED_WEB_MESSAGE origin mismatch")
                        return
                    body = message.body()
                    # WKScriptMessage returns NSDictionary through PyObjC.
                    if hasattr(body, "keys"):
                        value._pending_messages.append(dict(body))

            class NavigationDelegate(NSObject):
                @python_method
                def setEditor_(self, value):
                    self.editor = value

                def webView_decidePolicyForNavigationAction_decisionHandler_(self, webview, action, handler):
                    from WebKit import WKNavigationActionPolicyAllow, WKNavigationActionPolicyCancel
                    url = action.request().URL()
                    editor = self.editor
                    try:
                        local_port = int(url.port()) if url.port() is not None else 80
                    except (TypeError, ValueError):
                        local_port = -1
                    if (url.scheme() == "http" and url.host() == "127.0.0.1" and
                            local_port == editor._port()):
                        handler(WKNavigationActionPolicyAllow)
                    else:
                        try:
                            if action.navigationType() == 0 and url.scheme() in ("http", "https"):
                                from AppKit import NSWorkspace
                                NSWorkspace.sharedWorkspace().openURL_(url)
                        finally:
                            handler(WKNavigationActionPolicyCancel)

                def webView_didFailNavigation_withError_(self, webview, navigation, error):
                    editor = self.editor
                    if webview != editor._webview:return
                    editor._log("WEBVIEW_NAVIGATION_FAILED " + str(error.localizedDescription()))
                    editor._ready = False
                    editor._failed = True
                    editor.starting = False
                    editor._cancel_startup_timeout()
                    editor._fail("剪辑界面加载失败，请返回剪辑首页重试。")
                    editor._fail_pending_projects(editor.last_error)

                def webView_didFinishNavigation_(self, webview, navigation):
                    editor = self.editor
                    if webview != editor._webview:return
                    editor._ready = True
                    editor._failed = False
                    editor.starting = False
                    editor.last_error = ""
                    editor._cancel_startup_timeout()
                    editor.set_workspace_mode(editor.workspace_mode)

            class FileDropWebView(WKWebView):
                @python_method
                def setEditor_(self, value):
                    self.editor = value

                def draggingEntered_(self, sender):
                    pasteboard = sender.draggingPasteboard()
                    if file_url_type in list(pasteboard.types() or []):
                        return drag_copy
                    return __import__("objc").super(FileDropWebView, self).draggingEntered_(sender)

                def draggingUpdated_(self, sender):
                    if file_url_type in list(sender.draggingPasteboard().types() or []):
                        return drag_copy
                    return __import__("objc").super(FileDropWebView, self).draggingUpdated_(sender)

                def prepareForDragOperation_(self, sender):
                    if file_url_type in list(sender.draggingPasteboard().types() or []):
                        return True
                    return __import__("objc").super(FileDropWebView, self).prepareForDragOperation_(sender)

                def performDragOperation_(self, sender):
                    editor = self.editor
                    try:
                        pasteboard = sender.draggingPasteboard()
                        urls = pasteboard.readObjectsForClasses_options_(
                            [__import__("Foundation").NSURL],
                            {file_urls_only_key: True},
                        ) or []
                        paths = [str(url.path()) for url in urls if url.isFileURL()]
                        if not paths:
                            return __import__("objc").super(FileDropWebView, self).performDragOperation_(sender)
                        point = self.convertPoint_fromView_(sender.draggingLocation(), None)
                        x, y = float(point.x), float(point.y)
                        if not self.isFlipped():
                            y = float(self.bounds().size.height) - y
                        editor._deliver_native_drop(paths, x, y)
                        return True
                    except Exception as exc:
                        editor._log("NATIVE_DROP_FAILED " + str(exc))
                        return False

            _MAC_OBJC_CLASS_CACHE = (ScriptMessageHandler, NavigationDelegate, FileDropWebView)

        ScriptMessageHandler, NavigationDelegate, FileDropWebView = _MAC_OBJC_CLASS_CACHE

        self._port_value = __import__("urllib.parse", fromlist=["urlsplit"]).urlsplit(self._url).port
        self._handler = ScriptMessageHandler.alloc().init()
        self._handler.setEditor_(self)
        self._navigation_delegate = NavigationDelegate.alloc().init()
        self._navigation_delegate.setEditor_(self)
        config = WKWebViewConfiguration.alloc().init()
        config.setMediaTypesRequiringUserActionForPlayback_(0)
        config.userContentController().addScriptMessageHandler_name_(self._handler, "clipassistant")
        frame = NSMakeRect(0, 0, 1260, 820)
        self._webview = FileDropWebView.alloc().initWithFrame_configuration_(frame, config)
        self._resize_overlay = NSView.alloc().initWithFrame_(frame)
        self._resize_overlay.setWantsLayer_(True)
        # Match the dark gray used by the app's editor controls while WebKit
        # lays out the final snapped viewport.
        cover_color = NSColor.colorWithCalibratedRed_green_blue_alpha_(
            37 / 255, 38 / 255, 41 / 255, 1.0,
        )
        self._resize_overlay.layer().setBackgroundColor_(cover_color.CGColor())
        self._resize_overlay.setHidden_(True)
        self._webview.setEditor_(self)
        self._webview.registerForDraggedTypes_(list(dict.fromkeys([*self._webview.registeredDraggedTypes(), file_url_type])))
        self._webview.setNavigationDelegate_(self._navigation_delegate)
        self._ns_application = NSApplication.sharedApplication()
        title = self.root.title()
        self._window = next((w for w in self._ns_application.windows()
                             if w.title() == title and w.isVisible()), None)
        if self._window is None:
            raise RuntimeError("找不到剪辑助手主窗口")
        self._webview.setHidden_(True)
        self._window.contentView().addSubview_(self._webview)
        self._window.contentView().addSubview_(self._resize_overlay)
        self._sync_surface()

    def _sync_surface(self):
        if self._webview is None or self._window is None:
            return
        # Tk keeps all pages mapped. Match native visibility to Tk stacking.
        page = self.frame.master
        visible = self._ready and self.root.state() != 'iconic' and bool(page.winfo_ismapped())
        if visible != self._surface_visible:
            self._surface_visible = visible
            self._evaluate("window.__clipAssistantNativeVisibility && window.__clipAssistantNativeVisibility(%s);" % ('true' if visible else 'false'))
        if not visible:
            self._clear_resize_cover()
            if not self._webview.isHidden():
                self._window.makeFirstResponder_(self._window.contentView())
                self._webview.setHidden_(True)
            return
        view = self._window.contentView()
        x = self.frame.winfo_rootx() - self.root.winfo_rootx()
        y = self.frame.winfo_rooty() - self.root.winfo_rooty()
        width, height = self.frame.winfo_width(), self.frame.winfo_height()
        if not view.isFlipped():
            y = view.bounds().size.height - y - height
        rect = (x, y, width, height)
        actual = self._webview.frame()
        native_rect = (actual.origin.x, actual.origin.y, actual.size.width, actual.size.height)
        if getattr(self, '_last_rect', None) != rect or native_rect != rect:
            self._webview.setFrame_(((x, y), (width, height)))
            self._resize_overlay.setFrame_(((x, y), (width, height)))
            self._last_rect = rect
        if self._webview.isHidden():
            self._webview.setHidden_(False)
            self._window.makeFirstResponder_(self._webview)

    def _cover_surface_for_resize(self, event=None) -> None:
        if self._webview is None or self._resize_overlay is None or self._webview.isHidden():
            return
        # Moving the window emits Configure without changing the viewport.
        # Root callbacks may have no Event, so always compare actual sizes.
        actual = self._webview.frame().size
        if (abs(float(self.frame.winfo_width()) - float(actual.width)) <= 1 and
                abs(float(self.frame.winfo_height()) - float(actual.height)) <= 1):
            return
        try:
            if not self._resize_cover_active:
                self._resize_overlay.setHidden_(False)
                self._resize_cover_active = True
            self._resize_cover_generation += 1
        except Exception as exc:
            self._log("RESIZE_COVER_FAILED " + str(exc))

    def _clear_resize_cover(self, generation: int | None = None) -> None:
        if generation is not None and generation != self._resize_cover_generation:
            return
        if not self._resize_cover_active or self._resize_overlay is None:
            return
        try:
            self._resize_overlay.setHidden_(True)
        except Exception as exc:
            self._log("RESIZE_REVEAL_FAILED " + str(exc))
        finally:
            self._resize_cover_active = False

    def _reveal_after_resize_paint(self) -> None:
        if not self._resize_cover_active or self._webview is None:
            return
        generation = self._resize_cover_generation
        # Two animation frames let WebKit apply layout and submit a frame at
        # the final size before the native surface becomes visible again.
        script = (
            "requestAnimationFrame(() => requestAnimationFrame(() => {"
            "const bridge = window.webkit && window.webkit.messageHandlers && "
            "window.webkit.messageHandlers.clipassistant;"
            f"if (bridge) bridge.postMessage({{type:'resizePainted', generation:{generation}}});"
            "}))"
        )
        try:
            self._webview.evaluateJavaScript_completionHandler_(script, None)
            # If WebKit is busy or navigation has interrupted the callback,
            # avoid leaving the editor hidden indefinitely.
            if self._resize_cover_fallback_job is not None:
                try:self.root.after_cancel(self._resize_cover_fallback_job)
                except tk.TclError:pass
            self._resize_cover_fallback_job = self.root.after(
                500, lambda: self._clear_resize_cover(generation))
        except Exception as exc:
            self._log("RESIZE_PAINT_WAIT_FAILED " + str(exc))
            self._clear_resize_cover(generation)

    def _schedule_appkit_pump(self) -> None:
        if self._appkit_pump_scheduled or self._ns_application is None:
            return
        self._appkit_pump_scheduled = True
        try:
            self.root.after(16, self._pump_appkit_events)
        except tk.TclError:
            self._appkit_pump_scheduled = False

    def _pump_appkit_events(self) -> None:
        self._appkit_pump_scheduled = False
        if self._window is None or self._ns_application is None:
            return
        if getattr(self, "_tk_event_update_running", False):
            return
        self._tk_event_update_running = True
        try:
            # Tk's mainloop already services the shared AppKit run loop. Calling
            # Tcl's `update` from an `after` callback nests a second Tk event
            # loop; Configure/Destroy notifications can then re-enter Python
            # while Tk is still unwinding the first callback. Only drain the
            # messages WebKit delivered to us here.
            pending, self._pending_messages = self._pending_messages, []
            for message in pending:
                self._handle_message(message)
                if self._window is None:
                    break
        except tk.TclError:
            if self._window is not None:
                self._log("TK_EVENT_UPDATE_FAILED")
        except Exception as exc:
            self._log("APPKIT_EVENT_PUMP_FAILED " + str(exc))
        finally:
            self._tk_event_update_running = False
            self._schedule_appkit_pump()

    def _handle_message(self, message: dict) -> None:
        kind = str(message.get("type") or "")
        if kind == "resizePainted":
            if self._resize_cover_fallback_job is not None:
                try:self.root.after_cancel(self._resize_cover_fallback_job)
                except tk.TclError:pass
                self._resize_cover_fallback_job = None
            self._clear_resize_cover(int(message.get("generation", -1)))
            return
        if kind == "quitApplication":
            handler=self.root.protocol("WM_DELETE_WINDOW")
            if handler:self.root.tk.call(handler)
            return
        if kind == "mainAreaRequest":
            area = str(message.get("area") or "")
            if area in ("download", "projects"):
                if area != "projects":
                    self.hide()
                self._dispatch_main_area_request(area)
            return
        if kind == "closeReady":
            if str(message.get("id") or "") != self._close_request_id:
                return
            ok = bool(message.get("ok"))
            callback, self._close_callback = self._close_callback, None
            self.close_in_progress = False
            if not ok:
                self.closing = False
                self._fail(str(message.get("error") or "剪辑页面尚未确认保存，主窗口保持打开。"))
            else:
                self._ready = False
                self._stop_backend()
                self._destroy_window()
                self.closing = False
            if callback:
                callback(ok)
            return
        if kind == "rendererError":
            self._log("RENDERER_ERROR " + str(message.get("kind") or "error") + " " +
                      str(message.get("message") or ""))
            if message.get("kind") != "resource-error":
                self._fail("剪辑界面脚本错误，已记录到运行日志；请返回剪辑首页重试。")
            return
        if kind == 'workflowDiagnostic':
            self._log('WORKFLOW ' + str(message.get('workflow') or '') + ' ' +
                      str(message.get('stage') or '') + ' ' + str(message.get('message') or '')[:500])
            return
        if kind == 'qaDiagnostic':
            self._log('QA_DIAGNOSTIC ' + str(message.get('message') or ''))
            return
        if kind == "chooseRelinkFolder":
            from AppKit import NSModalResponseOK, NSOpenPanel
            panel = NSOpenPanel.openPanel()
            panel.setCanChooseFiles_(False)
            panel.setCanChooseDirectories_(True)
            panel.setAllowsMultipleSelection_(False)
            panel.setPrompt_("搜索并关联")
            panel.setMessage_("选择素材所在文件夹")
            try:
                selected = panel.runModal() == NSModalResponseOK
                self._reply(message, result=str(panel.URL().path()) if selected else None)
            except Exception as error:
                self._reply(message, error=str(error))
            return
        if kind == "droppedFiles":
            self._drop_paths = [value for value in self._drop_paths if Path(value).is_file()][:500]
            self._reply(message, result=self._drop_paths)
            self._drop_paths = []
            return
        if kind.startswith("mlt"):
            self._reply(message, error="macOS 暂无 MLT 原生后端，正在使用通用导出流程。")

    def _reply(self, message: dict, result=None, error: str | None = None) -> None:
        response = {"id": str(message.get("id") or "")}
        if error:
            response["error"] = error
        else:
            response["result"] = {"ok": True, "value": result}
        self._evaluate("window.__clipAssistantReceive && window.__clipAssistantReceive(%s);" %
                       json.dumps(response, ensure_ascii=False))

    def _deliver_native_drop(self, paths: list[str], x: float = 0, y: float = 0) -> None:
        paths = [value for value in paths if Path(value).is_file()][:500]
        if not paths:
            return
        # Native file paths avoid empty synthetic File objects in WKWebView.
        payload = json.dumps({"paths": paths, "x": x, "y": y}, ensure_ascii=False)
        self._evaluate("window.__clipAssistantNativeDrop && window.__clipAssistantNativeDrop(%s);" % payload)

    def _complete_download_project(self, request_id: str, succeeded: bool, detail: str, project_id: str) -> None:
        if request_id not in self._download_project_pending:
            return
        self._download_project_pending.discard(request_id)
        if succeeded:
            self._evaluate("window.__clipAssistantReceive && window.__clipAssistantReceive(%s);" %
                           json.dumps({"type": "projectsChanged", "projectId": project_id}))
        if self.on_download_project_completed:
            self.on_download_project_completed(request_id, succeeded, detail, project_id)

    def _show_window(self, activate: bool) -> None:
        if self._window is None:
            return
        self._sync_surface()
        # Tk may not have mapped the target page until this callback returns.
        self.root.after_idle(self._sync_surface)

    def _evaluate(self, script: str) -> None:
        if self._webview is None:
            return
        try:
            self._webview.evaluateJavaScript_completionHandler_(script, None)
        except Exception as exc:
            self._log("WEBVIEW_SCRIPT_ERROR " + str(exc))

    def _close_timeout(self) -> None:
        if not self.close_in_progress:
            return
        self.close_in_progress = False
        self.closing = False
        callback, self._close_callback = self._close_callback, None
        self._evaluate("document.body.inert = false;")
        self._fail("剪辑页面尚未确认保存，主窗口保持打开。")
        if callback:
            callback(False)

    def _startup_timeout(self) -> None:
        self._startup_timeout_job=None
        if self.starting and self.is_running() and not self._ready:
            self._failed = True
            self.starting = False
            self._fail("剪辑工作区启动超时，请查看运行日志后重试。")
            self._fail_pending_projects(self.last_error)
            self._stop_backend()
            self._destroy_window()

    def _backend_exited(self) -> None:
        if self.closing:
            return
        if self.is_running():
            return
        self._ready = False
        self.starting = False
        self._failed = True
        self._cancel_startup_timeout()
        self._fail("剪辑工作区服务已退出；下载任务仍会继续。")
        self._fail_pending_projects(self.last_error)
        self._destroy_window()

    def _on_configure(self, _event=None) -> None:
        # macOS tiling emits a dense Configure burst. Allow Tk to consume the
        # burst without nested WebView frame writes, then apply the final frame
        # after geometry settles. WKWebView emits its own resize event when its
        # frame changes; forcing the cached rect and dispatching another event
        # repeats the expensive editor layout pass even when the size is stable.
        settle = getattr(self, '_surface_settle_job', None)
        if self._webview is not None:
            self._cover_surface_for_resize(_event)
        if settle is not None:
            try: self.root.after_cancel(settle)
            except tk.TclError: pass
        def settled():
            self._surface_settle_job = None
            if self._webview is not None:
                self._sync_surface()
                self._reveal_after_resize_paint()
        try: self._surface_settle_job = self.root.after(100, settled)
        except tk.TclError: self._surface_settle_job = None

    def _dispatch_main_area_request(self, area: str) -> None:
        if self.on_main_area_requested:
            try:
                self.root.after(0, lambda: self.on_main_area_requested(str(area)))
            except tk.TclError:
                pass

    def _port(self) -> int:
        return int(getattr(self, "_port_value", 0))

    def _destroy_window(self) -> None:
        for attribute in ("_surface_settle_job", "_resize_cover_fallback_job"):
            job=getattr(self,attribute,None)
            if job is not None:
                try:self.root.after_cancel(job)
                except tk.TclError:pass
                setattr(self,attribute,None)
        if self._webview is not None:
            self._webview.setNavigationDelegate_(None)
            self._webview.configuration().userContentController().removeScriptMessageHandlerForName_("clipassistant")
            self._webview.removeFromSuperview()
        if self._resize_overlay is not None:
            self._resize_overlay.removeFromSuperview()
        self._resize_overlay=None
        self._resize_cover_active=False
        self._last_rect = None
        self._window = self._webview = None
        self._ns_application = None
        self._handler = self._navigation_delegate = None
        self._pending_messages=[]
        self._drop_paths=[]
        self._surface_visible=False

    def _stop_backend(self) -> None:
        process, self._process = self._process, None
        if process is None:
            return
        try:
            if process.poll() is None and process.stdin:
                process.stdin.write("shutdown\n")
                process.stdin.flush()
                process.wait(timeout=3)
        except Exception:
            try:
                process.terminate()
                process.wait(timeout=2)
            except Exception:
                try:
                    process.kill()
                    process.wait(timeout=2)
                except Exception:
                    pass
        finally:
            if process.stdin:
                try:process.stdin.close()
                except OSError:pass
            reader=getattr(self,'_reader',None)
            if process.stdout and (reader is None or not reader.is_alive()):
                process.stdout.close()

    def _log(self, message: str) -> None:
        safe = str(message).replace(self._token, "[redacted]") if self._token else str(message)
        try:
            with self._log_lock:
                with self._log_path.open("a", encoding="utf-8") as output:
                    output.write(time.strftime("%Y-%m-%dT%H:%M:%S") + " " + safe + "\n")
                self._log_path.chmod(0o600)
        except OSError:
            pass

    def _fail(self, message: str) -> None:
        self.last_error=str(message)
        self._log('EDITOR_ERROR '+str(message))
        if self.on_error:
            self.on_error(message)
