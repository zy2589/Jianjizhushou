import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {MediaTaskScheduler} from '../core/editor_runtime/src/media-task-scheduler.mjs';
import {mediaFingerprint} from '../core/editor_runtime/src/media-identity.mjs';
import {searchRelinkFolder} from '../core/editor_runtime/src/relink-search.mjs';
import {proxyRecommended} from '../core/editor_runtime/src/media/preview-proxy.mjs';
import {needsWhisperRefinement} from '../core/editor_runtime/src/whisper-audio-review.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
test('playback suspends background work and foreground requests run first',async()=>{
 const s=new MediaTaskScheduler();let finishBackground,paused=0,resumed=0;
 const bg=s.schedule(register=>{register({pause:()=>paused++,resume:()=>resumed++});return new Promise(r=>finishBackground=r);},{background:true});await tick();
 s.activity(true);assert.equal(paused,1);
 assert.equal(await s.schedule(()=>42),42);await tick();assert.equal(resumed,0);
 s.activity(false);assert.equal(resumed,1);finishBackground();await bg;s.shutdown();
});
test('queued background work can be cancelled without launching',async()=>{
 const s=new MediaTaskScheduler(),controller=new AbortController();s.activity(true);let ran=false;
 const p=s.schedule(()=>{ran=true;},{background:true,signal:controller.signal});controller.abort();await assert.rejects(p,{name:'AbortError'});assert.equal(ran,false);s.activity(false);s.shutdown();
});
test('one failed job does not block following requests',async()=>{
 const s=new MediaTaskScheduler();await assert.rejects(s.schedule(()=>{throw Error('failed');}));assert.equal(await s.schedule(()=>7),7);s.shutdown();
});
test('native export processes hold background work until exit',async()=>{
 const s=new MediaTaskScheduler(),child=new EventEmitter();child.kill=()=>{};
 s.trackExternal(child);let ran=false;
 const job=s.schedule(()=>{ran=true;return 9;},{background:true});await tick();assert.equal(ran,false);
 child.emit('close',0);assert.equal(await job,9);assert.equal(s.status().exportsRunning,0);s.shutdown();
});
test('fingerprint relinks renamed media and rejects same-size unrelated content',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'clip-relink-'));
 try{
  const file=path.join(dir,'renamed.mp4'),other=path.join(dir,'old.mp4');await fs.writeFile(file,'original content');await fs.writeFile(other,'different bytes!');
  const identity={name:'old.mp4',size:16,fingerprint:await mediaFingerprint(file)};
  const [result]=await searchRelinkFolder(dir,[{path:'/missing/old.mp4',sourceIdentity:identity}]);
  assert.equal(result.status,'matched');assert.equal(result.path,file);assert.equal(result.matchMethod,'content-fingerprint');
  await fs.copyFile(file,path.join(dir,'duplicate.mp4'));
  assert.equal((await searchRelinkFolder(dir,[{sourceIdentity:identity}]))[0].status,'ambiguous');
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('proxy policy targets expensive codecs and high resolution',()=>{
 assert.equal(proxyRecommended({width:1920,height:1080,videoCodec:'h264'}),true);
 assert.equal(proxyRecommended({width:640,height:360,videoCodec:'hevc'}),true);
 assert.equal(proxyRecommended({width:640,height:360,videoCodec:'h264'}),false);
});
test('Whisper refines short, missing and conflicting candidates',()=>{
 assert.equal(needsWhisperRefinement({expectedText:'God loves all the people'},'God loves all the people.'),false);
 assert.equal(needsWhisperRefinement({expectedText:'God loves all the people'},'God hates the people'),true);
 assert.equal(needsWhisperRefinement({type:'missing',expectedText:'God loves all the people'},'God loves all the people'),true);
 assert.equal(needsWhisperRefinement({expectedText:'God'},'God'),true);
});

test('cache maintenance preserves project-referenced proxies and denoised audio',async()=>{
 const {scanSafeCache,cleanSafeCache}=await import('../core/editor_runtime/src/cache-maintenance.mjs');
 const root=await fs.mkdtemp(path.join(path.resolve('.build/localmac'),'cache-protection-'));
 try{
  const proxy=path.join(root,'previews/proxies','a'.repeat(64)+'.mp4'),unused=path.join(root,'previews/proxies','b'.repeat(64)+'.mp4'),audio=path.join(root,'previews/denoise','c'.repeat(64)+'.m4a');
  for(const file of [proxy,unused,audio]){await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,'test-only data');const old=new Date(Date.now()-2*86400000);await fs.utimes(file,old,old);}
  const project=path.join(root,'projects','test','project.json');await fs.mkdir(path.dirname(project),{recursive:true});await fs.writeFile(project,JSON.stringify({data:{video:{proxyPath:proxy},denoisedAudio:{path:audio}}}));
  const scan=await scanSafeCache(root);assert.equal(scan.categories.caches.count,1);
  const cleaned=await cleanSafeCache(root,scan.token);assert.equal(cleaned.removed,1);
  assert.ok(await fs.stat(proxy));assert.ok(await fs.stat(audio));await assert.rejects(fs.stat(unused),{code:'ENOENT'});
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
