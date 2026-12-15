import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {execFileSync} from 'node:child_process';import {pathToFileURL} from 'node:url';
test('real deletion worker removes the project, history and public cache, and late autosave cannot recreate it',t=>{
 const sandbox=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'clip-delete-worker-'));t.after(()=>fs.rmSync(sandbox,{recursive:true,force:true}));
 const root=path.join(sandbox,'data'),module=pathToFileURL(path.resolve('core/editor_runtime/src/project-store.mjs')).href;
 const program=`import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createProject,deleteProject,saveProjectSnapshot} from ${JSON.stringify(module)};
 const root=${JSON.stringify(root)},source=${JSON.stringify(path.join(sandbox,'original.mov'))},cache=path.join(root,'previews/proxies/test.mp4');fs.mkdirSync(path.dirname(cache),{recursive:true});fs.writeFileSync(cache,'generated');fs.writeFileSync(source,'original');
 const project=createProject({name:'deletion test',data:{video:{path:source,proxyPath:cache}}});const id=project.id;
 const folder=path.join(root,'projects',id);fs.mkdirSync(path.join(folder,'autosave-history'),{recursive:true});fs.writeFileSync(path.join(folder,'autosave-history/autosave-1797240000000.json'),JSON.stringify(project));
 const result=await deleteProject(id);assert.equal(result.deleted,true);assert.equal(result.cleanupPending,true);
 for(let n=0;n<150;n++){if(!fs.existsSync(cache)&&!fs.readdirSync(path.join(root,'deleted-projects')).some(p=>p.startsWith(id+'-')))break;await new Promise(r=>setTimeout(r,30));}
 assert.equal(fs.existsSync(folder),false);assert.equal(fs.existsSync(cache),false);assert.equal(fs.existsSync(source),true);assert.ok(!fs.readdirSync(path.join(root,'deleted-projects')).some(p=>p.startsWith(id+'-')));assert.throws(()=>saveProjectSnapshot({projectId:id,data:{}}),/已删除|正在删除/);console.log('PASS: real worker, cache and history removed; original retained; autosave blocked');`;
 const output=execFileSync(process.execPath,['--input-type=module','-e',program],{env:{...process.env,CLIPASSIST_SUPPORT_ROOT:root,CLIPASSIST_STORAGE_ROOT:sandbox},timeout:15000,encoding:'utf8'});assert.match(output,/PASS: real worker/);
});
