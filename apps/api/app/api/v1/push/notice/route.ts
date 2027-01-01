import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase';
import { pushConfig, sendNoticeToPhones } from '@/lib/push';

export const runtime = 'nodejs';
export const maxDuration = 60;

const fail = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status });
const bodySchema = z.object({ notice_id: z.string().uuid() });
const POSTERS = ['trainer', 'receptionist', 'manager', 'owner', 'super_admin'];

/**
 * POST /api/v1/push/notice
 * Header: Authorization: Bearer <Supabase access token>
 * Body: { notice_id }
 * Sends a notice the caller just posted to every phone that allowed notifications, once.
 */
export async function POST(request: Request) {
  try {
    const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
    if (!token) return fail(401, 'UNAUTHENTICATED', 'Please sign in first.');
    const { data: auth, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !auth?.user) return fail(401, 'UNAUTHENTICATED', 'Your session has expired. Please sign in again.');

    const { data: profile } = await supabaseAdmin.from('profiles').select('role').eq('id', auth.user.id).maybeSingle();
    if (!profile || !POSTERS.includes(profile.role)) return fail(403, 'NOT_ALLOWED', 'Only trainers and gym staff can send notifications.');

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail(400, 'VALIDATION_ERROR', 'Invalid request.');

    const config = pushConfig();
    if (!config) return fail(503, 'NOT_SET_UP', 'Phone notifications are not set up yet.');

    // Marks the notice as sent in the same step, so two clicks can't send it twice.
    const { data: notice, error } = await supabaseAdmin
      .from('notices')
      .update({ pushed_at: new Date().toISOString() })
      .eq('id', parsed.data.notice_id)
      .eq('created_by', auth.user.id)
      .is('pushed_at', null)
      .select('id, title, body')
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!notice) return fail(409, 'NOT_SENT', 'This notice was already sent, or someone else posted it.');

    return NextResponse.json({ success: true, ...(await sendNoticeToPhones(notice, config)) });
  } catch (err: any) {
    console.error('Push notice error', err?.message ?? err);
    return fail(500, 'SERVER_ERROR', 'Could not send the phone notifications.');
  }
}
