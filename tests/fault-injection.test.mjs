import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {MediaTaskScheduler} from '../core/editor_runtime/src/media-task-scheduler.mjs';
import {prepareExportDestination} from '../core/editor_runtime/src/media/export-destination.mjs';
import {sendRpcJson,failRpcJson} from '../core/editor_runtime/src/rpc-response.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
test('shutdown cancels queued media work and never starts it after an export exits',async()=>{
 const scheduler=new MediaTaskScheduler(),child=new EventEmitter();child.kill=()=>{};scheduler.trackExternal(child);
 let ran=false;const pending=scheduler.schedule(()=>{ran=true;return 'unexpected';});
 const outcome=pending.then(()=> 'resolved',error=>error.name);
 scheduler.shutdown();child.emit('close',0);await tick();
 assert.equal(await outcome,'AbortError');assert.equal(ran,false);assert.equal(scheduler.status().queued,0);
 await assert.rejects(scheduler.schedule(()=>1),{name:'AbortError'});
});
test('export cannot overwrite source through a symlinked parent folder',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'export-alias-'));
 try{fs.mkdirSync(path.join(root,'real'));const source=path.join(root,'real/source.mp4');fs.writeFileSync(source,'original');fs.symlinkSync(path.join(root,'real'),path.join(root,'alias'),'dir');
 assert.throws(()=>prepareExportDestination(path.join(root,'alias/source.mp4'),source),/原素材/);assert.equal(fs.readFileSync(source,'utf8'),'original');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('an RPC client disconnect under backpressure rejects and removes response listeners',async()=>{
 const response=new EventEmitter();response.writeHead=()=>{};response.write=()=>false;response.end=()=>{throw Error('must not finish disconnected response');};
 const sending=sendRpcJson(response,{captions:['text']});response.destroyed=true;response.emit('close');await assert.rejects(sending,/disconnected/);
 for(const event of ['drain','close','error'])assert.equal(response.listenerCount(event),0);
 response.destroy=()=>{throw Error('already disconnected');};failRpcJson(response,Error('failure'));
});
test('a failed project commit preserves the original and removes the partial temporary file',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'project-commit-fault-')),previous=process.env.CLIPASSIST_SUPPORT_ROOT;process.env.CLIPASSIST_SUPPORT_ROOT=root;
 const rename=fs.renameSync;
 try{
 const {createProject,saveProjectSnapshot,loadProject}=await import('../core/editor_runtime/src/project-store.mjs');
 const project=createProject({name:'fault test',data:{script:'original'}});
 fs.renameSync=(from,to)=>{if(String(to).endsWith('/project.json'))throw Object.assign(Error('injected commit failure'),{code:'EACCES'});return rename(from,to);};
 assert.throws(()=>saveProjectSnapshot({projectId:project.id,data:{script:'new'}}),/injected commit failure/);
 assert.equal(loadProject(project.id).data.script,'original');
 assert.equal(fs.readdirSync(path.join(root,'projects',project.id)).filter(x=>/^\.project-.*\.tmp$/.test(x)).length,0);
 }finally{fs.renameSync=rename;if(previous===undefined)delete process.env.CLIPASSIST_SUPPORT_ROOT;else process.env.CLIPASSIST_SUPPORT_ROOT=previous;fs.rmSync(root,{recursive:true,force:true});}
});
test('shutdown between admission and worker start does not spawn the media task',async()=>{
 const scheduler=new MediaTaskScheduler();let ran=false;const pending=scheduler.schedule(()=>{ran=true;});
 const outcome=assert.rejects(pending,{name:'AbortError'});scheduler.shutdown();await outcome;await tick();assert.equal(ran,false);assert.equal(scheduler.status().foregroundRunning,false);
});
test('shutdown cancels an active worker once and cannot admit new background work',async()=>{
 const scheduler=new MediaTaskScheduler();let cancelled=0,finish;
 const pending=scheduler.schedule(register=>{register({cancel(){cancelled++;finish();}});return new Promise(r=>finish=r);});
 const outcome=assert.rejects(pending,{name:'AbortError'});await tick();scheduler.shutdown();scheduler.shutdown();await outcome;await tick();assert.equal(cancelled,1);
 await assert.rejects(scheduler.schedule(()=>1,{background:true}),{name:'AbortError'});assert.equal(scheduler.status().queued,0);
});
test('ordinary export names work while hard links to the source are rejected',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'export-links-'));
 try{const source=path.join(root,'source.mp4'),alias=path.join(root,'hardlink.mp4');fs.writeFileSync(source,'original');fs.linkSync(source,alias);assert.throws(()=>prepareExportDestination(alias,source),/原素材/);
 const destination=prepareExportDestination(path.join(root,'edited.mp4'),source);assert.equal(destination.output,path.join(root,'edited.mp4'));assert.equal(fs.existsSync(destination.temporary),false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('partial disk-full writes leave the last valid project readable without a temporary fragment',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'project-disk-full-')),previous=process.env.CLIPASSIST_SUPPORT_ROOT;process.env.CLIPASSIST_SUPPORT_ROOT=root;
 const write=fs.writeFileSync;
 try{
 const {createProject,saveProjectSnapshot,loadProject}=await import('../core/editor_runtime/src/project-store.mjs');
 const project=createProject({name:'disk full',data:{script:'original'}});saveProjectSnapshot({projectId:project.id,data:{script:'last valid'}});
 fs.writeFileSync=(file,data,...args)=>{if(typeof file==='number'){write(file,String(data).slice(0,10),...args);throw Object.assign(Error('injected disk full'),{code:'ENOSPC'});}return write(file,data,...args);};
 assert.throws(()=>saveProjectSnapshot({projectId:project.id,data:{script:'partial failure'}}),{code:'ENOSPC'});fs.writeFileSync=write;
 assert.equal(loadProject(project.id).data.script,'last valid');assert.equal(fs.readdirSync(path.join(root,'projects',project.id)).filter(x=>/^\.project-.*\.tmp$/.test(x)).length,0);
 }finally{fs.writeFileSync=write;if(previous===undefined)delete process.env.CLIPASSIST_SUPPORT_ROOT;else process.env.CLIPASSIST_SUPPORT_ROOT=previous;fs.rmSync(root,{recursive:true,force:true});}
});
test('RPC backpressure resumes without retaining listeners after drain',async()=>{
 const response=new EventEmitter();let writes=0,ended=false;response.writeHead=()=>{};response.write=()=>++writes>1;response.end=()=>{ended=true;};
 const sending=sendRpcJson(response,{value:'valid'});response.emit('drain');await sending;assert.equal(ended,true);assert.equal(response.listenerCount('close'),0);assert.equal(response.listenerCount('drain'),0);
});
test('backend exit closes admission before closing sockets and runs shutdown only once',async()=>{
 const {default:vm}=await import('node:vm'),text=fs.readFileSync(new URL('../core/editor_runtime/src/main.mjs',import.meta.url),'utf8');
 const events=[],code=text.slice(text.indexOf('let quitting = false;'),text.indexOf('process.on("SIGINT"'));
 const context=vm.createContext({mediaTaskScheduler:{shutdown:()=>events.push('scheduler')},assetServer:{closeAllConnections:()=>events.push('connections'),close:()=>events.push('server')},setTimeout:()=>events.push('exit-timer')});vm.runInContext(code,context);context.requestExit();context.requestExit();assert.deepEqual(events,['scheduler','connections','server','exit-timer']);
});
