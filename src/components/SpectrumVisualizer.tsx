import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/audioEngine';

/**
 * Synetica-style Swiss needle-stem histogram + hairline trendline live audio visualizer.
 */
export const SpectrumVisualizer: React.FC<{ active: boolean; width?: number; height?: number }> = ({
  active,
  width = 132,
  height = 28,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const stems = 26;
    const smooth = new Float32Array(stems);
    // Gentle static baseline silhouette when paused so it looks like a sleek Swiss instrument chart
    const idleCurve = Array.from({ length: stems }, (_, i) => {
      const t = i / (stems - 1);
      return 0.16 + 0.22 * Math.sin(t * Math.PI) + 0.08 * Math.sin(t * Math.PI * 5);
    });

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const analyser = audioEngine.getAnalyser();
      let data: Uint8Array<ArrayBuffer> | null = null;
      if (analyser && active) {
        data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        analyser.getByteFrequencyData(data);
      }

      const step = w / stems;
      const points: [number, number][] = [];

      for (let i = 0; i < stems; i++) {
        let target = idleCurve[i];
        if (data && data.length > 0) {
          const idx = Math.min(data.length - 1, Math.floor((i / stems) * (data.length * 0.58)));
          target = Math.max(0.08, data[idx] / 255);
        }
        smooth[i] = smooth[i] * 0.74 + target * 0.26;
        const x = Math.round(i * step + step * 0.5) + 0.5;
        const barH = Math.max(3, smooth[i] * (h - 5));
        const y = h - barH;
        points.push([x, y]);

        const isPeak = active && smooth[i] > 0.52;
        ctx.strokeStyle = isPeak ? '#38d968' : i % 4 === 0 ? '#0a0a0a' : '#c6c8cc';
        ctx.lineWidth = isPeak ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(x, h - 1);
        ctx.lineTo(x, y);
        ctx.stroke();
      }

      // Crisp 1px monochrome trendline capping the stems (signature Synetica chart detail)
      if (points.length > 1) {
        ctx.strokeStyle = '#0a0a0a';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        points.forEach(([x, y], idx) => {
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className="block"
      title="实时音频针状频谱"
    />
  );
};
