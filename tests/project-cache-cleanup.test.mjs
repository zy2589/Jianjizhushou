import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {cleanDeletedProjectCaches} from '../core/editor_runtime/src/project-cache-cleanup.mjs';
import {recordGeneratedCache} from '../core/editor_runtime/src/generated-cache-index.mjs';
const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
function fixture(t){const sandbox=fs.mkdtempSync(path.join(os.tmpdir(),'clip-cache-test-')),root=path.join(sandbox,'data'),directory=path.join(root,'deleted-projects',id+'-1797240000000');fs.mkdirSync(directory,{recursive:true});fs.mkdirSync(path.join(root,'projects'),{recursive:true});t.after(()=>fs.rmSync(sandbox,{recursive:true,force:true}));const write=(name,data='cache')=>{const p=path.isAbsolute(name)?name:path.join(root,name);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,data);return p;};const project=(data)=>write(path.join(directory,'project.json'),JSON.stringify({data}));return{sandbox,root,directory,write,project};}
test('project deletion removes all referenced cache fields and indexed artifacts, while retaining shared files and originals',async t=>{
 const f=fixture(t),original=f.write(path.join(f.sandbox,'original.mov')),proxy=f.write('previews/proxies/p.mp4'),denoise=f.write('previews/denoise/a.m4a'),shared=f.write('previews/waveforms/s.json'),transcript=f.write('transcript-cache/t.json'),history=f.write('temp/history.flac'),unrelated=f.write('temp/other.wav');
 f.project({video:{path:original,proxyPath:proxy},denoisedAudio:{path:denoise},waveformPath:shared});f.write(path.join(f.directory,'autosave-history/autosave-1797240000000.json'),JSON.stringify({data:{audio:{path:history}}}));
 f.write('projects/'+other+'/project.json',JSON.stringify({data:{waveformPath:shared,video:{path:'/other-source.mov'}}}));recordGeneratedCache(f.root,transcript,[original]);
 const result=await cleanDeletedProjectCaches({...f,projectId:id});assert.equal(result.removed,4);assert.ok(result.shared>=1);
 for(const file of [proxy,denoise,transcript,history])assert.ok(!fs.existsSync(file),file);
 for(const file of [shared,original,unrelated])assert.ok(fs.existsSync(file),file);
});
test('the last deleted project removes recent legacy public caches as well as project caches',async t=>{
 const f=fixture(t),original=f.write(path.join(f.sandbox,'source.mov')),legacy=f.write('transcript-cache/legacy.json'),waveform=f.write('previews/waveforms/legacy.json');f.project({video:{path:original}});
 const result=await cleanDeletedProjectCaches({...f,projectId:id});assert.equal(result.removed,2);assert.ok(!fs.existsSync(legacy));assert.ok(!fs.existsSync(waveform));assert.ok(fs.existsSync(original));
});
test('same source used by another project retains indexed recognition caches',async t=>{
 const f=fixture(t),original=f.write(path.join(f.sandbox,'source.mov')),cached=f.write('transcript-cache/shared.json');f.project({video:{path:original}});recordGeneratedCache(f.root,cached,[original]);f.write('projects/'+other+'/project.json',JSON.stringify({data:{video:{path:original}}}));
 const result=await cleanDeletedProjectCaches({...f,projectId:id});assert.equal(result.removed,0);assert.ok(fs.existsSync(cached));
});
test('unreadable surviving project blocks shared-cache removal instead of losing its files',async t=>{
 const f=fixture(t),cached=f.write('previews/proxies/p.mp4');f.project({proxyPath:cached});f.write('projects/'+other+'/project.json','bad json');
 const result=await cleanDeletedProjectCaches({...f,projectId:id});assert.ok(result.referenceScanBlocked);assert.ok(fs.existsSync(cached));
});
test('external originals cannot be registered as generated cache and symlinks are not followed',async t=>{
 const f=fixture(t),original=f.write(path.join(f.sandbox,'source.mov'));f.project({video:{path:original}});recordGeneratedCache(f.root,original,[original]);assert.ok(!fs.existsSync(path.join(f.root,'generated-cache-index')));fs.mkdirSync(path.join(f.root,'temp'),{recursive:true});fs.symlinkSync(original,path.join(f.root,'temp/link.mov'));
 await assert.rejects(cleanDeletedProjectCaches({...f,projectId:id}),/链接/);assert.ok(fs.existsSync(original));
});
