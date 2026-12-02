/** The camera track is recorded independently of network/inference speed. */
export class BrowserWordRecording {
  private recorder: MediaRecorder;
  private chunks: Blob[] = [];
  private error: Error | null = null;
  private completed: Promise<Blob>;
  readonly started = performance.now();

  constructor(stream: MediaStream) {
    if (typeof MediaRecorder === 'undefined') throw new Error('This browser cannot record camera video. Use a browser with MediaRecorder support.');
    const decoder = document.createElement('video');
    const mimeType = ['video/mp4;codecs=avc1.42001E', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm']
      .find(type => MediaRecorder.isTypeSupported(type) && decoder.canPlayType(type));
    if (!mimeType) throw new Error('This browser has no supported camera recording format.');
    this.recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
    let bytes = 0;
    this.completed = new Promise<Blob>((resolve, reject) => {
      this.recorder.ondataavailable = event => {
        bytes += event.data.size;
        if (bytes > 64 * 1024 ** 2) {
          this.error = new Error('Recording reached its memory limit. Please try a shorter word.');
          this.cancel();
        } else if (event.data.size) this.chunks.push(event.data);
      };
      this.recorder.onerror = () => { this.error = new Error('Camera recording failed. Please retry.'); this.cancel(); };
      this.recorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: mimeType });
        this.chunks = [];
        if (this.error) reject(this.error);
        else if (!blob.size) reject(new Error('No camera video was recorded.'));
        else resolve(blob);
      };
    });
    // Cancellation during navigation may happen without a caller awaiting finish.
    void this.completed.catch(() => {});
    this.recorder.start(250);
  }
  elapsed() { return (performance.now() - this.started) / 1000; }
  cancel() { if (this.recorder.state !== 'inactive') this.recorder.stop(); }
  finish() { this.cancel(); return this.completed; }
}

function videoEvent(video: HTMLVideoElement, name: string, begin: () => void) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => done(new Error('Recorded video could not be decoded. Please retry.')), 10000);
    const success = () => done();
    const failure = () => done(new Error(`Recorded video could not be decoded (${video.error?.message || 'unsupported recording'}).`));
    function done(error?: Error) {
      window.clearTimeout(timer); video.removeEventListener(name, success); video.removeEventListener('error', failure);
      if (error) reject(error); else resolve();
    }
    video.addEventListener(name, success, { once: true });
    video.addEventListener('error', failure, { once: true });
    begin();
  });
}

export async function uploadRecordedWord(blob: Blob, range: [number, number], upload: (frame: Blob) => Promise<unknown>, current: () => boolean, progress: (count: number) => void) {
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.preload = 'auto';
  const url = URL.createObjectURL(blob);
  const canvas = document.createElement('canvas');
  try {
    await videoEvent(video, 'loadeddata', () => { video.src = url; video.load(); });
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context || !canvas.width) throw new Error('Recorded video is unavailable.');
    const start = Math.max(0, range[0]);
    const end = Math.max(start, Math.min(range[1], Number.isFinite(video.duration) ? video.duration - 1 / 120 : range[1]));
    // The exported model consumes 64 samples. Sample the native-rate recording,
    // rather than the slower frames used only for pause/landmark detection.
    for (let index = 0; index < 64; index++) {
      if (!current()) return;
      const time = start + (end - start) * index / 63;
      if (Math.abs(video.currentTime - time) > .001) await videoEvent(video, 'seeked', () => { video.currentTime = time; });
      context.drawImage(video, 0, 0);
      const frame = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Cannot read recorded frame.')), 'image/png'));
      if (!current()) return;
      await upload(frame); progress(index + 1);
    }
  } finally {
    video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url);
  }
}
