import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { CaptionFramePipe } from './caption-frame-pipe.mjs';

// Lossless BGRA preserves straight alpha for the existing FFmpeg overlay graph.
export function createCaptionFrameEncoder({ binary, directory, width, height, fps, signal }) {
  if (!Number.isFinite(fps) || fps <= 0 || fps > 120) throw new Error('Invalid caption frame rate');
  const output = path.join(directory, 'captions.partial.mov');
  const completed = path.join(directory, 'captions.mov');
  const child = spawn(binary, ['-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${width}x${height}`,
    '-framerate', String(fps), '-i', 'pipe:0', '-an', '-c:v', 'qtrle', '-pix_fmt', 'argb', output],
    { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8192); });
  const pipe = new CaptionFramePipe(child.stdin, { width, height, signal });
  const abort = () => child.kill('SIGKILL');
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => {
      signal?.removeEventListener('abort', abort);
      if (code === 0 && !signal?.aborted) resolve();
      else reject(new Error(signal?.aborted ? 'Caption encoding cancelled' : stderr || `Caption encoder exited ${code}`));
    });
  });
  // Attach a handler immediately: the process may fail before the first frame.
  done.catch(() => {});
  return {
    send: (frame, index) => pipe.send(frame, index),
    async finish() {
      try { pipe.end(); await done; fs.renameSync(output, completed); return completed; }
      catch (error) { child.kill('SIGKILL'); await done.catch(() => {}); fs.rmSync(output, { force: true }); throw error; }
    },
    async cancel() { abort(); await done.catch(() => {}); fs.rmSync(output, { force: true }); },
  };
}
