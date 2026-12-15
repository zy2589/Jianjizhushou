import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {projectCreationLanguage,defaultProjectSpeechSettings,projectSpeechSettings} from '../core/editor_runtime/src/project-speech-policy.mjs';
const layoutCode=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/00-layout-defaults.js',import.meta.url),'utf8');
const context=vm.createContext({localStorage:{getItem(){return null},removeItem(){}}});vm.runInContext(layoutCode,context);
const resolve=(w,h,layout)=>context.resolveWorkspaceLayout(w,h,layout);
test('both vertical boundaries share one value after resize and legacy layout restoration',()=>{
 for(const [w,h] of [[320,480],[1024,768],[1440,900],[1982,1082],[2560,1440]])for(const saved of [{},{side:510,trackLabel:400,resized:{side:true,trackLabel:true}},{trackLabel:350,resized:{trackLabel:true}},{side:390,resized:{side:true}}]) {
  const layout=resolve(w,h,saved);assert.equal(layout.side,layout.trackLabel);
 }
});
test('default sidebar remains compact on both ordinary and large displays',()=>{
 for(const width of [1200,1600,1982,2560,3840]){const layout=resolve(width,980,{});assert.equal(layout.side,275);assert.equal(layout.trackLabel,275);}
});
test('dragging the lower boundary uses the same resize source as the upper one',()=>{
 const source=fs.readFileSync(new URL('../core/editor_runtime/src/ui/scripts/03-layout-panels.js',import.meta.url),'utf8');
 assert.ok(source.includes('if (kind === "trackLabel") kind = "side";'));
 const css=fs.readFileSync(new URL('../core/editor_runtime/src/ui/styles/06-timeline-davinci.css',import.meta.url),'utf8');
 assert.equal((css.match(/grid-template-columns: var\(--side\) 5px/g)||[]).length,2);
 const html=fs.readFileSync(new URL('../core/editor_runtime/src/ui/html/01-body-prefix.html',import.meta.url),'utf8');
 assert.ok(!html.includes('max(275px, var(--track-label-width))'));
});
test('project default engine depends on creation language and uses multilingual Whisper for Haitian',()=>{
 for(const language of ['en','fr','ht']) {
  const settings=defaultProjectSpeechSettings(language,{platform:'darwin',memoryBytes:32*1024**3});
  assert.equal(settings.engine,language==='ht'?'local':'deepgram');assert.equal(settings.speechLanguage,language);
  assert.equal(settings.localModel,'large-v3-q5');
 }
 assert.equal(projectCreationLanguage({creationLanguage:'ht',manuscriptLanguage:'en'}),'ht');
 assert.equal(projectSpeechSettings({creationLanguage:'fr',projectSpeechSettings:{engine:'groq',speechLanguage:'fr'}}).engine,'groq');
});
test('create/reset preserve the original language regardless of script preservation or manual engine choice',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'clipassistant-defaults-'));process.env.CLIPASSIST_SUPPORT_ROOT=root;
 try {
  const {createProject,resetProject,saveProjectSnapshot}=await import('../core/editor_runtime/src/project-store.mjs');
  for(const language of ['ht','en','fr'])for(const preserveScript of [false,true]) {
   const project=createProject({name:'QA '+language,data:{manuscriptLanguage:language,script:'Reference'}});
   assert.equal(project.data.creationLanguage,language);assert.equal(project.data.projectSpeechSettings.engine,language==='ht'?'local':'deepgram');
   saveProjectSnapshot({projectId:project.id,projectName:project.name,data:{...project.data,manuscriptLanguage:'en',projectSpeechSettings:{engine:'groq',speechLanguage:'en'}}});
   const reset=resetProject(project.id,{preserveScript});assert.equal(reset.data.creationLanguage,language);assert.equal(reset.data.manuscriptLanguage,language);
   assert.equal(reset.data.projectSpeechSettings.engine,language==='ht'?'local':'deepgram');assert.equal(reset.data.projectSpeechSettings.speechLanguage,language);
   assert.equal(reset.data.script,preserveScript?'Reference':undefined);
  }
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
