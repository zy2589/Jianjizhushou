import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'caption65-'));process.env.CLIPASSIST_SUPPORT_ROOT=root;
test('existing custom presets default to 65 while keeping their identity, colors and layout',async()=>{
 const {customCaptionPresets}=await import('../core/editor_runtime/src/media/ass.mjs');
 fs.writeFileSync(path.join(root,'caption-presets.json'),JSON.stringify([{id:'user-one',name:'我的样式',style:{fontSize:70,fontFamily:'Helvetica',color:'#ff0000',captionLines:1}}]));
 const p=customCaptionPresets()[0];assert.equal(p.id,'user-one');assert.equal(p.name,'我的样式');assert.equal(p.style.fontSize,65);assert.equal(p.style.color,'#ff0000');assert.equal(p.style.captionLines,1);
});
test('all seeded subtitle presets have 65 point defaults',()=>{
 const presets=JSON.parse(fs.readFileSync(new URL('../core/editor_runtime/src/assets/default-caption-presets.json',import.meta.url)));
 const list=Array.isArray(presets)?presets:presets.presets;assert.ok(list.length);assert.ok(list.every(p=>p.style.fontSize===65));
});
test('recognition settings can be resolved per task without overwriting global preferences',async()=>{
 const {loadSpeechSettings,saveSpeechSettings}=await import('../core/editor_runtime/src/whisper.mjs');
 saveSpeechSettings({engine:'deepgram',speechLanguage:'en',localModel:'turbo-q5'});
 const ht=loadSpeechSettings({engine:'local',speechLanguage:'ht',localModel:'large-v3-q5'});
 assert.equal(ht.engine,'local');assert.equal(ht.speechLanguage,'ht');assert.equal(ht.localModel,'large-v3-q5');
 assert.equal(loadSpeechSettings().engine,'deepgram');assert.equal(loadSpeechSettings().speechLanguage,'en');
});
test.after(()=>fs.rmSync(root,{recursive:true,force:true}));
