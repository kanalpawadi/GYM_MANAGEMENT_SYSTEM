import React, { useState } from 'react';
import { X } from 'lucide-react';
import { Fireworks, createFireworksSwitch, prefersReducedMotion, todayIST } from './Fireworks';

/** Diwali days when the greeting and fireworks show (India time). */
export const DIWALI_FROM = '2026-11-01';
export const DIWALI_TO = '2026-11-15';

export const isDiwaliTime = (now = new Date()) => {
  const d = todayIST(now);
  return d >= DIWALI_FROM && d <= DIWALI_TO;
};

const COLORS = ['#FDE68A', '#D4AF37', '#FFB347', '#FF6B35', '#FF4D8D', '#FFFFFF', '#7CFFB2'];

const fireworks = createFireworksSwitch('diwali');

/**
 * Fireworks over every page of the website during Diwali, rendered once for the whole
 * app. Off after the festival, for reduced motion, or once a greeting has been closed.
 */
export const DiwaliFireworks: React.FC<{ now?: Date }> = ({ now }) => {
  const off = fireworks.useIsOff();
  if (off || !isDiwaliTime(now) || prefersReducedMotion()) return null;
  return <Fireworks colors={COLORS} testId="diwali-fireworks" />;
};

/** A glowing clay lamp (diya). */
const Diya: React.FC<{ delay?: number }> = ({ delay = 0 }) => (
  <svg viewBox="0 0 48 40" className="w-9 h-8 sm:w-11 sm:h-10" aria-hidden="true">
    <ellipse cx="24" cy="10" rx="9" ry="9" fill="#FDE68A" opacity="0.25" className="diya-glow" style={{ animationDelay: `${delay}s` }} />
    <path d="M24 2 C27 7 28 11 24 15 C20 11 21 7 24 2 Z" fill="#FFB347" className="diya-flame" style={{ animationDelay: `${delay}s` }} />
    <path d="M24 6 C25.5 9 25.5 11 24 13 C22.5 11 22.5 9 24 6 Z" fill="#FFF7D6" />
    <path d="M4 18 H44 C42 30 34 36 24 36 C14 36 6 30 4 18 Z" fill="#B8541E" />
    <path d="M4 18 H44 C43.5 20.5 42.8 22.5 41.8 24 H6.2 C5.2 22.5 4.5 20.5 4 18 Z" fill="#D4AF37" />
    <circle cx="14" cy="29" r="1.6" fill="#FDE68A" />
    <circle cx="24" cy="31" r="1.6" fill="#FDE68A" />
    <circle cx="34" cy="29" r="1.6" fill="#FDE68A" />
  </svg>
);

/**
 * Diwali greeting card with diyas (the fireworks come from DiwaliFireworks, on every
 * page). Closing the card also turns the fireworks off. Hidden outside the Diwali days.
 */
export const DiwaliCelebration: React.FC<{ name?: string | null; now?: Date }> = ({ name, now }) => {
  const [hidden, setHidden] = useState(false);
  const active = isDiwaliTime(now);

  if (!active || hidden) return null;
  const first = name?.trim().split(/\s+/)[0];

  return (
    <>
      <style>{`
        @keyframes diya-flicker { 0%,100% { transform: scaleY(1) translateY(0); } 50% { transform: scaleY(1.12) translateY(-0.6px); } }
        @keyframes diya-pulse { 0%,100% { opacity: .18; } 50% { opacity: .45; } }
        .diya-flame { transform-origin: 24px 15px; animation: diya-flicker 1.1s ease-in-out infinite; }
        .diya-glow { animation: diya-pulse 1.6s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .diya-flame, .diya-glow { animation: none; } }
      `}</style>
      <section
        aria-label="Happy Diwali"
        className="relative overflow-clip rounded-3xl border border-gym-primary/50 bg-gradient-to-br from-[#2a1606] via-[#1a1208] to-[#2b0f1d] p-5 sm:p-6"
      >
        <div className="pointer-events-none absolute -top-16 -right-10 w-56 h-56 rounded-full bg-orange-500/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 -left-10 w-56 h-56 rounded-full bg-pink-500/15 blur-3xl" aria-hidden="true" />
        <button
          type="button"
          onClick={() => {
            setHidden(true);
            fireworks.turnOff();
          }}
          aria-label="Close Diwali greeting"
          className="absolute top-3 right-3 w-8 h-8 rounded-full text-gym-muted hover:text-white hover:bg-white/10 flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>
        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0 pr-8">
            <p className="text-xs font-heading text-gym-primary uppercase tracking-widest">Shubh Deepavali</p>
            <h2 className="text-2xl sm:text-3xl font-heading text-white uppercase tracking-wide mt-1">
              Happy <span className="text-gym-primary">Diwali</span>
              {first ? `, ${first}` : ''}! 🪔
            </h2>
            <p className="text-sm text-gym-muted mt-1">May this festival of lights bring you strength, health and happiness. – Team RV Fitness</p>
          </div>
          <div className="flex items-end gap-1 shrink-0">
            <Diya />
            <Diya delay={0.3} />
            <Diya delay={0.6} />
          </div>
        </div>
      </section>
    </>
  );
};
