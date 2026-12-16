import { NextResponse } from "next/server";
import { saveFoundRecurring } from "@/lib/recurring-save";
import { saveRefunds } from "@/lib/refunds-save";
import { reconcilePastCardStatements } from "@/lib/card-statement-sync";
import { createClient } from "@/utils/supabase/server";

// Finds charges and pay that repeat in the signed-in user's own transactions. Called after a statement import.
export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  // A charge an insurer or a shop paid back is the same money twice: marked so neither side counts.
  const refunds = await saveRefunds(user.id).catch(() => ({ marked: 0 }));
  // Card payments found here settle card statements: save the streams first, then reconcile past periods from them.
  const found = await saveFoundRecurring(user.id);
  const reconciled = await reconcilePastCardStatements(supabase, user.id).catch(() => null);
  return NextResponse.json({ ...found, refunds, reconciled });
}
