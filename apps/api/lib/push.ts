import { sendNotification } from 'web-push';
import { supabaseAdmin } from '@/lib/supabase';
import { allowedOrigins } from '@/middleware';

/** Phone notifications (web push). The two VAPID keys identify this gym to Google, Apple and Mozilla. */
export function pushConfig() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  // The push services want a contact address: the website, unless one is set.
  const subject =
    process.env.VAPID_SUBJECT?.trim() || allowedOrigins().find((o) => o.startsWith('https://')) || 'mailto:noreply@example.com';
  return { publicKey, privateKey, subject };
}

// Addresses come from users' browsers, so only real push services are ever contacted.
const PUSH_HOSTS = ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];
export function isPushService(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/** The notice board in the panel each role uses. */
export const noticesPathFor = (role: string) =>
  role === 'member' ? '/portal/notices' : role === 'trainer' ? '/trainer/notices' : '/admin/notices';

interface Row {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  profiles: { role: string; approval_status: string | null } | null;
}

const PAGE = 1000;
const AT_ONCE = 50;

async function allPhones(): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth, profiles!inner(role, approval_status)')
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as unknown as Row[]));
    if (!data || data.length < PAGE) return rows;
  }
}

/** Sends a notice to every phone of the people who can read the notice board. */
export async function sendNoticeToPhones(
  notice: { id: string; title: string; body: string },
  vapidDetails: { publicKey: string; privateKey: string; subject: string },
): Promise<{ sent: number; failed: number }> {
  const phones = (await allPhones()).filter((p) => {
    const role = p.profiles?.role;
    if (!role || role === 'visitor' || !isPushService(p.endpoint)) return false;
    return role !== 'member' || (p.profiles?.approval_status ?? 'approved') === 'approved';
  });

  let sent = 0;
  let failed = 0;
  const gone: string[] = [];
  for (let i = 0; i < phones.length; i += AT_ONCE) {
    await Promise.all(
      phones.slice(i, i + AT_ONCE).map(async (p) => {
        const payload = JSON.stringify({
          title: notice.title,
          body: notice.body.slice(0, 200),
          tag: `notice-${notice.id}`,
          url: noticesPathFor(p.profiles!.role),
        });
        try {
          await sendNotification({ endpoint: p.endpoint, keys: { p256dh: p.p256dh, auth: p.auth } }, payload, {
            vapidDetails,
            TTL: 24 * 3600, // phones that are off get it when they come back within a day
            urgency: 'high',
            timeout: 10_000,
          });
          sent++;
        } catch (err: any) {
          failed++;
          // The person removed the permission or the browser: forget this phone.
          if (err?.statusCode === 404 || err?.statusCode === 410) gone.push(p.id);
          else console.error('Push failed', err?.statusCode ?? err?.message);
        }
      }),
    );
  }
  for (let i = 0; i < gone.length; i += 100) {
    await supabaseAdmin.from('push_subscriptions').delete().in('id', gone.slice(i, i + 100));
  }
  return { sent, failed };
}
