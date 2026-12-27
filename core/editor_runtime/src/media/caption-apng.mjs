// Store independently rendered transparent frames on their original variable-rate timeline.
import fs from 'node:fs';
import path from 'node:path';
import { crc32 } from 'node:zlib';
function chunk(type, body) {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length); out.write(type,4); body.copy(out,8);
  out.writeUInt32BE(crc32(out.subarray(4,-4)),out.length-4);
  return out;
}
export function packCaptionFrames(directory, samples, blank) {
  const output=path.join(directory,'captions-'+crypto.randomUUID()+'.apng');
  const fd=fs.openSync(output,'wx',0o600);
  let sequence=0, count=0, cursor=0, emitted=0, header;
  function frame(png, seconds) {
    const ihdr=png.subarray(16,29);
    if (!header) {
      header=Buffer.from(ihdr);
      fs.writeSync(fd,png.subarray(0,33));
      fs.writeSync(fd,chunk('acTL',Buffer.alloc(8)));
    } else if (!header.equals(ihdr)) throw Error('字幕帧像素格式不一致');
    // Quantize cumulative time, so rounding individual durations never accumulates.
    cursor+=Math.round(seconds*1e6);
    const target=Math.round(Math.round(cursor*0.06)*100000/60000);
    const ticks=Math.max(1,target-emitted);
    emitted+=ticks;
    for(let left=ticks;left>0;left-=100000){
      const control=Buffer.alloc(26); control.writeUInt32BE(sequence++); header.copy(control,4,0,8);
      const delay=Math.min(left,100000);
      let den=60000,num;
      while(den<=65535) {
        num=Math.round(delay*den/100000);
        if(Math.round(num*100000/den)===delay)break;
        den++;
      }
      if(den>65535)throw Error('字幕时间无法表示');
      control.writeUInt16BE(num,20); control.writeUInt16BE(den,22);
      fs.writeSync(fd,chunk('fcTL',control));
      for(let i=8;i+12<=png.length;){
        const size=png.readUInt32BE(i),end=i+size+12;
        if(end>png.length)throw Error('字幕帧不完整');
        if(png.toString('ascii',i+4,i+8)==='IDAT'){
          if(!count) fs.writeSync(fd,png.subarray(i,end));
          else { const seq=Buffer.alloc(4);seq.writeUInt32BE(sequence++);fs.writeSync(fd,chunk('fdAT',Buffer.concat([seq,png.subarray(i+8,end-4)]))); }
        }
        i=end;
      }
      count++;
    }
  }
  const spool=fs.openSync(path.join(directory,"frames.bin"),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try {
    let end=0;
    for(const item of samples.sort((a,b)=>a.start-b.start)){
      if(item.start>end+.005)frame(blank,item.start-end);
      const png=Buffer.alloc(item.size);
      if(fs.readSync(spool,png,0,item.size,item.offset)!==item.size)throw Error("字幕帧读取失败");
      frame(png,Math.max(.000001,item.end-item.start));
      end=Math.max(end,item.end);
    }
    frame(blank,1/30);
    fs.writeSync(fd,chunk('IEND',Buffer.alloc(0)));
    const animation=Buffer.alloc(8);animation.writeUInt32BE(count);animation.writeUInt32BE(1,4);
    fs.writeSync(fd,chunk('acTL',animation),0,20,33);
  } finally {fs.closeSync(spool);fs.closeSync(fd);fs.rmSync(path.join(directory,"frames.bin"),{force:true});}
  return output;
}
