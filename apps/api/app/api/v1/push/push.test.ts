import { createECDH, randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  user: { id: 'owner-1' } as { id: string } | null,
  role: 'owner',
  notices: [] as any[],
  phones: [] as any[],
}));
const send = vi.hoisted(() => vi.fn());
vi.mock('web-push', () => ({ sendNotification: send }));

/** Tiny in-memory stand-in for the three tables the sender uses. */
vi.mock('@/lib/supabase', () => {
  const from = (name: string) => {
    const filters: ((r: any) => boolean)[] = [];
    let patch: any = null;
    let remove = false;
    let range: [number, number] = [0, Infinity];
    const source = () => (name === 'profiles' ? [{ id: db.user?.id, role: db.role }] : name === 'notices' ? db.notices : db.phones);
    const run = () => {
      const rows = source().filter((r) => filters.every((f) => f(r))).slice(range[0], range[1] + 1);
      if (patch) rows.forEach((r) => Object.assign(r, patch));
      if (remove) db.phones = db.phones.filter((p) => !rows.includes(p));
      return rows;
    };
    const q: any = {
      select: () => q,
      order: () => q,
      update: (p: any) => ((patch = p), q),
      delete: () => ((remove = true), q),
      eq: (k: string, v: any) => (filters.push((r) => r[k] === v), q),
      is: (k: string, v: any) => (filters.push((r) => (r[k] ?? null) === v), q),
      in: (k: string, v: any[]) => (filters.push((r) => v.includes(r[k])), q),
      range: (a: number, b: number) => ((range = [a, b]), q),
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (done: any) => Promise.resolve({ data: run(), error: null }).then(done),
    };
    return q;
  };
  return {
    supabaseAdmin: {
      from,
      auth: { getUser: async () => (db.user ? { data: { user: db.user }, error: null } : { data: { user: null }, error: { message: 'bad' } }) },
    },
  };
});

import { GET } from './route';
import { POST } from './notice/route';
import { isPushService } from '@/lib/push';

const NOTICE = '11111111-1111-4111-8111-111111111111';
const phone = (id: string, role = 'member', approval_status: string | null = 'approved', endpoint = `https://fcm.googleapis.com/fcm/send/${id}`) => ({
  id, endpoint, p256dh: 'key', auth: 'secret', profiles: { role, approval_status },
});
const post = (body: unknown = { notice_id: NOTICE }, token: string | null = 't') =>
  POST(new Request('http://localhost/api/v1/push/notice', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }));
const sentTo = () => send.mock.calls.map(([sub]) => sub.endpoint.split('/').pop()).sort();

beforeEach(() => {
  process.env.VAPID_PUBLIC_KEY = 'public';
  process.env.VAPID_PRIVATE_KEY = 'private';
  db.user = { id: 'owner-1' };
  db.role = 'owner';
  db.notices = [{ id: NOTICE, title: 'Happy New Year!', body: 'Stronger in 2027', created_by: 'owner-1', pushed_at: null }];
  db.phones = [phone('a'), phone('b', 'trainer'), phone('c', 'owner')];
  send.mockReset().mockResolvedValue({ statusCode: 201 });
});

describe('phone notifications', () => {
  it('gives browsers only the public key, or null before setup', async () => {
    expect(await (await GET()).json()).toEqual({ publicKey: 'public' });
    delete process.env.VAPID_PRIVATE_KEY;
    expect(await (await GET()).json()).toEqual({ publicKey: null });
  });

  it('sends the notice to every phone, opening the right notice board', async () => {
    const res = await post();
    expect(await res.json()).toEqual({ success: true, sent: 3, failed: 0 });
    const byPhone = Object.fromEntries(send.mock.calls.map(([sub, payload]) => [sub.endpoint.split('/').pop(), JSON.parse(payload)]));
    expect(byPhone.a).toEqual({ title: 'Happy New Year!', body: 'Stronger in 2027', tag: `notice-${NOTICE}`, url: '/portal/notices' });
    expect(byPhone.b.url).toBe('/trainer/notices');
    expect(byPhone.c.url).toBe('/admin/notices');
  });

  it('reaches everyone when there are more than 1000 phones', async () => {
    db.phones = Array.from({ length: 1003 }, (_, i) => phone(`p${i}`));
    expect((await (await post()).json()).sent).toBe(1003);
  });

  it('a notice is sent only once', async () => {
    await post();
    expect((await post()).status).toBe(409);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('skips members who are not approved and addresses that are not a push service', async () => {
    db.phones.push(phone('pending', 'member', 'pending'), phone('visitor', 'visitor'), phone('evil', 'member', 'approved', 'https://169.254.169.254/evil'));
    await post();
    expect(sentTo()).toEqual(['a', 'b', 'c']);
    expect(isPushService('https://web.push.apple.com/x')).toBe(true);
    expect(isPushService('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(isPushService('https://fcm.googleapis.com.evil.com/x')).toBe(false);
    expect(isPushService('http://fcm.googleapis.com/x')).toBe(false);
  });

  it('forgets phones that removed the permission, and keeps ones with a temporary problem', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    send.mockImplementation(async (sub: any) => {
      if (sub.endpoint.endsWith('/a')) throw Object.assign(new Error('gone'), { statusCode: 410 });
      if (sub.endpoint.endsWith('/b')) throw Object.assign(new Error('busy'), { statusCode: 503 });
    });
    expect(await (await post()).json()).toMatchObject({ sent: 1, failed: 2 });
    expect(db.phones.map((p) => p.id)).toEqual(['b', 'c']);
  });

  it('refuses strangers, members and other people’s notices', async () => {
    expect((await post(undefined, null)).status).toBe(401);
    db.role = 'member';
    expect((await post()).status).toBe(403);
    db.role = 'manager';
    db.user = { id: 'someone-else' };
    expect((await post()).status).toBe(409);
    db.user = null;
    expect((await post()).status).toBe(401);
    expect(send).not.toHaveBeenCalled();
  });

  it('before the keys are set up nothing is sent or marked as sent', async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    expect((await post()).status).toBe(503);
    expect(db.notices[0].pushed_at).toBeNull();
  });

  it('the real web-push library accepts what we send (encrypted, signed)', async () => {
    const real = await vi.importActual<typeof import('web-push')>('web-push');
    expect(real.sendNotification).toBeTypeOf('function');
    const browser = createECDH('prime256v1');
    browser.generateKeys();
    Object.assign(db.phones[0], { p256dh: browser.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') });
    const keys = real.generateVAPIDKeys();
    process.env.VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    await post();
    const [sub, payload, options] = send.mock.calls[0];
    const request = real.generateRequestDetails(sub, payload, options);
    expect(request.headers).toMatchObject({ 'Content-Encoding': 'aes128gcm', Urgency: 'high', TTL: 86400 });
    expect(String(request.headers.Authorization)).toContain(keys.publicKey);
    expect(String(request.body)).not.toContain('Happy New Year');
  });
});
