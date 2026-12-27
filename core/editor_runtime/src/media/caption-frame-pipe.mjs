// A frame is acknowledged only after the writable has accepted its bytes.
// Callers must await send(): at most one RGBA frame is retained here.
export class CaptionFramePipe {
  constructor(writable, { width, height, signal } = {}) {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1)
      throw new Error('Invalid caption frame dimensions');
    this.bytes = width * height * 4;
    this.writable = writable;
    this.signal = signal;
    this.pending = false;
    this.closed = false;
    this.index = 0;
  }
  async send(frame, index) {
    if (this.closed || this.signal?.aborted) throw new Error('Caption frame pipe cancelled or closed');
    if (this.pending) throw new Error('Await the previous caption frame acknowledgement');
    if (index !== this.index || frame.byteLength !== this.bytes) throw new Error('Invalid caption frame sequence or size');
    this.pending = true;
    try {
      await new Promise((resolve, reject) => {
        const finish = (error) => {
          this.signal?.removeEventListener('abort', abort);
          this.writable.removeListener('error', finish);
          error ? reject(error) : resolve();
        };
        const abort = () => { this.closed = true; finish(new Error('Caption frame pipe cancelled')); this.writable.destroy(); };
        this.signal?.addEventListener('abort', abort, { once: true });
        this.writable.once('error', finish);
        try { this.writable.write(frame, finish); } catch (error) { finish(error); }
      });
      this.index++;
    } finally { this.pending = false; }
  }
  end() {
    if (this.pending) throw new Error('Caption frame still pending');
    this.closed = true;
    this.writable.end();
  }
}
