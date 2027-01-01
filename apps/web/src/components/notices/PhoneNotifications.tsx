import React, { useEffect, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { PUSH_CHANGED, PushStatus, disablePush, enablePush, pushStatus } from '../../services/push';

const INSTALL_HELP = 'On iPhone: tap Share, then "Add to Home Screen". Open RV Fitness from the home screen and allow notifications there.';
const BLOCKED_HELP = "Notifications are blocked for this site. Allow them in your browser's site settings, then reload the page.";

function usePhoneNotifications() {
  const [status, setStatus] = useState<PushStatus>('unavailable');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    const check = () => {
      pushStatus()
        .then((s) => live && setStatus(s))
        .catch(() => undefined);
    };
    check();
    window.addEventListener(PUSH_CHANGED, check);
    return () => {
      live = false;
      window.removeEventListener(PUSH_CHANGED, check);
    };
  }, []);

  const run = async (action: () => Promise<PushStatus>) => {
    setBusy(true);
    setError('');
    try {
      setStatus(await action());
    } catch (err: any) {
      setError(err.message || 'Could not change notifications.');
    } finally {
      setBusy(false);
    }
  };
  return {
    status,
    busy,
    error,
    turnOn: () => run(enablePush),
    turnOff: () => run(async () => {
      await disablePush();
      return 'off';
    }),
  };
}

const LATER_KEY = 'rv_push_later';
const LATER_DAYS = 14;
const askedRecently = () => {
  try {
    return Date.now() - Number(localStorage.getItem(LATER_KEY) ?? 0) < LATER_DAYS * 86400_000;
  } catch {
    return false;
  }
};

/** Dashboard card inviting people to allow phone notifications. "Not now" hides it for two weeks. */
export const PhoneNotificationsCard: React.FC = () => {
  const { status, busy, error, turnOn } = usePhoneNotifications();
  const [later, setLater] = useState(askedRecently);

  if (later || (status !== 'off' && status !== 'install')) return null;
  const hide = () => {
    setLater(true);
    try {
      localStorage.setItem(LATER_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  };

  return (
    <section aria-label="Phone notifications" className="relative rounded-2xl border border-gym-primary/40 bg-gym-primary/10 p-4 pr-12 flex flex-col sm:flex-row sm:items-center gap-3">
      <BellRing className="w-6 h-6 text-gym-primary shrink-0 hidden sm:block" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="font-heading text-white text-sm">Get gym updates on your phone</p>
        <p className="text-xs text-gym-muted mt-0.5">
          {status === 'install' ? INSTALL_HELP : 'Notices, offers and timings, even when RV Fitness is closed.'}
        </p>
        {error && <p role="alert" className="text-xs text-gym-danger mt-1">{error}</p>}
      </div>
      {status === 'off' && (
        <Button type="button" variant="primary" onClick={turnOn} isLoading={busy} className="shrink-0">
          Allow notifications
        </Button>
      )}
      <button type="button" onClick={hide} aria-label="Not now" className="absolute top-2 right-2 w-8 h-8 rounded-full text-gym-muted hover:text-white hover:bg-white/10 flex items-center justify-center">
        <X className="w-4 h-4" />
      </button>
    </section>
  );
};

/** On/off switch at the bottom of the bell menu. */
export const PhoneNotificationsSwitch: React.FC = () => {
  const { status, busy, error, turnOn, turnOff } = usePhoneNotifications();
  if (status === 'unavailable') return null;
  const on = status === 'on';
  return (
    <div className="px-4 py-3 border-t border-gym-border">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-white">Phone notifications</span>
        {(on || status === 'off') && (
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label="Phone notifications"
            disabled={busy}
            onClick={on ? turnOff : turnOn}
            className={`relative w-11 h-6 rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-gym-primary' : 'bg-gym-border'}`}
          >
            <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${on ? 'translate-x-5' : ''}`} />
          </button>
        )}
      </div>
      {status === 'blocked' && <p className="text-xs text-gym-muted mt-1">{BLOCKED_HELP}</p>}
      {status === 'install' && <p className="text-xs text-gym-muted mt-1">{INSTALL_HELP}</p>}
      {error && <p role="alert" className="text-xs text-gym-danger mt-1">{error}</p>}
    </div>
  );
};
