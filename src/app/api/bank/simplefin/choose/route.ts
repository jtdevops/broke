import { NextResponse } from 'next/server';
import type { Choice } from '@/lib/simplefin-picks';
import { finishSimpleFin, simplefinChoices } from '@/lib/sync';
import { createAdminClient } from '@/utils/supabase/admin';
import { createClient } from '@/utils/supabase/server';

// A SimpleFIN connection still waiting for its account choices. GET lists the bank's accounts and what each can become.
// POST saves the choices and runs the first sync. Neither the Access URL nor the Setup Token is returned or logged.

async function waiting(userId: string, itemId: string) {
  const { data, error } = await createAdminClient().from('plaid_items').select('id, access_token').eq('id', itemId).eq('user_id', userId).eq('provider', 'simplefin').eq('status', 'choose').maybeSingle();
  if (error) throw error;
  return data as { id: string; access_token: string | null } | null;
}

export async function GET(request: Request) {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const itemId = new URL(request.url).searchParams.get('itemId') ?? '';
  const item = await waiting(user.id, itemId);
  if (!item?.access_token) return NextResponse.json({ error: 'That connection is not waiting for account choices.' }, { status: 404 });
  try {
    return NextResponse.json({ ok: true, ...(await simplefinChoices(item.id, user.id, item.access_token)) });
  } catch (e) {
    console.error('[broke] simplefin choices:', (e as { code?: string }).code ?? 'error');
    return NextResponse.json({ error: "Couldn't reach SimpleFIN. Try again in a moment." }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { itemId?: unknown; choices?: unknown };
  if (typeof body.itemId !== 'string' || !Array.isArray(body.choices)) return NextResponse.json({ error: 'Choose what to do with each account.' }, { status: 400 });
  const choices = body.choices.filter((c): c is Choice => !!c && typeof c === 'object' && typeof (c as Choice).id === 'string' && typeof (c as Choice).target === 'string');
  try {
    return NextResponse.json({ ok: true, ...(await finishSimpleFin(user.id, body.itemId, choices)) });
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    console.error('[broke] simplefin choose:', code || 'error');
    if (code === 'PICK' || code === 'PICK_NOT_FOUND') return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    return NextResponse.json({ error: "Couldn't add those accounts. Try again in a moment." }, { status: 500 });
  }
}
