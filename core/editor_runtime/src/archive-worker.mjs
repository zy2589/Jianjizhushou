// No shell or native unzip: every emitted byte passes the bounded writer.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import yauzl from 'yauzl';
import tar from 'tar-stream';
import {archiveLimits} from './archive-limits.mjs';

export async function unpackArchive(archive, destination, inputLimits = {}) {
  const limits = archiveLimits(inputLimits);
  const stat = fs.lstatSync(archive);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > limits.maxArchiveBytes)
    throw Error('备份文件类型或压缩容量超过安全限制。');
  const root = path.resolve(destination);
  if (!fs.lstatSync(root).isDirectory() || fs.lstatSync(root).isSymbolicLink() || fs.readdirSync(root).length)
    throw Error('解压暂存目录必须是空的普通目录。');
  const paths = new Map(), parents = new Set(), outputNodes = new Set();
  let count = 0, declared = 0, emitted = 0;
  function entry(name, size, directory) {
    if (++count > limits.maxEntries) throw Error('备份条目数量超过安全限制。');
    if (!Number.isSafeInteger(size) || size < 0 || size > limits.maxFileBytes || (declared += size) > limits.maxTotalBytes)
      throw Error('备份解压容量超过安全限制。');
    const raw = String(name).replace(/\\/g, '/').normalize('NFC');
    // Reject Windows aliases/ADS too, even when extracting on a Mac.
    if (!raw || raw.length > 4096 || /[\x00-\x1f\x7f:]/.test(raw) || raw.startsWith('/')) throw Error('备份包含不安全路径。');
    const parts = raw.replace(/\/+$/, '').split('/');
    if (parts.some(p => !p || p === '..' || p === '.' || /[. ]$/.test(p) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)))
      throw Error('备份包含不安全路径。');
    const key = parts.join('/').toLowerCase();
    for (let i=1;i<=parts.length;i++) {
      outputNodes.add(parts.slice(0,i).join('/').toLowerCase());
      if (outputNodes.size > limits.maxEntries) throw Error('备份输出文件和目录数量超过安全限制。');
    }
    if (paths.has(key)) throw Error('备份包含重复或大小写冲突路径。');
    for (let i = 1; i < parts.length; i++) if (paths.get(parts.slice(0,i).join('/').toLowerCase()) === false)
      throw Error('备份文件与目录路径冲突。');
    if (!directory && parents.has(key)) throw Error('备份文件与目录路径冲突。');
    for (let i=1;i<parts.length;i++) parents.add(parts.slice(0,i).join('/').toLowerCase());
    paths.set(key, directory);
    return path.join(root, ...parts);
  }
  async function consume(stream, file, size, directory, crcExpected) {
    if (directory) {
      if (size !== 0) throw Error('备份目录不能包含数据。');
      fs.mkdirSync(file, {recursive:true, mode:0o700});
      for await (const chunk of stream) if (chunk.length) throw Error('备份目录数据无效。');
      return;
    }
    fs.mkdirSync(path.dirname(file), {recursive:true,mode:0o700});
    let actual = 0, crc = 0;
    const bounded = new Transform({transform(chunk, encoding, done) {
      actual += chunk.length; emitted += chunk.length;
      if (actual > size || actual > limits.maxFileBytes || emitted > limits.maxTotalBytes)
        return done(Error('备份实际解压数据超过安全限制。'));
      if (crcExpected !== undefined) crc = zlib.crc32(chunk, crc);
      done(null, chunk);
    }});
    await pipeline(stream, bounded, fs.createWriteStream(file, {flags:'wx', mode:0o600}));
    if (actual !== size || crcExpected !== undefined && crc !== crcExpected) throw Error('备份数据损坏或校验失败。');
  }
  const fd = fs.openSync(archive, 'r');
  const magic = Buffer.alloc(4); fs.readSync(fd,magic,0,4,0); fs.closeSync(fd);
  if (magic[0] === 0x50 && magic[1] === 0x4b) {
    const zip = await new Promise((resolve,reject) => yauzl.open(archive, {lazyEntries:true,validateEntrySizes:true}, (e,z) => e?reject(e):resolve(z)));
    try {
      if (zip.entryCount > limits.maxEntries) throw Error('备份条目数量超过安全限制。');
      await new Promise((resolve,reject) => {
        zip.on('error',reject);zip.on('end',resolve);
        zip.on('entry', e => { (async()=>{
          const mode = (e.externalFileAttributes >>> 16) & 0xf000;
          if (![0,0x8000,0x4000].includes(mode) || e.generalPurposeBitFlag & 1) throw Error('备份包含链接、特殊文件或加密条目。');
          const directory = e.fileName.endsWith('/') || mode === 0x4000;
          const file = entry(e.fileName, e.uncompressedSize, directory);
          const stream = await new Promise((r,j)=>zip.openReadStream(e,(err,s)=>err?j(err):r(s)));
          await consume(stream,file,e.uncompressedSize,directory,e.crc32);
          zip.readEntry();
        })().catch(reject); });
        zip.readEntry();
      });
    } finally { zip.close(); }
  } else {
    const extract = tar.extract();
    extract.on('entry', (header, stream, next) => {
      (async()=>{
        if (!['file','directory'].includes(header.type)) throw Error('备份包含链接或特殊文件。');
        const file = entry(header.name,header.size,header.type==='directory');
        await consume(stream,file,header.size,header.type==='directory');next();
      })().catch(error=>extract.destroy(error));
    });
    let transport = 0;
    const budget = new Transform({transform(chunk,enc,done){
      transport += chunk.length;
      done(transport > limits.maxTotalBytes + limits.maxEntries * 2048 + 1024**2 ? Error('备份归档数据超过安全限制。') : null,chunk);
    }});
    const stream = fs.createReadStream(archive);
    if (magic[0]===0x1f && magic[1]===0x8b) await pipeline(stream,zlib.createGunzip(),budget,extract);
    else await pipeline(stream,budget,extract);
  }
  if (!count) throw Error('备份为空或格式无效。');
  return {entries:count,bytes:emitted};
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let input = '';
  for await (const chunk of process.stdin) {input += chunk;if(input.length>65536)throw Error('参数过大');}
  try {
    const {archive,destination,limits} = JSON.parse(input);
    const result = await unpackArchive(archive,destination,limits);
    console.log(JSON.stringify(result));
  } catch(error) {console.error(String(error.message).slice(0,1000));process.exitCode=1;}
}
