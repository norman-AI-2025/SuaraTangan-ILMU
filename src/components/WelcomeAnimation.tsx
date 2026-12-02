import { useEffect, useRef, useState } from 'react';
import { Hand } from 'lucide-react';

export function WelcomeAnimation({ introduction = false }: { introduction?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = canvasRef.current;
    const gl = canvas?.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false });
    let disposeRenderer = () => {};
    if (gl && canvas) {
      const shader = (type: number, source: string) => {
        const value = gl.createShader(type)!;
        gl.shaderSource(value, source);
        gl.compileShader(value);
        return value;
      };
      const vertex = shader(gl.VERTEX_SHADER, 'attribute vec2 position; varying vec2 uv; void main(){uv=vec2((position.x+1.0)*0.5,1.0-(position.y+1.0)*0.5);gl_Position=vec4(position,0.0,1.0);}');
      const fragment = shader(gl.FRAGMENT_SHADER, `precision mediump float;
        varying vec2 uv; uniform sampler2D frame;
        void main(){
          vec3 color=texture2D(frame,uv).rgb;
          vec3 background=vec3(221.0,223.0,227.0)/255.0;
          float alpha=smoothstep(0.018,0.13,distance(color,background));
          vec3 foreground=clamp((color-background*(1.0-alpha))/max(alpha,0.001),0.0,1.0);
          gl_FragColor=vec4(foreground,alpha);
        }`);
      const program = gl.createProgram()!;
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      gl.useProgram(program);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, 'position');
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      let frameId = 0;
      let firstFrame = true;
      const draw = () => {
        if (video.readyState >= 2) {
          const width = Math.min(video.videoWidth, 720);
          const height = Math.round(width * video.videoHeight / video.videoWidth);
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
            gl.viewport(0, 0, canvas.width, canvas.height);
          }
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          if (firstFrame) { setReady(true); firstFrame = false; }
        }
        if (!video.paused) frameId = video.requestVideoFrameCallback(draw);
      };
      const startDrawing = () => { video.cancelVideoFrameCallback(frameId); draw(); };
      video.addEventListener('playing', startDrawing);
      video.addEventListener('loadeddata', startDrawing);
      disposeRenderer = () => {
        video.cancelVideoFrameCallback(frameId);
        video.removeEventListener('playing', startDrawing);
        video.removeEventListener('loadeddata', startDrawing);
        gl.deleteTexture(texture); gl.deleteBuffer(buffer); gl.deleteProgram(program);
        gl.deleteShader(vertex); gl.deleteShader(fragment);
      };
    }
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncPlayback = () => {
      if (motion.matches || document.hidden) video.pause();
      else void video.play().catch(() => { /* Keep the first frame if autoplay is blocked. */ });
    };
    motion.addEventListener('change', syncPlayback);
    document.addEventListener('visibilitychange', syncPlayback);
    video.addEventListener('loadeddata', syncPlayback);
    syncPlayback();
    return () => {
      video.pause();
      disposeRenderer();
      motion.removeEventListener('change', syncPlayback);
      document.removeEventListener('visibilitychange', syncPlayback);
      video.removeEventListener('loadeddata', syncPlayback);
    };
  }, []);

  return <div className={`welcome-visual welcome-animation${introduction ? ' welcome-animation-introduction' : ''}${ready ? ' is-ready' : ''}`} role="img" aria-label="Suara Tangan animated welcome">
    <Hand className="welcome-animation-fallback" size={64} aria-hidden="true" />
    <canvas ref={canvasRef} className="welcome-animation-canvas" aria-hidden="true" />
    <video ref={videoRef} className="welcome-animation-source" src="/firstpageanimation.mp4" loop muted playsInline preload="auto" aria-hidden="true" onError={() => setReady(false)} />
  </div>;
}
