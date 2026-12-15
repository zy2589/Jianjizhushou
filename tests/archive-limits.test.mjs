import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {createRequire} from 'node:module';
const tar = createRequire(new URL('../core/editor_runtime/package.json',import.meta.url))('tar-stream');
import {extractArchive} from '../core/editor_runtime/src/platform.mjs';
import {archiveLimits} from '../core/editor_runtime/src/archive-limits.mjs';

function zip(entries) {
 const locals=[],central=[];let offset=0;
 for(const e of entries){const name=Buffer.from(e.name),raw=Buffer.from(e.data||''),data=zlib.deflateRawSync(raw),crc=zlib.crc32(raw);const l=Buffer.alloc(30);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(0x800,6);l.writeUInt16LE(8,8);l.writeUInt32LE(crc,14);l.writeUInt32LE(data.length,18);l.writeUInt32LE(e.size??raw.length,22);l.writeUInt16LE(name.length,26);locals.push(l,name,data);const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(0x314,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x800,8);c.writeUInt16LE(8,10);c.writeUInt32LE(e.badCrc?crc^1:crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(e.size??raw.length,24);c.writeUInt16LE(name.length,28);c.writeUInt32LE(((e.mode??0x81a4)<<16)>>>0,38);c.writeUInt32LE(offset,42);central.push(c,name);offset+=l.length+name.length+data.length;}
 const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...locals,directory,end]);
}
function fixture(t,entries){const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-backup-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const archive=path.join(root,'backup.zip'),out=path.join(root,'restore');fs.writeFileSync(archive,zip(entries));return {root,archive,out};}
const base=[{name:'projects/工程/project.json',data:'{"text":"You’ve / Écoutez / Lè Jezi"}'}];
test('ZIP restores Unicode paths and contents into a private destination',t=>{const f=fixture(t,base);extractArchive(f.archive,f.out);assert.match(fs.readFileSync(path.join(f.out,base[0].name),'utf8'),/Lè Jezi/);});
for(const [name,entries,limits]of [
 ['entry count',[...base,{name:'b',data:'ok'}],{maxEntries:1}],
 ['implicit directory count',[{name:'a/b/c/d',data:'ok'}],{maxEntries:3}],
 ['total bytes',[{name:'a',data:'1234'},{name:'b',data:'5678'}],{maxTotalBytes:6}],
 ['per-file bytes',[{name:'a',data:'1234567'}],{maxFileBytes:6}],
 ['compressed input',base,{maxArchiveBytes:10}],
 ['actual inflated bytes',[{name:'a',data:'X'.repeat(100000),size:1}],{}],
 ['CRC corruption',[{name:'a',data:'hello',badCrc:true}],{}],
 ['traversal',[{name:'../outside',data:'bad'}],{}],
 ['symlink',[{name:'link',data:'../outside',mode:0xa1ff}],{}],
 ['case collisions',[{name:'A',data:'1'},{name:'a',data:'2'}],{}],
 ['timeout',base,{timeoutMs:1}],
])test(`rejects ${name} without publishing partial files`,t=>{const f=fixture(t,entries);assert.throws(()=>extractArchive(f.archive,f.out,limits), /备份|archive|size|byte|CRC|file|directory|zip|path/i);assert.ok(!fs.existsSync(f.out));assert.equal(fs.readdirSync(f.root).some(n=>n.startsWith('.backup-extract-')),false);});
test('an existing destination or symlink is never overwritten',t=>{const f=fixture(t,base);fs.mkdirSync(f.out);fs.writeFileSync(path.join(f.out,'original'),'keep');assert.throws(()=>extractArchive(f.archive,f.out));assert.equal(fs.readFileSync(path.join(f.out,'original'),'utf8'),'keep');const link=path.join(f.root,'link');fs.symlinkSync(f.out,link);assert.throws(()=>extractArchive(f.archive,link));});
test('limits cannot be disabled or raised beyond release policy',()=>{for(const v of [0,-1,Infinity,NaN,1e16])assert.throws(()=>archiveLimits({maxTotalBytes:v}));});
async function tarFixture(t,entries,gzip=false){const f=fixture(t,[]),pack=tar.pack(),chunks=[];pack.on('data',c=>chunks.push(c));const done=new Promise((r,j)=>{pack.on('end',r);pack.on('error',j);});for(const e of entries)pack.entry({name:e.name,type:e.type||'file',linkname:e.linkname},e.data||'');pack.finalize();await done;fs.writeFileSync(f.archive,gzip?zlib.gzipSync(Buffer.concat(chunks)):Buffer.concat(chunks));return f;}
test('TAR and gzip TAR preserve existing Windows backup compatibility',async t=>{for(const gzip of [false,true]){const f=await tarFixture(t,base,gzip);extractArchive(f.archive,f.out);assert.ok(fs.existsSync(path.join(f.out,base[0].name)));}});
test('TAR count, expanded bytes and links are bounded',async t=>{for(const [entries,limits]of [[base,{maxTotalBytes:2}],[[{name:'link',type:'symlink',linkname:'../outside'}],{}],[[{name:'a'},{name:'b'}],{maxEntries:1}]]){const f=await tarFixture(t,entries);assert.throws(()=>extractArchive(f.archive,f.out,limits), /备份|archive|size|byte|CRC|file|directory|zip|path/i);assert.ok(!fs.existsSync(f.out));}});
test('a component ZIP inside its destination is retained and files are created exclusively',t=>{
 const f=fixture(t,[{name:'component/whisper-cli.exe',data:'verified fixture'}]);fs.mkdirSync(f.out);const inside=path.join(f.out,'download.zip');fs.copyFileSync(f.archive,inside);
 extractArchive(inside,f.out);assert.equal(fs.readFileSync(path.join(f.out,'component/whisper-cli.exe'),'utf8'),'verified fixture');assert.deepEqual(fs.readFileSync(inside),fs.readFileSync(f.archive));
});

test('a linked parent is rejected before creating any directory outside staging',t=>{
 const f=fixture(t,base),outside=path.join(f.root,'outside'),link=path.join(f.root,'linked-parent');fs.mkdirSync(outside);fs.symlinkSync(outside,link,process.platform==='win32'?'junction':'dir');
 assert.throws(()=>extractArchive(f.archive,path.join(link,'new-directory','restore')),/链接/);assert.deepEqual(fs.readdirSync(outside),[]);
});
