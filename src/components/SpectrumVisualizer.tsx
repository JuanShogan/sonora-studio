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
    const bars = 18;
    const smooth = new Float32Array(bars);

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const style = getComputedStyle(document.documentElement);
      const accent = style.getPropertyValue('--accent').trim() || '#ff4f00';
      const ink = style.getPropertyValue('--oled-ink').trim() || '#f2f1ed';

      const analyser = audioEngine.getAnalyser();
      let data: Uint8Array<ArrayBuffer> | null = null;
      if (analyser) {
        data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        analyser.getByteFrequencyData(data);
      }

      const step = w / bars;
      const barW = Math.max(2, Math.floor(step) - 2);

      for (let i = 0; i < bars; i++) {
        let target = 0.06;
        if (data && data.length > 0) {
          const idx = Math.min(data.length - 1, Math.floor((i / bars) * (data.length * 0.62)));
          target = Math.max(0.06, data[idx] / 255);
        } else if (!active) {
          target = 0.06;
        }
        smooth[i] = smooth[i] * 0.7 + target * 0.3;
        const barH = Math.max(2, Math.round(smooth[i] * (h - 2)));
        const x = Math.round(i * step);
        const y = h - barH;

        ctx.fillStyle = smooth[i] > 0.55 ? accent : ink;
        ctx.globalAlpha = smooth[i] > 0.55 ? 0.95 : 0.45 + smooth[i] * 0.45;
        ctx.fillRect(x, y, barW, barH);
      }
      ctx.globalAlpha = 1;
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      width={90}
      height={20}
      className="block opacity-95"
      title="实时主输出频谱"
    />
  );
};
