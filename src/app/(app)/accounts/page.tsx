import Link from "next/link";
import { AccountsBody } from "@/components/AccountsBody";
import { Merchant } from "@/components/Merchant";
import { ConnectionActions, SyncButton } from "@/components/PlaidButtons";
import { GROUPS } from "@/lib/account-groups";
import { getUser } from "@/lib/data";
import { plural } from "@/lib/format";

type Holding = { id: string; name: string | null; ticker: string | null; type: string | null; quantity: number | null; value: number | null; cost_basis: number | null };
type Account = { id: string; name: string; official_name?: string | null; custom_name: string | null; mask: string | null; type: string; subtype: string | null; current_balance: number | null; currency: string | null; home: number | null; included: boolean; bill_cutoff_day?: number | null; sort_order?: number | null; holdings: Holding[] };
type Item = {
  id: string;
  institution_name: string | null;
  institution_logo: string | null;
  institution_color: string | null;
  last_synced_at: string | null;
  status?: string;
  error?: string | null;
  provider?: string;
  accounts: Account[];
};

// What a connection holds, so two from the same bank read apart: "Cash, credit cards and loans".
const holds = (accounts: Account[]) => {
  const ls = GROUPS.filter((g) => accounts.some((a) => a.type === g.type)).map((g, i) => (i ? g.label.toLowerCase() : g.label));
  return ls.length > 1 ? `${ls.slice(0, -1).join(", ")} and ${ls.at(-1)}` : ls[0] ?? "";
};

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

export default async function Accounts() {
  const { supabase, user } = await getUser();
  // Manual accounts (from "Add transaction") have no Plaid item; balance (migration 0014) is the starting balance less what went out.
  const [{ data }, { data: manual }, { data: rates }, { data: home }] = await Promise.all([
    supabase
      .from("plaid_items")
      .select("id, institution_name, institution_logo, institution_color, last_synced_at, status, error, provider, accounts(id, name, official_name, custom_name, mask, type, subtype, current_balance, currency, home:home_balance, included, bill_cutoff_day, sort_order, holdings(id, name, ticker, type, quantity, value, cost_basis))")
      .order("created_at"),
    supabase.from("accounts").select("id, name, custom_name, mask, type, subtype, current_balance:balance, currency, home:home_balance, included, bill_cutoff_day, sort_order").eq("manual", true).eq("user_id", user!.id),
    // The codes in the currency picker, from the rates broke already has, so a choice always has a rate.
    supabase.from("exchange_rates").select("quote").eq("base", "EUR").gte("date", new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10)),
    supabase.rpc("home_currency"),
  ]);
  const currencies = [...new Set(((rates ?? []) as { quote: string }[]).map((r) => r.quote))].sort();
  const homeCurrency = (home as string | null) ?? "USD";
  const items = (data ?? []) as unknown as Item[];
  // How far back each bank's transactions go, so a short history doesn't read as a strange month.
  const since = new Map(await Promise.all(items.map(async (i) => {
    const ids = i.accounts.map((a) => a.id);
    const { data: first } = ids.length ? await supabase.from("transactions").select("date").in("account_id", ids).order("date").limit(1) : { data: [] };
    return [i.id, (first?.[0]?.date as string | undefined) ?? null] as const;
  })));
  const manualItem = { id: "manual", institution_name: "Added by you", institution_logo: null, institution_color: null, last_synced_at: null, accounts: [] };
  const all = [
    ...items.flatMap((i) => i.accounts.map((a) => ({ ...a, item: i }))),
    ...((manual ?? []) as unknown as Account[]).map((a) => ({ ...a, holdings: [], item: manualItem })),
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex gap-2 items-start flex-wrap">
        <Link href="/accounts/add" className="btn-primary">Add account</Link>
        {!!items.length && <SyncButton />}
      </div>

      {!!all.length && (
        <AccountsBody
          accounts={all.map((a) => ({ ...a, item: { id: a.item.id, institution_name: a.item.institution_name } }))}
          currencies={currencies}
          homeCurrency={homeCurrency}
        />
      )}

      {!!items.length && (
        <div className="space-y-3">
          <div className="section-label px-1">Connections</div>
          <section className="card overflow-hidden">
            {items.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center gap-4 px-6 py-4 border-b border-line last:border-0">
                <Merchant name={item.institution_name ?? "Bank"} logo={item.institution_logo} color={item.institution_color} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    {item.institution_name ?? "Bank"}
                    {/* The badge says why, so a blip reads as a blip and not as a lost connection. */}
                    {item.status && item.status !== "ok" && (
                      <span className="text-xs font-medium text-bad border border-bad rounded-full px-2 py-0.5" title={item.error ?? undefined}>Needs attention</span>
                    )}
                  </div>
                  <div className="text-xs text-muted">
                    {item.status && item.status !== "ok"
                      ? item.status === "ITEM_LOGIN_REQUIRED" ? "Sign in to your bank again to keep syncing." : (item.error ?? "This connection stopped syncing.")
                      : `${holds(item.accounts) ? `${holds(item.accounts)} · ` : ""}${plural(item.accounts.length, "account")}${since.get(item.id) ? ` · history from ${new Date(`${since.get(item.id)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}` : ""} · synced ${item.last_synced_at ? ago(item.last_synced_at) : "never"}`}
                  </div>
                </div>
                <ConnectionActions itemId={item.id} broken={item.provider === "plaid" && !!item.status && item.status !== "ok"} name={item.institution_name ?? "this bank"} />
              </div>
            ))}
          </section>
        </div>
      )}

      {!all.length && (
        <section className="card p-10 text-center space-y-2">
          <div className="card-title">No accounts yet</div>
          <p className="text-sm text-muted">Link a bank to see balances, transactions and recurring charges, and a brokerage, 401(k) or HSA to see what you hold.</p>
        </section>
      )}
    </div>
  );
}
