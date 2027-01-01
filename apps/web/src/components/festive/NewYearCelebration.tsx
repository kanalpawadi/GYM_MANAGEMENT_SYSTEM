import React, { useState } from 'react';
import { X } from 'lucide-react';
import { Fireworks, createFireworksSwitch, prefersReducedMotion, todayIST } from './Fireworks';

/** New Year days, every year: 31 December to 7 January (India time). */
const FROM = '12-31';
const TO = '01-07';

/** The year being celebrated (31 Dec already greets the next one), or null outside those days. */
export const newYearBeingCelebrated = (now = new Date()): number | null => {
  const today = todayIST(now);
  const year = Number(today.slice(0, 4));
  const day = today.slice(5);
  if (day >= FROM) return year + 1;
  return day <= TO ? year : null;
};

const COLORS = ['#FDE68A', '#D4AF37', '#FFFFFF', '#60A5FA', '#A78BFA', '#FF4D8D', '#7CFFB2'];

const fireworks = createFireworksSwitch('newyear');

/** Fireworks over every page during the New Year days, rendered once for the whole app. */
export const NewYearFireworks: React.FC<{ now?: Date }> = ({ now }) => {
  const off = fireworks.useIsOff();
  if (off || !newYearBeingCelebrated(now) || prefersReducedMotion()) return null;
  return <Fireworks colors={COLORS} testId="newyear-fireworks" />;
};

// Fixed positions, so the confetti does not jump when the page re-renders.
const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  left: (i * 37 + 5) % 100,
  delay: -((i * 1.7) % 7),
  duration: 4.5 + ((i * 13) % 30) / 10,
  color: COLORS[i % COLORS.length],
  round: i % 3 === 0,
}));

/**
 * New Year greeting card: confetti falls behind the text and the year pops in digit by
 * digit. Closing it also turns the fireworks off. Hidden outside the New Year days.
 */
export const NewYearCelebration: React.FC<{ name?: string | null; now?: Date }> = ({ name, now }) => {
  const [hidden, setHidden] = useState(false);
  const year = newYearBeingCelebrated(now);

  if (!year || hidden) return null;
  const first = name?.trim().split(/\s+/)[0];

  return (
    <>
      <style>{`
        @keyframes ny-fall { from { transform: translateY(-20px) rotate(0); } to { transform: translateY(460px) rotate(720deg); } }
        @keyframes ny-pop { 0% { opacity: 0; transform: translateY(24px) scale(.4); } 70% { opacity: 1; transform: translateY(-5px) scale(1.12); } 100% { opacity: 1; transform: none; } }
        @keyframes ny-glow { 0%,100% { text-shadow: 0 0 8px rgba(212,175,55,.35); } 50% { text-shadow: 0 0 26px rgba(253,230,138,.9); } }
        .ny-confetti { animation: ny-fall linear infinite; }
        .ny-digit { display: inline-block; animation: ny-pop .7s ease-out both, ny-glow 2.4s ease-in-out 1.2s infinite; }
        @media (prefers-reduced-motion: reduce) { .ny-confetti { display: none; } .ny-digit { animation: none; } }
      `}</style>
      <section
        aria-label="Happy New Year"
        className="relative overflow-clip rounded-3xl border border-gym-primary/50 bg-gradient-to-br from-[#0b1030] via-[#0d0d14] to-[#241a06] p-5 sm:p-6"
      >
        <div className="pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" data-testid="newyear-confetti">
          {CONFETTI.map((c, i) => (
            <span
              key={i}
              className={`ny-confetti absolute top-0 w-1.5 ${c.round ? 'h-1.5 rounded-full' : 'h-3 rounded-sm'}`}
              style={{ left: `${c.left}%`, backgroundColor: c.color, animationDelay: `${c.delay}s`, animationDuration: `${c.duration}s` }}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            setHidden(true);
            fireworks.turnOff();
          }}
          aria-label="Close New Year greeting"
          className="absolute z-10 top-3 right-3 w-8 h-8 rounded-full text-gym-muted hover:text-white hover:bg-white/10 flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>
        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:pr-10">
          <div className="min-w-0 pr-8 sm:pr-0">
            <p className="text-xs font-heading text-gym-primary uppercase tracking-widest">New year, stronger you</p>
            <h2 className="text-2xl sm:text-3xl font-heading text-white uppercase tracking-wide mt-1">
              Happy <span className="text-gym-primary">New Year</span>
              {first ? `, ${first}` : ''}! 🎉
            </h2>
            <p className="text-sm text-gym-muted mt-1">Wishing you strength, good health and new personal bests in {year}. – Team RV Fitness</p>
          </div>
          <p className="shrink-0 font-heading text-5xl sm:text-6xl text-gym-primary tracking-wider" aria-hidden="true">
            {String(year).split('').map((digit, i) => (
              <span key={i} className="ny-digit" style={{ animationDelay: `${i * 0.15}s, 1.2s` }}>{digit}</span>
            ))}
          </p>
        </div>
      </section>
    </>
  );
};
