import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const code=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/14-ai-settings-models.js',import.meta.url),'utf8');
function harness(settings={}) {
 const elements=new Map(), messages=[];
 const $=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:'',innerHTML:'',style:{},replaceChildren(...items){this.options=items;},appendChild(item){this.options.push(item);}});return elements.get(id);};
 $('reviewProvider').value=settings.provider||'whisper-local';
 const context=vm.createContext({$,state:{editorActive:true,manuscriptLanguage:'ht'},speechLanguageCatalog:[],Option:function(text,value){this.text=text;this.value=value;},document:{createElement:()=>({})},window:{native:{saveReviewSettings:async()=>({}),refreshGeminiModels:async()=>settings,modelStatus:async()=>({speechLanguage:'en',speechLanguages:[{id:'ht',label:'海地克里奥尔语'}],localModels:[]})}},unwrap:x=>x,escapeHtml:String,toast:x=>messages.push(x),console});
 vm.runInContext(code,context);
 return {context,$,messages};
}
test('project language survives an unloaded catalog and is shown by dictation settings',()=>{
 const {context,$}=harness();vm.runInContext('renderManuscriptLanguageOptions()',context);
 assert.equal($('manuscriptLanguage').value,'ht');
 assert.ok($('manuscriptLanguage').options.some(item=>item.value==='ht'));
});
for(const provider of ['whisper-local','apple-local'])test(`${provider} local refresh reports readiness instead of cloud failure`,async()=>{
 const {context,$,messages}=harness({provider,modelSource:'local',models:[],localWhisperStatus:{available:true,reason:'已就绪'},appleLocalStatus:{available:true}});
 await vm.runInContext('refreshGeminiModels()',context);
 assert.deepEqual(messages,['本地组件和模型已就绪']);
 assert.equal($('refreshGeminiModels').textContent,'检查本地组件');
 assert.ok(!messages.some(item=>item.includes('拉取失败')));
});
test('missing selected local model remains actionable instead of success',async()=>{
 const reason='所选模型尚未安装完整';const {context,messages}=harness({provider:'whisper-local',modelSource:'local',models:[],localWhisperStatus:{available:false,reason}});
 await vm.runInContext('refreshGeminiModels()',context);assert.deepEqual(messages,[reason]);
});
