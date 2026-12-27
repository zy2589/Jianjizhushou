"""Local screen eyedropper. Images remain in memory and are never uploaded."""
import json
import fcntl
import os
import re
import tempfile
from pathlib import Path
import tkinter as tk
from tkinter import messagebox
from tkinter import ttk

from desktop_ui import PALETTES, apply_appearance, bind_scale_wheel


def _palette_file():
    try:
        from app_settings import settings_location
        return settings_location().parent/'custom-colors.json'
    except Exception:
        return Path(__file__).resolve().parent/'custom-colors.json'


def _valid_color(color):
    return color.lower() if isinstance(color,str) and re.fullmatch(r'#[0-9a-fA-F]{6}',color) else None


def _read_palette():
    try:
        data=json.loads(_palette_file().read_text(encoding='utf-8'))
        if not isinstance(data,list):return []
        return list(dict.fromkeys(c for item in data if (c:=_valid_color(item))))[:24]
    except (OSError,ValueError,TypeError):return []


def _mutate_palette(transform):
    path=_palette_file();path.parent.mkdir(parents=True,exist_ok=True)
    with path.with_suffix('.lock').open('a+b') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        temporary=None
        try:
            colors=transform(_read_palette())
            colors=list(dict.fromkeys(c for item in colors if (c:=_valid_color(item))))[:24]
            with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',dir=path.parent,delete=False,suffix='.tmp') as output:
                temporary=Path(output.name)
                json.dump(colors,output,ensure_ascii=False,indent=2)
                output.flush();os.fsync(output.fileno())
            temporary.replace(path)
        finally:
            if temporary is not None:temporary.unlink(missing_ok=True)
            fcntl.flock(lock,fcntl.LOCK_UN)


def _save_palette(colors):
    _mutate_palette(lambda _previous:colors)


def _remember_color(color):
    color=_valid_color(color)
    if color:_mutate_palette(lambda colors:[color,*[c for c in colors if c!=color]])


