import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/audioEngine';

export const SpectrumVisualizer: React.FC<{ active: boolean }> = ({ active }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const bars = 20;
    const smooth = new Float32Array(bars);

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const analyser = audioEngine.getAnalyser();
      let data: Uint8Array<ArrayBuffer> | null = null;
      if (analyser) {
        data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        analyser.getByteFrequencyData(data);
      }

      const barW = Math.floor(w / bars) - 1;
      for (let i = 0; i < bars; i++) {
        let target = 0.08;
        if (data && data.length > 0) {
          const idx = Math.min(data.length - 1, Math.floor((i / bars) * (data.length * 0.65)));
          target = Math.max(0.06, data[idx] / 255);
        } else if (!active) {
          target = 0.06;
        }
        smooth[i] = smooth[i] * 0.72 + target * 0.28;
        const barH = Math.max(2, smooth[i] * (h - 2));
        const x = i * (barW + 1);
        const y = h - barH;

        const grad = ctx.createLinearGradient(0, h, 0, 0);
        grad.addColorStop(0, '#f59e0b');
        grad.addColorStop(0.6, '#fb923c');
        grad.addColorStop(1, '#38bdf8');
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, barW, barH);
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      width={100}
      height={26}
      className="rounded bg-slate-950/70 px-1 py-0.5 ring-1 ring-slate-800/80"
      title="实时主输出频谱"
    />
  );
};
