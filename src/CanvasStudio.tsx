import { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw } from 'lucide-react';
import type { Creation, Scene } from '../shared/types.ts';

const sample: Scene[] = [{ heading: 'Small steps. Real skills.', body: 'Learn one thing. Make something with it. Keep the momentum.', visual: 'orbit' }, { heading: 'One idea becomes a habit', body: 'A little focused practice every day can turn a difficult concept into something familiar.', visual: 'steps' }, { heading: 'Make your learning visible', body: 'Explain what you learned, share your project, and take the next small step.', visual: 'code' }];
function wrap(context: CanvasRenderingContext2D, value: string, x: number, y: number, width: number, lineHeight: number, limit = 4) {
  const words = value.split(/\s+/); const lines: string[] = []; let line = '';
  for (const word of words) { const next = line ? line + ' ' + word : word; if (context.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next; }
  if (line) lines.push(line); lines.slice(0, limit).forEach((item, index) => context.fillText(item, x, y + index * lineHeight)); return Math.min(lines.length, limit) * lineHeight;
}
export function drawScene(context: CanvasRenderingContext2D, width: number, height: number, scenes: Scene[], elapsed: number) {
  scenes = scenes.length ? scenes : sample; elapsed = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
  const duration = 12; const position = (elapsed % duration) / duration; const index = Math.min(scenes.length - 1, Math.floor(position * scenes.length));
  const scene = scenes[index]; const phase = position * scenes.length - index; const entrance = Math.min(1, phase * 5); const alpha = Math.min(entrance, (1 - phase) * 7);
  const sx = width / 1280; const sy = height / 720; context.save(); context.scale(sx, sy);
  const gradient = context.createLinearGradient(0, 0, 1280, 720); gradient.addColorStop(0, '#101531'); gradient.addColorStop(0.65, '#28215d'); gradient.addColorStop(1, '#5534a0'); context.fillStyle = gradient; context.fillRect(0, 0, 1280, 720);
  context.strokeStyle = '#ffffff0d'; context.lineWidth = 1;
  for (let x = 0; x < 1280; x += 64) { context.beginPath(); context.moveTo(x, 0); context.lineTo(x, 720); context.stroke(); }
  for (let y = 0; y < 720; y += 64) { context.beginPath(); context.moveTo(0, y); context.lineTo(1280, y); context.stroke(); }
  for (let n = 0; n < 12; n++) { const x = 800 + Math.sin(elapsed * 0.25 + n) * 240; const y = 330 + Math.cos(elapsed * 0.32 + n * 0.7) * 200; context.fillStyle = n % 2 ? '#bb9cff24' : '#7ae5d21a'; context.beginPath(); context.arc(x, y, 12 + n * 3, 0, Math.PI * 2); context.fill(); }
  context.globalAlpha = Math.max(0, alpha); context.translate(0, (1 - entrance) * 24);
  context.fillStyle = '#ad9bff'; context.font = '600 22px Arial'; context.fillText('SKILLSPRINT  /  LEARN OUT LOUD', 80, 100);
  context.fillStyle = '#ffffff'; context.font = '700 66px Arial'; const lines = wrap(context, scene.heading, 80, 235, 715, 78, 3);
  context.fillStyle = '#d6d8ef'; context.font = '400 29px Arial'; wrap(context, scene.body, 82, 260 + lines, 690, 44, 4);
  const cx = 1015; const cy = 325;
  if (scene.visual === 'orbit') {
    context.strokeStyle = '#c5b7ff55'; context.lineWidth = 2;
    [80, 125, 170].forEach(radius => { context.beginPath(); context.arc(cx, cy, radius, 0, Math.PI * 2); context.stroke(); });
    context.fillStyle = '#a892ff'; context.beginPath(); context.arc(cx, cy, 47 + Math.sin(elapsed * 2) * 3, 0, Math.PI * 2); context.fill();
    context.fillStyle = '#181633'; context.font = '700 46px Arial'; context.fillText('+', cx - 14, cy + 16);
    [80, 125, 170].forEach((radius, n) => { context.fillStyle = ['#8de3cb', '#ffd795', '#e4c2ff'][n]; context.beginPath(); context.arc(cx + Math.cos(elapsed * 0.7 + n * 2) * radius, cy + Math.sin(elapsed * 0.7 + n * 2) * radius, 10, 0, Math.PI * 2); context.fill(); });
  } else if (scene.visual === 'steps') {
    for (let n = 0; n < 4; n++) { const progress = Math.max(0, Math.min(1, phase * 2 - n * 0.2)); context.fillStyle = ['#8de3cb', '#a892ff', '#f4c477', '#d4b4ff'][n]; context.beginPath(); context.roundRect(860 + n * 62, 460 - (n + 1) * 65 * progress, 42, Math.max(8, (n + 1) * 65 * progress), 12); context.fill(); }
  } else {
    context.fillStyle = '#ffffff12'; context.beginPath(); context.roundRect(840, 190, 345, 260, 25); context.fill();
    context.strokeStyle = '#a892ff'; context.lineWidth = 8; context.lineCap = 'round'; context.beginPath(); context.moveTo(945, 270); context.lineTo(905, 320); context.lineTo(945, 370); context.moveTo(1080, 270); context.lineTo(1120, 320); context.lineTo(1080, 370); context.moveTo(1035, 260); context.lineTo(990, 380); context.stroke();
  }
  context.globalAlpha = 1; context.fillStyle = '#ffffff22'; context.fillRect(80, 645, 1120, 4); context.fillStyle = '#b6a2ff'; context.fillRect(80, 645, 1120 * position, 4);
  context.fillStyle = '#c4c5db'; context.font = '500 20px Arial'; context.fillText(String(index + 1).padStart(2, '0') + ' / ' + String(scenes.length).padStart(2, '0'), 80, 695); context.fillText('Made with SkillSprint', 1000, 695); context.restore();
}
export default function CanvasStudio({ creation, onError }: { creation?: Creation; onError: (message: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null); const timeline = useRef(0); const animation = useRef(0); const [playing, setPlaying] = useState(false); const [recording, setRecording] = useState(false); const [seconds, setSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null); const mounted = useRef(true); const exportTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined); const [restart, setRestart] = useState(0); const scenes = creation?.scenes || sample;
  useEffect(() => { timeline.current = 0; setSeconds(0); setPlaying(false); }, [creation?.id]);
  useEffect(() => {
    let previous = performance.now();
    const render = (timestamp: number) => { const delta = Math.max(0, (timestamp - previous) / 1000); previous = timestamp; if (playing || recording) timeline.current += delta; const element = canvas.current; if (element) { const context = element.getContext('2d'); const previewTime = !playing && !recording && timeline.current === 0 ? 0.6 : timeline.current; if (context) drawScene(context, element.width, element.height, scenes, previewTime); } setSeconds(Math.floor(Math.min(12, timeline.current % 12))); if (playing || recording) animation.current = requestAnimationFrame(render); };
    animation.current = requestAnimationFrame(render); return () => cancelAnimationFrame(animation.current);
  }, [playing, recording, scenes, restart]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; clearTimeout(exportTimer.current); if (recorder.current?.state === 'recording') recorder.current.stop(); }; }, []);
  function exportClip() {
    if (!creation || !canvas.current) return;
    if (!window.MediaRecorder || !canvas.current.captureStream) { onError('Video export is not available in this browser. Try current Chrome or Edge.'); return; }
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(type => MediaRecorder.isTypeSupported(type));
    if (!mime) { onError('This browser cannot record the canvas. Try Chrome or Edge.'); return; }
    const stream = canvas.current.captureStream(24); const chunks: Blob[] = [];
    try {
      const capture = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 3500000 }); recorder.current = capture;
      capture.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      let failed = false;
      capture.onerror = () => { failed = true; clearTimeout(exportTimer.current); stream.getTracks().forEach(track => track.stop()); if (mounted.current) { setRecording(false); onError('Video export failed. Please try again.'); } };
      capture.onstop = () => { stream.getTracks().forEach(track => track.stop()); if (!mounted.current) return; setRecording(false); if (failed || !chunks.length) return; const url = URL.createObjectURL(new Blob(chunks, { type: mime })); const link = document.createElement('a'); link.href = url; link.download = creation.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) + (mime.startsWith('video/mp4') ? '.mp4' : '.webm'); link.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
      timeline.current = 0; setPlaying(false); setRecording(true); capture.start(200); exportTimer.current = setTimeout(() => { if (capture.state === 'recording') capture.stop(); }, 12000);
    } catch { stream.getTracks().forEach(track => track.stop()); setRecording(false); onError('Could not start video export. Please try another browser.'); }
  }
  return <div className="canvas-preview"><canvas ref={canvas} width="1280" height="720" aria-label={creation ? 'Animated preview of ' + creation.title : 'Sample animated learning explainer'} /><div className="preview-controls"><div className="button-row"><button className="icon-button" aria-label={playing ? 'Pause preview' : 'Play preview'} disabled={recording} onClick={() => setPlaying(!playing)}>{playing ? <Pause size={18} /> : <Play size={18} />}</button><button className="icon-button" aria-label="Restart preview" disabled={recording} onClick={() => { timeline.current = 0; setSeconds(0); setRestart(value => value + 1); }}><RotateCcw size={17} /></button><span className="muted small">{Math.floor(seconds).toString().padStart(2, '0')} / 12 sec</span></div><button className="button small-button" disabled={!creation || recording} onClick={exportClip}><Download size={16} />{recording ? 'Recording…' : 'Export video'}</button></div><p className="small muted preview-note">{creation ? 'Silent canvas motion graphics · 720p · export in your browser' : 'Sample preview · save a creation to export your own video'}</p></div>;
}
