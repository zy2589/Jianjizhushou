"""macOS editor host entry point (WKWebView and native Node service)."""
from .embedded_editor_macos import MacEmbeddedEditor, EDITOR_STARTUP_TIMEOUT_MS

EmbeddedEditor = MacEmbeddedEditor
