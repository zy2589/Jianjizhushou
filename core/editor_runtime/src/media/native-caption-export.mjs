import fs from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';

const { ffmpeg, args, helper, manifest, fifo, audio, fps, frames, video, output, bitrate, width, height } =
  JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const children = new Set();

function run(binary, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, options, { stdio: ['ignore', 'ignore', 'inherit'] });
    children.add(child);
    child.once('error', reject);
    child.once('close', code => {
      children.delete(child);
      if (code === 0) resolve();
      else reject(Error(`${binary} exited with code ${code}`));
    });
  });
}

function terminate() {
  for (const child of children) child.kill();
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, terminate);

try {
  execFileSync('/usr/bin/mkfifo', ['-m', '600', fifo]);
  await Promise.all([
    run(ffmpeg, args),
    run(helper, [fifo, manifest, video, String(bitrate), String(width), String(height), String(fps), String(frames)]),
  ]);
  await run(ffmpeg, ['-y','-v','error','-i',video,...(audio?['-i',audio]:[]),
    '-map','0:v:0',...(audio?['-map','1:a:0']:[]),'-c','copy','-movflags','+faststart',output]);
} finally {
  terminate();
  for (const file of [fifo,audio,video,manifest,process.argv[2]].filter(Boolean)) fs.rmSync(file,{force:true});
}
