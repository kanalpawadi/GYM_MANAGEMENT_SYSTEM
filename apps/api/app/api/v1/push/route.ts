import { NextResponse } from 'next/server';
import { pushConfig } from '@/lib/push';

export const dynamic = 'force-dynamic'; // read the key when asked, not at build time

/**
 * GET /api/v1/push
 * The public key a browser needs to allow notifications; null until the keys are set up.
 */
export async function GET() {
  return NextResponse.json({ publicKey: pushConfig()?.publicKey ?? null }, { headers: { 'Cache-Control': 'no-store' } });
}
