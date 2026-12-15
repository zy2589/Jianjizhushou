"""Lossless text and platform-specific desktop operations; no GUI on import."""
import sys
import unicodedata
from pathlib import Path


def unicode_text(value):
    """Keep manuscript punctuation/paragraphs; never guess a legacy encoding."""
    text = str('' if value is None else value).lstrip('\ufeff').replace('\r\n', '\n').replace('\r', '\n')
    if '\ufffd' in text or '\x00' in text or any(0xD800 <= ord(c) <= 0xDFFF for c in text):
        raise ValueError('文字含有损坏字符，已停止粘贴；请从原文重新复制，原内容未更改。')
    return unicodedata.normalize('NFC', text)


def decode_unicode(raw):
    if raw.startswith((b'\xff\xfe', b'\xfe\xff')):
        return unicode_text(raw.decode('utf-16').rstrip('\x00'))
    return unicode_text(raw.decode('utf-8-sig').rstrip('\x00'))


def command_label(platform=None):
    return '⌘' if (platform or sys.platform) == 'darwin' else 'Ctrl+'


def validate_folder_name(name, platform=None):
    name = unicode_text(name).strip()
    platform = platform or sys.platform
    forbidden = '/:' if platform == 'darwin' else '<>:"/\\|?*'
    if not name or name in ('.', '..') or any(c in forbidden or ord(c) < 32 for c in name):
        raise ValueError('文件夹名称为空或包含不允许的字符')
    if platform != 'darwin':
        if name.endswith(('.', ' ')):
            raise ValueError('文件夹名称不能以句点或空格结尾')
        if name.split('.')[0].upper() in {'CON', 'PRN', 'AUX', 'NUL', *(f'COM{i}' for i in range(1, 10)), *(f'LPT{i}' for i in range(1, 10))}:
            raise ValueError('此文件夹名称是 Windows 保留名称')
    return name


def browser_open_command(url, platform=None, environ=None):
    """Use Launch Services on Mac, without guessing Chrome profile paths."""
    import os
    platform = platform or sys.platform
    environ = environ if environ is not None else os.environ
    if platform == 'darwin':
        return ['/usr/bin/open', url]
    if platform.startswith('linux'):
        return ['xdg-open', url]
    candidates = [Path(environ.get('PROGRAMFILES', 'C:/Program Files')) / 'Google/Chrome/Application/chrome.exe',
                  Path(environ.get('PROGRAMFILES(X86)', 'C:/Program Files (x86)')) / 'Google/Chrome/Application/chrome.exe',
                  Path(environ.get('LOCALAPPDATA', '')) / 'Google/Chrome/Application/chrome.exe']
    chrome = next((p for p in candidates if p.is_file()), None)
    if not chrome:
        raise RuntimeError('未找到 Google Chrome，请先安装浏览器。')
    return [str(chrome), url]


def sheet_json_matrix(payload):
    """Accept explicit cell grids only; URL traversal cannot establish row ownership."""
    grids = []
    def visit(node):
        if isinstance(node, dict):
            if set(node) == {'cell'} and isinstance(node['cell'], dict):
                grids.append([[node['cell']]])
                return
            for key in ('rowData', 'rows'):
                rows = node.get(key)
                if isinstance(rows, list) and rows:
                    cells = [row if isinstance(row, list) else row.get('values', row.get('cells')) if isinstance(row, dict) else None for row in rows]
                    if all(isinstance(row, list) for row in cells):
                        grids.append(cells)
                        return
            for child in node.values():
                visit(child)
        elif isinstance(node, list):
            for child in node:
                visit(child)
    visit(payload)
    if len(grids) != 1:
        return None
    result = []
    for row in grids[0]:
        output = []
        for cell in row:
            if not isinstance(cell, (dict, str, int, float)) and cell is not None:
                return None
            if isinstance(cell, dict):
                entered = cell.get('userEnteredValue', {})
                text = cell.get('formattedValue', cell.get('text', entered.get('stringValue', '') if isinstance(entered, dict) else ''))
                links = []
                def read_links(node):
                    if isinstance(node, dict):
                        for key, value in node.items():
                            if key in ('url', 'uri', 'href', 'hyperlink') and isinstance(value, str) and value.lower().startswith(('http://', 'https://')):
                                if value not in links:
                                    links.append(value)
                            elif isinstance(value, (dict, list)):
                                read_links(value)
                    elif isinstance(node, list):
                        for child in node:
                            read_links(child)
                read_links(cell)
                output.append({'text': unicode_text(text), 'links': links})
            else:
                output.append({'text': unicode_text(cell), 'links': []})
        result.append(output)
    return result


def header_key(value):
    import re
    decomposed = unicodedata.normalize('NFKD', str(value or '').casefold())
    return re.sub(r'[\s：:（）()_/-]+', '', ''.join(c for c in decomposed if not unicodedata.combining(c)))


def filename_component(value, platform=None):
    platform = platform or sys.platform
    forbidden = '/:' if platform == 'darwin' else '<>:"/\\|?*'
    text = ''.join(c for c in unicode_text(value) if c not in forbidden and ord(c) >= 32).strip()
    return text if platform == 'darwin' else text.rstrip('. ')


def download_filename(value, platform=None):
    import hashlib
    import os
    platform = platform or sys.platform
    name = filename_component(value, platform)
    if not name or name in ('.', '..'):
        return 'video.mp4'
    stem, suffix = os.path.splitext(name)
    if platform != 'darwin' and stem.split('.')[0].upper() in {'CON', 'PRN', 'AUX', 'NUL', *(f'COM{i}' for i in range(1, 10)), *(f'LPT{i}' for i in range(1, 10))}:
        stem = '_' + stem
    suffix = suffix[:16]
    budget = (220 if platform == 'darwin' else 116) - len(suffix.encode('utf-8'))
    if len(stem.encode('utf-8')) > budget:
        digest = hashlib.sha256(name.encode('utf-8')).hexdigest()[:8]
        while len(stem.encode('utf-8')) > budget - 9:
            stem = stem[:-1]
        stem = stem.rstrip('. ') + '-' + digest
    return stem + suffix
