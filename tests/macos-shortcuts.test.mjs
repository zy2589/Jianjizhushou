import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/19-fonts-shortcuts-dragdrop.js',import.meta.url),'utf8');
const code=source.slice(source.indexOf('      function handleEditorShortcut('),source.indexOf('      window.addEventListener("keydown", handleEditorShortcut'));
function run(event,typing=false){
 let prevented=false;
 const context=vm.createContext({navigator:{platform:'MacIntel'},state:{editorActive:true},document:{activeElement:{}},isTypingField:()=>typing,mediaOperationBusy:true});
 vm.runInContext(code,context);context.handleEditorShortcut({target:{},code:'KeyV',key:'v',preventDefault(){prevented=true;},...event});return prevented;
}
test('native text paste and undo remain available during media operations',()=>{
 for(const code of ['KeyV','KeyZ','KeyA','Backspace'])assert.equal(run({code,metaKey:true},true),false);
});
test('Mac command-copy stays available but conflicting timeline shortcuts are blocked',()=>{
 assert.equal(run({code:'KeyC',metaKey:true}),false);
 assert.equal(run({code:'KeyB'}),true);
 assert.equal(run({code:'KeyC',ctrlKey:true}),true);
});
test('Mac Control-click opens context menus without starting a clip drag',()=>{
 const gestures=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/18-timeline-gestures-commands.js',import.meta.url),'utf8');
 const context=vm.createContext({navigator:{platform:'MacIntel'}});
 vm.runInContext(gestures.slice(0,gestures.indexOf('function scaleTimelineClipGeometry(')),context);
 assert.equal(context.isNativeContextClick({button:0,ctrlKey:true}),true);
 assert.equal(context.isNativeContextClick({button:0,metaKey:true}),false);
 assert.equal(context.isNativeContextClick({button:2}),true);
 context.navigator.platform='Win32';assert.equal(context.isNativeContextClick({button:0,ctrlKey:true}),false);
});

function clipboardEditor({value='You’ve sinned',start=0,end=6,read=async()=> 'Psalm 6:6'}={}){
 let writes=[],events=[],warnings=[];
 const target={value,selectionStart:start,selectionEnd:end,isConnected:true,type:'textarea',setRangeText(text,a,b){this.value=this.value.slice(0,a)+text+this.value.slice(b);this.selectionStart=this.selectionEnd=a+text.length;},dispatchEvent(event){events.push(event.type);}};
 const ctx=vm.createContext({nativeCall:async(method,text)=>{assert.equal(method,'writeClipboard');writes.push(text);},window:{native:{readClipboard:read}},unwrap:v=>v,Event:class{constructor(type){this.type=type;}},toast:s=>warnings.push(s)});
 vm.runInContext(source.slice(source.indexOf('      async function editTextClipboard('),source.indexOf('      function handleEditorShortcut(')),ctx);
 return {target,ctx,writes,events,warnings};
}
test('Mac editor copy, cut and paste preserve Unicode and dispatch the state update',async()=>{
 const s=clipboardEditor();await s.ctx.editTextClipboard(s.target,'KeyC');assert.deepEqual(s.writes,['You’ve']);assert.equal(s.target.value,'You’ve sinned');
 await s.ctx.editTextClipboard(s.target,'KeyX');assert.equal(s.target.value,' sinned');assert.deepEqual(s.events,['input']);
 await s.ctx.editTextClipboard(s.target,'KeyV');assert.equal(s.target.value,'Psalm 6:6 sinned');assert.deepEqual(s.events,['input','input']);
});
test('delayed clipboard replies do not replace text after the user moves the selection',async()=>{
 let resolve;const s=clipboardEditor({read:()=>new Promise(r=>resolve=r)});
 const pending=s.ctx.editTextClipboard(s.target,'KeyV');s.target.selectionStart=3;resolve('wrong place');await pending;
 assert.equal(s.target.value,'You’ve sinned');assert.equal(s.warnings.length,1);assert.equal(s.events.length,0);
});
