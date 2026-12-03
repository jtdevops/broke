import { NextResponse } from 'next/server';
import { claimAccessUrl } from '@/lib/providers/simplefin';
import { startSimpleFin } from '@/lib/sync';
import { createClient } from '@/utils/supabase/server';

// Claims a SimpleFIN Setup Token once and saves the connection as 'choose'. The response lists the bank's accounts so the
// user can pick which to add (POST /api/bank/simplefin/choose). Neither the token nor the Access URL is logged or returned.
export async function POST(request: Request) {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { token?: string };
  const token = (body.token ?? '').trim();
  if (!token) return NextResponse.json({ error: 'Paste your SimpleFIN Setup Token.' }, { status: 400 });
  try {
    const access = await claimAccessUrl(token);
    return NextResponse.json({ ok: true, ...(await startSimpleFin(user.id, access)) });
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    console.error('[broke] simplefin link:', code || 'error');
    const message = code === 'SIMPLEFIN_TOKEN'
      ? 'That does not look like a SimpleFIN Setup Token.'
      : code.startsWith('SIMPLEFIN_CLAIM')
        ? 'SimpleFIN did not accept that token. Setup Tokens work once, so make a new one at bridge.simplefin.org.'
        : code === 'SIMPLEFIN_402' || code === 'SIMPLEFIN_403'
          ? 'SimpleFIN turned that connection off. Make a new Setup Token and link again.'
          : 'Couldn’t link SimpleFIN. Try again in a moment.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
