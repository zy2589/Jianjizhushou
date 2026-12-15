import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {execFileSync} from 'node:child_process';import {pathToFileURL} from 'node:url';
test('real backup export and restore preserve existing projects and three-language text',t=>{
 const sandbox=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'backup-roundtrip-'));t.after(()=>fs.rmSync(sandbox,{recursive:true,force:true}));
 const module=new URL('../core/editor_runtime/src/project-store.mjs',import.meta.url).href,root=path.join(sandbox,'data');
 const code=`import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import assert from 'node:assert/strict';import {createProject,exportBackup,importBackup} from ${JSON.stringify(module)};
 const root=${JSON.stringify(root)},script='You’ve / Écoutez / Lè Jezi retounen';
 const p=createProject({name:'备份测试',data:{script,captions:[{text:script,start:0,end:2}]}});
 const original=path.join(root,'projects',p.id,'project.json'),before=fs.readFileSync(original);
 const backup=${JSON.stringify(path.join(sandbox,'test.clipassistantbackup'))};exportBackup(backup);assert.equal(importBackup(backup).restored,1);
 assert.deepEqual(fs.readFileSync(original),before);
 const dirs=fs.readdirSync(path.join(root,'projects'));assert.equal(dirs.length,2);
 const restored=JSON.parse(fs.readFileSync(path.join(root,'projects',dirs.find(x=>x!==p.id),'project.json'),'utf8'));assert.equal(restored.data.script,script);assert.equal(restored.data.captions[0].text,script);assert.equal(fs.readdirSync(root).some(x=>x.startsWith('restore-')),false);console.log('PASS real backup roundtrip');`;
 const out=execFileSync(process.execPath,['--input-type=module','-e',code],{env:{...process.env,CLIPASSIST_SUPPORT_ROOT:root,CLIPASSIST_STORAGE_ROOT:sandbox},encoding:'utf8',timeout:20000});assert.match(out,/PASS real backup roundtrip/);
});
