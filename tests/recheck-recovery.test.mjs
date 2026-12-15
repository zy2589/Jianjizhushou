import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {MediaTaskScheduler} from '../core/editor_runtime/src/media-task-scheduler.mjs';
import {prepareExportDestination,commitExportDestination} from '../core/editor_runtime/src/media/export-destination.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
test('mixed task failures and cancellations leave the queue usable',async()=>{
 const scheduler=new MediaTaskScheduler();let active=0,peak=0,started=0;
 const jobs=Array.from({length:80},(_,i)=>{
  const controller=new AbortController();const pending=scheduler.schedule(async()=>{started++;peak=Math.max(peak,++active);try{await tick();if(i%7===0)throw Error('injected failure');return i;}finally{active--; }},{signal:controller.signal});
  if(i%5===0)controller.abort();return pending;
 });
 const results=await Promise.allSettled(jobs);assert.ok(results.some(x=>x.status==='rejected'));assert.ok(results.some(x=>x.status==='fulfilled'));await tick();assert.equal(peak,1);assert.ok(started<80);assert.equal(scheduler.status().queued,0);assert.equal(await scheduler.schedule(()=>42),42);scheduler.shutdown();
});
test('export commit failure preserves rendered temporary output and a later retry succeeds',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'export-retry-')),rename=fs.renameSync;
 try{const source=path.join(root,'source.mp4');fs.writeFileSync(source,'source');const destination=prepareExportDestination(path.join(root,'out.mp4'),source);fs.writeFileSync(destination.temporary,'finished');
 fs.renameSync=()=>{throw Object.assign(Error('injected busy'),{code:'EBUSY'});};assert.throws(()=>commitExportDestination(destination),/成片保留/);assert.equal(fs.readFileSync(destination.temporary,'utf8'),'finished');assert.equal(fs.readFileSync(source,'utf8'),'source');fs.renameSync=rename;commitExportDestination(destination);assert.equal(fs.readFileSync(destination.output,'utf8'),'finished');assert.equal(fs.existsSync(destination.temporary),false);
 }finally{fs.renameSync=rename;fs.rmSync(root,{recursive:true,force:true});}
});
test('failed reset restores original media paths and a later reset still works',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'reset-recovery-')),previous=process.env.CLIPASSIST_SUPPORT_ROOT;process.env.CLIPASSIST_SUPPORT_ROOT=root;const rename=fs.renameSync;
 try{const {createProject,saveProjectSnapshot,resetProject,loadProject}=await import('../core/editor_runtime/src/project-store.mjs');const project=createProject({name:'海地语恢复测试',data:{creationLanguage:'ht',manuscriptLanguage:'ht',script:'Lè Jezi retounen'}});
 const media=path.join(root,'projects',project.id,'media');fs.mkdirSync(media,{recursive:true});const original=path.join(media,'original.mp4');fs.writeFileSync(original,'original media');saveProjectSnapshot({projectId:project.id,data:{...project.data,video:{path:original}}});
 fs.renameSync=(from,to)=>{if(String(to).endsWith('/project.json'))throw Object.assign(Error('injected reset commit failure'),{code:'EACCES'});return rename(from,to);};assert.throws(()=>resetProject(project.id,{preserveScript:true}),/injected reset commit failure/);fs.renameSync=rename;
 assert.equal(loadProject(project.id).data.video.path,original);assert.equal(fs.readFileSync(original,'utf8'),'original media');
 const reset=resetProject(project.id,{preserveScript:true});assert.equal(reset.data.creationLanguage,'ht');assert.equal(reset.data.manuscriptLanguage,'ht');assert.equal(reset.data.projectSpeechSettings.engine,'local');assert.equal(reset.data.script,'Lè Jezi retounen');
 }finally{fs.renameSync=rename;if(previous===undefined)delete process.env.CLIPASSIST_SUPPORT_ROOT;else process.env.CLIPASSIST_SUPPORT_ROOT=previous;fs.rmSync(root,{recursive:true,force:true});}
});