def askcolor(color=None, parent=None, **kwargs):
    """Compact in-app color picker with RGB controls and screen sampling."""
    window=tk.Toplevel(parent);window.title('选择颜色')
    window.resizable(False,False);apply_appearance(window,'深色')
    if parent is not None:
        window.transient(parent)
    colors=PALETTES['深色'];value=tk.StringVar(value=_valid_color(color) or '#ffffff');result=[None]
    try:initial_rgb=[int(value.get()[i:i+2],16) for i in (1,3,5)]
    except (ValueError,IndexError):initial_rgb=[255,255,255]
    rgb_vars=[tk.IntVar(value=component) for component in initial_rgb]
    swatch=tk.Frame(window,height=52,background=value.get(),highlightthickness=1,
                    highlightbackground=colors['border']);swatch.pack(fill='x',padx=16,pady=(14,10))
    entry_row=ttk.Frame(window);entry_row.pack(fill='x',padx=16)
    ttk.Label(entry_row,text='HEX').pack(side='left',padx=(0,8))
    hex_entry=ttk.Entry(entry_row,textvariable=value,width=18);hex_entry.pack(side='left',fill='x',expand=True)
    ttk.Label(window,text='RGB 色彩通道',foreground=colors['muted']).pack(anchor='w',padx=16,pady=(12,2))
    rgb_panel=ttk.Frame(window);rgb_panel.pack(fill='x',padx=16)
    channels=[]
    for index,(label,var) in enumerate(zip(('R','G','B'),rgb_vars)):
        ttk.Label(rgb_panel,text=label,width=2).grid(row=index,column=0,sticky='w',pady=2)
        scale=ttk.Scale(rgb_panel,from_=0,to=255,variable=var,style='Horizontal.TScale')
        scale.grid(row=index,column=1,sticky='ew',padx=6,pady=2);bind_scale_wheel(scale,step=1)
        number=ttk.Label(rgb_panel,textvariable=var,width=4,anchor='e')
        number.grid(row=index,column=2,sticky='e')
        channels.append(scale)
    rgb_panel.columnconfigure(1,weight=1)
    palette_panel=ttk.Frame(window)
    palette_label=ttk.Label(palette_panel,text='常用色（右键色块可删除）',foreground=colors['muted'])
    palette_label.pack(anchor='w',pady=(0,4))
    palette_row=ttk.Frame(palette_panel);palette_row.pack(fill='x')
    def refresh_palette():
        for child in palette_row.winfo_children():child.destroy()
        saved=_read_palette()
        choices=saved or ['#ffffff','#cfd2d6','#80858b','#303236','#101112',
                           '#b8d7d2','#68a9a2','#d8b66b','#d87575','#917dcc']
        for index,chosen in enumerate(choices):
            chip=tk.Canvas(palette_row,width=26,height=22,background=chosen,
                           relief='flat',bd=0,highlightthickness=1,
                           highlightbackground=colors['border'],cursor='hand2',takefocus=True)
            chip.bind('<Button-1>',lambda e,c=chosen:update(c))
            chip.bind('<Return>',lambda e,c=chosen:update(c))
            chip.grid(row=index//8,column=index%8,padx=2,pady=2)
            chip.bind('<Button-3>',lambda e,c=chosen:remove_color(c))
            chip.bind('<Button-2>', lambda e, c=chosen: remove_color(c))
            chip.bind('<Control-Button-1>', lambda e, c=chosen: remove_color(c))

    def remember(chosen):
        if not chosen:return
        _remember_color(chosen);refresh_palette()
    def remove_color(chosen):
        try:_mutate_palette(lambda colors:[c for c in colors if c!=chosen]);refresh_palette()
        except OSError as exc:messagebox.showerror('无法保存色板',str(exc),parent=window)
    def update(chosen):
        if not isinstance(chosen,str) or len(chosen)!=7 or not chosen.startswith('#'):
            return
        try:rgb=[int(chosen[i:i+2],16) for i in (1,3,5)]
        except ValueError:return
        value.set(chosen.lower())
        for var,component in zip(rgb_vars,rgb):var.set(component)
        value.set(chosen.lower())
        swatch.configure(background=chosen);window.deiconify();window.lift()
        try:window.grab_set()
        except tk.TclError:pass
    def update_from_rgb(*_):
        chosen='#'+''.join(f'{max(0,min(255,int(var.get()))):02x}' for var in rgb_vars)
        value.set(chosen);swatch.configure(background=chosen)
    for var in rgb_vars:var.trace_add('write',update_from_rgb)
    def update_from_hex(_event=None):
        update(value.get())
    palette_visible = [False]
    def fit_dialog():
        window.update_idletasks()
        width=max(340,window.winfo_reqwidth());height=window.winfo_reqheight()
        x=max(0,min(window.winfo_x(),window.winfo_screenwidth()-width))
        y=max(0,min(window.winfo_y(),window.winfo_screenheight()-height))
        window.geometry(f'{width}x{height}+{x}+{y}')
    def palette():
        if palette_visible[0]:
            palette_panel.pack_forget()
            palette_visible[0]=False
        else:
            refresh_palette()
            palette_panel.pack(before=row,padx=14,pady=(10,0),fill='x')
            palette_visible[0]=True
        palette_button.configure(text='收起色板' if palette_visible[0] else '调色板')
        fit_dialog()
    def sample():
        # Release the Tk modal grab while the native macOS sampler is active;
        # otherwise the hidden dialog can intercept input intended for it.
        try:window.grab_release()
        except tk.TclError:pass
        window.withdraw()
        def restore():
            try:window.deiconify();window.lift();window.grab_set()
            except tk.TclError:pass
        pick_screen_color(parent,update,on_cancel=restore)
    def confirm():
        try:
            chosen=_valid_color(value.get())
            if chosen is None:raise ValueError('请输入六位 HEX 颜色，例如 #123abc。')
            rgb=window.winfo_rgb(chosen);_remember_color(chosen)
            result[0]=(tuple(v//257 for v in rgb),chosen);window.destroy()
        except (tk.TclError,OSError,ValueError) as exc:
            messagebox.showerror('无法确认颜色',str(exc),parent=window)
    update(value.get());refresh_palette()
    hex_entry.bind('<Return>',update_from_hex);hex_entry.bind('<FocusOut>',update_from_hex)
    row=ttk.Frame(window);row.pack(padx=12,pady=12)
    for label,command in [('调色板',palette),('吸管',sample),('确定',confirm),('取消',window.destroy)]:
        button=ttk.Button(row,text=label,command=command)
        button.pack(side='left',padx=3)
        if label=='调色板':palette_button=button
    window.update_idletasks()
    width=max(340,window.winfo_reqwidth());height=window.winfo_reqheight()
    if parent is not None and parent.winfo_exists():
        x=parent.winfo_rootx()+(parent.winfo_width()-width)//2
        y=parent.winfo_rooty()+(parent.winfo_height()-height)//2
    else:
        x=(window.winfo_screenwidth()-width)//2;y=(window.winfo_screenheight()-height)//2
    window.geometry(f'{width}x{height}+{max(0,x)}+{max(0,y)}')
    if kwargs.get('on_open'):kwargs['on_open'](window)
    window.grab_set()
    window.wait_window();return result[0] or (None,None)


def pixel_color(image,x,y):
    x=max(0,min(image.width-1,int(x)));y=max(0,min(image.height-1,int(y)))
    red,green,blue=image.convert('RGB').getpixel((x,y))
    return f'#{red:02x}{green:02x}{blue:02x}'


_mac_samplers = {}


def _pick_macos_screen_color(parent, on_pick, on_cancel=None):
    # NSColorSampler handles Retina scaling and multiple displays natively.
    from AppKit import NSColorSampler, NSColorSpace
    sampler = NSColorSampler.alloc().init()
    token = id(sampler)
    _mac_samplers[token] = sampler
    result = {"done": False, "color": None}

    def selected(color):
        if color is not None:
            rgb = color.colorUsingColorSpace_(NSColorSpace.deviceRGBColorSpace())
            if rgb is not None:
                parts = [rgb.redComponent(), rgb.greenComponent(), rgb.blueComponent()]
                result["color"] = "#" + "".join(f"{max(0,min(255,round(value*255))):02x}" for value in parts)
        result["done"] = True

    def deliver():
        if not result["done"]:
            try:
                parent.after(30, deliver)
            except tk.TclError:
                _mac_samplers.pop(token, None)
            return
        _mac_samplers.pop(token, None)
        if result["color"]:
            _remember_color(result["color"])
            on_pick(result["color"])
        elif on_cancel:
            on_cancel()

    parent.after(30, deliver)
    sampler.showSamplerWithSelectionHandler_(selected)


def pick_screen_color(parent,on_pick,on_cancel=None):
    try:
        _pick_macos_screen_color(parent, on_pick, on_cancel)
    except Exception as exc:
        if on_cancel:
            on_cancel()
        messagebox.showerror('无法取色', str(exc), parent=parent)
    return
