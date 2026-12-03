import { NextResponse } from "next/server";
import { revokeItem } from "@/lib/plaid";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";

// Revokes the connection at Plaid, then either disconnects it (default: the connection row goes, its accounts and
// transactions stay as manual accounts, see migration 0035) or, with mode "delete", deletes it with its accounts and transactions (a duplicate copy).
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const { itemId, mode } = (await request.json().catch(() => ({}))) as { itemId?: string; mode?: string };
  const db = createAdminClient();
  const { data: item } = itemId ? await db.from("plaid_items").select("id, access_token, provider").eq("id", itemId).eq("user_id", user.id).maybeSingle() : { data: null };
  if (!item) return NextResponse.json({ error: "Connection not found" }, { status: 404 });

  if (!(await revokeItem(item)).ok) return NextResponse.json({ error: "Plaid couldn't remove this connection. Try again in a moment." }, { status: 502 });
  if (mode === "delete") {
    const { error } = await db.from("plaid_items").delete().eq("id", item.id);
    if (error) return NextResponse.json({ error: "Couldn't remove this connection." }, { status: 500 });
    return NextResponse.json({ ok: true });
  }
  const { error } = await db.rpc("disconnect_item", { p_item: item.id });
  if (error) return NextResponse.json({ error: "Couldn't disconnect this connection." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
