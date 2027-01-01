// Phone notifications (web push) that arrive even when the website is closed.
// Needs supabase/migrations/22_phone_notifications.sql and the VAPID keys on the API.
import { supabase } from '../lib/supabase';
import { API_BASE } from './api';

/** unavailable: not set up or not supported here; install: iPhone, must be on the home screen first. */
export type PushStatus = 'unavailable' | 'install' | 'blocked' | 'off' | 'on';

/** Sent on window when notifications are turned on or off, so every switch on the page agrees. */
export const PUSH_CHANGED = 'rv-push-changed';

const supported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const isIPhone = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let keyRequest: Promise<string | null> | null = null;
/** The gym's public key from the API; null until phone notifications are set up. */
function publicKey(): Promise<string | null> {
  keyRequest ??= fetch(`${API_BASE}/push`)
    .then(async (res) => (res.ok ? ((await res.json()).publicKey ?? null) : null))
    .catch(() => null)
    .then((key) => {
      if (!key) keyRequest = null; // try again next time
      return key;
    });
  return keyRequest;
}
export const resetPushKey = () => {
  keyRequest = null;
};

const toBytes = (base64url: string) => {
  const text = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
};
const toBase64url = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

async function save(sub: PushSubscription) {
  const { keys } = sub.toJSON();
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint,
    p_p256dh: keys?.p256dh ?? '',
    p_auth: keys?.auth ?? '',
  });
  if (error) {
    throw new Error(/save_push_subscription|schema cache/i.test(error.message) ? 'This feature needs the latest database update.' : error.message);
  }
}

/** Whether this phone gets notifications. Also re-saves it, in case someone else signed in here before. */
export async function pushStatus(): Promise<PushStatus> {
  const key = await publicKey();
  if (!key) return 'unavailable';
  if (!supported()) return isIPhone() ? 'install' : 'unavailable';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission !== 'granted') return 'off';
  const sub = await currentSubscription();
  const subKey = sub?.options?.applicationServerKey;
  if (!sub || (subKey && toBase64url(subKey) !== key)) return 'off';
  await save(sub);
  return 'on';
}

/** Call from a tap: asks for permission, then registers this phone. */
export async function enablePush(): Promise<PushStatus> {
  // First, while the tap still counts: iPhones refuse the question after other work.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const key = await publicKey();
  if (!key) throw new Error('Phone notifications are not available right now. Please try again later.');
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  // Start fresh: an old registration may belong to an earlier key.
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) });
  try {
    await save(sub);
  } catch (err) {
    await sub.unsubscribe().catch(() => undefined);
    throw err;
  }
  window.dispatchEvent(new Event(PUSH_CHANGED));
  return 'on';
}

export async function disablePush(): Promise<void> {
  const sub = await currentSubscription();
  if (sub) {
    await supabase.rpc('delete_push_subscription', { p_endpoint: sub.endpoint });
    await sub.unsubscribe();
  }
  window.dispatchEvent(new Event(PUSH_CHANGED));
}

/** Before signing out: this phone stops getting the gym's notices until someone signs in. Never blocks signing out. */
export async function pausePushForSignOut(): Promise<void> {
  const work = currentSubscription()
    .then(async (sub) => {
      if (sub) await supabase.rpc('delete_push_subscription', { p_endpoint: sub.endpoint });
    })
    .catch(() => undefined);
  await Promise.race([work, new Promise((done) => setTimeout(done, 2000))]);
}

/** Sends a notice that was just posted to everyone's phone. Returns how many phones got it. */
export async function sendNoticeToPhones(noticeId: string): Promise<number> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`${API_BASE}/push/notice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
    body: JSON.stringify({ notice_id: noticeId }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error?.message || 'The server did not answer.');
  return body.sent;
}
