import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { NoticeBoard } from './NoticeBoard';
import { PhoneNotificationsCard, PhoneNotificationsSwitch } from './PhoneNotifications';
import { pausePushForSignOut, resetPushKey } from '../../services/push';
import { makeProfile, seed, signInAs, table } from '../../test/supabaseMock';
import { renderPortal } from '../../test/renderPortal';

const KEY = 'AQID'; // bytes 1, 2, 3
const member = makeProfile('member', { id: 'asha', approval_status: 'approved' });
let sub: any = null;
let permission = 'default';
let answer = 'granted';
let apiKey: string | null = KEY;
let sendReply: { status: number; body: unknown };
const order: string[] = [];

const makeSub = () => ({
  endpoint: 'https://fcm.googleapis.com/fcm/send/phone1',
  options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer },
  toJSON: () => ({ keys: { p256dh: 'phone-key', auth: 'phone-auth' } }),
  unsubscribe: vi.fn(async () => {
    sub = null;
    return true;
  }),
});

beforeEach(() => {
  sub = null;
  permission = 'default';
  answer = 'granted';
  apiKey = KEY;
  sendReply = { status: 200, body: { success: true, sent: 12, failed: 0 } };
  order.length = 0;
  localStorage.clear();
  resetPushKey();
  const reg = {
    pushManager: {
      getSubscription: async () => sub,
      subscribe: vi.fn(async () => {
        order.push('subscribe');
        return (sub = makeSub());
      }),
    },
  };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => reg, register: async () => reg, ready: Promise.resolve(reg) } });
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', {
    get permission() {
      return permission;
    },
    requestPermission: async () => {
      order.push('ask');
      return (permission = answer);
    },
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    String(url).endsWith('/push/notice')
      ? new Response(JSON.stringify(sendReply.body), { status: sendReply.status })
      : new Response(JSON.stringify({ publicKey: apiKey })),
  );
});

describe('Phone notifications', () => {
  it('one tap allows notifications and saves this phone', async () => {
    signInAs(member);
    render(<PhoneNotificationsCard />);
    await userEvent.setup().click(await screen.findByRole('button', { name: /allow notifications/i }));
    await waitFor(() => expect(table('push_subscriptions')).toEqual([
      { user_id: 'asha', endpoint: 'https://fcm.googleapis.com/fcm/send/phone1', p256dh: 'phone-key', auth: 'phone-auth' },
    ]));
    expect(order).toEqual(['ask', 'subscribe']);
    await waitFor(() => expect(screen.queryByRole('region', { name: /phone notifications/i })).not.toBeInTheDocument());
  });

  it('stays hidden until the gym has set up the keys', async () => {
    apiKey = null;
    signInAs(member);
    render(<><PhoneNotificationsCard /><PhoneNotificationsSwitch /></>);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/phone notifications|gym updates/i)).not.toBeInTheDocument();
  });

  it('"Not now" hides the card on the next visit too', async () => {
    signInAs(member);
    const { unmount } = render(<PhoneNotificationsCard />);
    await userEvent.setup().click(await screen.findByRole('button', { name: /not now/i }));
    unmount();
    render(<PhoneNotificationsCard />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('button', { name: /allow notifications/i })).not.toBeInTheDocument();
  });

  it('the switch turns notifications off and removes this phone', async () => {
    permission = 'granted';
    sub = makeSub();
    signInAs(member);
    render(<PhoneNotificationsSwitch />);
    const toggle = await screen.findByRole('switch', { name: /phone notifications/i });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(table('push_subscriptions')).toHaveLength(1);
    await userEvent.setup().click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    expect(table('push_subscriptions')).toHaveLength(0);
    expect(sub).toBeNull();
  });

  it('explains what to do when notifications are blocked', async () => {
    permission = 'denied';
    signInAs(member);
    render(<PhoneNotificationsSwitch />);
    expect(await screen.findByText(/blocked for this site/i)).toBeInTheDocument();
  });

  it('on an iPhone browser it explains Add to Home Screen', async () => {
    vi.unstubAllGlobals();
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
    signInAs(member);
    render(<PhoneNotificationsCard />);
    expect(await screen.findByText(/add to home screen/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /allow notifications/i })).not.toBeInTheDocument();
  });

  it('signing out stops notices on this phone', async () => {
    sub = makeSub();
    signInAs(member);
    seed('push_subscriptions', [{ user_id: 'asha', endpoint: sub.endpoint }]);
    await pausePushForSignOut();
    expect(table('push_subscriptions')).toHaveLength(0);
  });
});

describe('Posting a notice', () => {
  const postNotice = async () => {
    signInAs(makeProfile('owner', { id: 'owner' }));
    renderPortal(<Routes><Route path="*" element={<NoticeBoard />} /></Routes>);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/^title/i), 'Happy New Year!');
    await user.type(screen.getByLabelText(/^notice$/i), 'Stronger in 2027');
    await user.click(screen.getByRole('button', { name: /post notice/i }));
  };

  it('sends it to the phones and says how many got it', async () => {
    await postNotice();
    expect(await screen.findByRole('status')).toHaveTextContent('Notice posted and sent to 12 phones.');
    const call = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith('/push/notice'))!;
    expect(JSON.parse(call[1]!.body as string)).toEqual({ notice_id: table('notices')[0].id });
  });

  it('the notice is still posted when phones cannot be reached', async () => {
    sendReply = { status: 503, body: { error: { message: 'Phone notifications are not set up yet.' } } };
    await postNotice();
    expect(await screen.findByRole('status')).toHaveTextContent(/notice posted\. phone notifications were not sent: .*not set up yet/i);
    expect(table('notices')).toHaveLength(1);
  });
});

describe('Service worker', () => {
  const load = (windows: any[] = []) => {
    const on: Record<string, (e: any) => void> = {};
    const self = {
      addEventListener: (name: string, fn: any) => (on[name] = fn),
      registration: { showNotification: vi.fn(async () => undefined) },
      clients: { matchAll: async () => windows, openWindow: vi.fn(async () => undefined) },
      location: { origin: 'https://gym.test' },
    };
    new Function('self', readFileSync('public/sw.js', 'utf8'))(self);
    const fire = async (name: string, event: any) => {
      let work: unknown;
      on[name]({ ...event, waitUntil: (p: unknown) => (work = p) });
      await work;
    };
    return { self, fire };
  };
  const tap = (url?: string) => ({ notification: { close: vi.fn(), data: url ? { url } : undefined } });

  it('shows the notice when it arrives, and opens it on a tap', async () => {
    const { self, fire } = load();
    await fire('push', { data: { json: () => ({ title: 'Happy New Year!', body: 'Hi', tag: 't', url: '/portal/notices' }) } });
    expect(self.registration.showNotification).toHaveBeenCalledWith('Happy New Year!', expect.objectContaining({ body: 'Hi', tag: 't', data: { url: '/portal/notices' } }));
    await fire('notificationclick', tap('/portal/notices'));
    expect(self.clients.openWindow).toHaveBeenCalledWith('https://gym.test/portal/notices');
  });

  it('never opens another website, and meal reminders still open the dashboard', async () => {
    const { self, fire } = load();
    await fire('notificationclick', tap('https://evil.test/'));
    expect(self.clients.openWindow).not.toHaveBeenCalled();
    await fire('notificationclick', tap());
    expect(self.clients.openWindow).toHaveBeenCalledWith('/portal/dashboard');
  });
});
