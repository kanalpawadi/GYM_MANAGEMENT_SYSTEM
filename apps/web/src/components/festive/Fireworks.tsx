import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** Today's date in India, as YYYY-MM-DD. */
export const todayIST = (now = new Date()) => new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Closing a festival's greeting turns its fireworks off for the rest of this visit. */
export const createFireworksSwitch = (festival: string) => {
  const key = `rv_${festival}_fireworks_off`;
  const event = `rv-${festival}-fireworks-off`;
  const isOff = () => {
    try {
      return sessionStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  };
  return {
    turnOff: () => {
      try {
        sessionStorage.setItem(key, '1');
      } catch {
        // storage unavailable: still stops on this page
      }
      window.dispatchEvent(new Event(event));
    },
    useIsOff: () => {
      const [off, setOff] = useState(isOff);
      useEffect(() => {
        const stop = () => setOff(true);
        window.addEventListener(event, stop);
        return () => window.removeEventListener(event, stop);
      }, []);
      return off;
    },
  };
};

type Rocket = { x: number; y: number; vy: number; targetY: number; color: string };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; color: string; size: number };

/**
 * Full-screen fireworks drawn on a canvas: rockets rise from the bottom and burst into
 * sparks, in a loop for as long as the page is open. It never blocks taps
 * (pointer-events: none), and browsers pause it while the tab is in the background.
 */
export const Fireworks: React.FC<{ colors: string[]; testId: string }> = ({ colors, testId }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext?.('2d');
    if (!canvas || !ctx) return undefined;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const rockets: Rocket[] = [];
    const sparks: Spark[] = [];
    let lastLaunch = 0;
    let frame = 0;
    const w = () => window.innerWidth;
    const h = () => window.innerHeight;
    const pick = () => colors[Math.floor(Math.random() * colors.length)];

    const burst = (x: number, y: number, color: string) => {
      const count = 50 + Math.floor(Math.random() * 30);
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count;
        const speed = 1.5 + Math.random() * 3.5;
        sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, color: Math.random() < 0.7 ? color : pick(), size: 1.5 + Math.random() * 1.8 });
      }
    };

    const tick = (now: number) => {
      // A rocket every ~0.5-1 s: lively, but the page stays readable.
      if (now - lastLaunch > 500 + Math.random() * 600) {
        lastLaunch = now;
        rockets.push({ x: w() * (0.12 + Math.random() * 0.76), y: h(), vy: -(9 + Math.random() * 4), targetY: h() * (0.15 + Math.random() * 0.35), color: pick() });
      }
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(0, 0, w(), h());
      ctx.globalCompositeOperation = 'lighter';

      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.y += r.vy;
        r.vy *= 0.985;
        ctx.fillStyle = r.color;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 2.4, 0, Math.PI * 2);
        ctx.fill();
        if (r.y <= r.targetY || r.vy > -2) {
          burst(r.x, r.y, r.color);
          rockets.splice(i, 1);
        }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx;
        s.y += s.vy;
        s.vy += 0.05; // gravity
        s.vx *= 0.985;
        s.vy *= 0.985;
        s.life -= 0.012;
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, s.life);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
    };
  }, [colors]);

  return createPortal(
    <canvas ref={canvasRef} data-testid={testId} aria-hidden="true" className="fixed inset-0 w-full h-full z-[75] pointer-events-none" />,
    document.body,
  );
};
