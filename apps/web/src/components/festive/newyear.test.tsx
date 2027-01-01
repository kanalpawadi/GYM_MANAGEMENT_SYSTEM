import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NewYearCelebration, NewYearFireworks, newYearBeingCelebrated } from './NewYearCelebration';

const DURING = new Date('2027-01-01T10:00:00+05:30');
const AFTER = new Date('2027-01-08T00:30:00+05:30');

const Page: React.FC<{ name?: string; now: Date }> = ({ name, now }) => (
  <>
    <NewYearFireworks now={now} />
    <NewYearCelebration name={name} now={now} />
  </>
);

beforeEach(() => {
  sessionStorage.clear();
  const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
});
afterEach(() => vi.restoreAllMocks());

describe('New Year celebration', () => {
  it('runs 31 December to 7 January every year (India time) and greets the right year', () => {
    expect(newYearBeingCelebrated(new Date('2026-12-30T23:59:00+05:30'))).toBeNull();
    expect(newYearBeingCelebrated(new Date('2026-12-31T00:01:00+05:30'))).toBe(2027);
    expect(newYearBeingCelebrated(new Date('2027-01-01T00:01:00+05:30'))).toBe(2027);
    expect(newYearBeingCelebrated(new Date('2027-01-07T23:59:00+05:30'))).toBe(2027);
    expect(newYearBeingCelebrated(AFTER)).toBeNull();
    expect(newYearBeingCelebrated(new Date('2027-12-31T12:00:00+05:30'))).toBe(2028);
  });

  it('shows the greeting with the name and year, and fireworks that never block taps', () => {
    render(<Page name="Prashant Kanal" now={DURING} />);
    expect(screen.getByRole('heading', { name: /happy\s*new year.*prashant/i })).toBeInTheDocument();
    expect(screen.getByText(/personal bests in 2027/i)).toBeInTheDocument();
    expect(screen.getByTestId('newyear-fireworks')).toHaveClass('pointer-events-none');
    expect(screen.getByTestId('newyear-confetti')).toHaveClass('pointer-events-none');
  });

  it('closing the greeting also stops the fireworks, and they stay off on the next page', async () => {
    const { unmount } = render(<Page now={DURING} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /close new year greeting/i }));
    expect(screen.queryByRole('region', { name: /happy new year/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('newyear-fireworks')).not.toBeInTheDocument();
    unmount();
    render(<Page now={DURING} />);
    expect(screen.queryByTestId('newyear-fireworks')).not.toBeInTheDocument();
  });

  it('shows nothing after the New Year days', () => {
    const { container } = render(<Page name="Prashant" now={AFTER} />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId('newyear-fireworks')).not.toBeInTheDocument();
  });

  it('no fireworks for people who turned off motion in their phone settings', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((q) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} }) as never);
    render(<Page now={DURING} />);
    expect(screen.getByRole('heading', { name: /happy\s*new year/i })).toBeInTheDocument();
    expect(screen.queryByTestId('newyear-fireworks')).not.toBeInTheDocument();
  });
});
