import { Banknote, BarChart3, Bitcoin, Car, CreditCard, Gem, HandCoins, House, Landmark, type LucideIcon } from "lucide-react";

// The account groups the Accounts page lists, in order. debt: balances arrive signed, so a debt is taken off assets.
export const GROUPS: { type: string; label: string; icon: LucideIcon; debt: boolean }[] = [
  { type: "depository", label: "Cash", icon: Landmark, debt: false },
  { type: "investment", label: "Investments", icon: BarChart3, debt: false },
  { type: "other", label: "Property and other", icon: Gem, debt: false }, // manual cars, homes, valuables (Add accounts)
  { type: "credit", label: "Credit cards", icon: CreditCard, debt: true },
  { type: "loan", label: "Loans", icon: HandCoins, debt: true },
];

// Plaid subtypes are lowercase codes ("hsa", "401k", "roth"); everything else just gets capitalised.
export const SUBTYPES: Record<string, string> = { hsa: "HSA", "401k": "401(k)", "403b": "403(b)", "457b": "457(b)", ira: "IRA", roth: "Roth IRA", "roth 401k": "Roth 401(k)", "529": "529", sep: "SEP IRA", "simple ira": "SIMPLE IRA", brokerage: "Brokerage", cd: "CD" };
// Manual accounts keep the kind picked on Add accounts as their subtype.
export const MANUAL_ICON: Record<string, LucideIcon> = { vehicle: Car, property: House, crypto: Bitcoin, cash: Banknote, other: Gem };
// Plaid's cash position inside a brokerage ("CUR:USD U S Dollar").
export const isCash = (h: { type: string | null; ticker: string | null }) => h.type === "cash" || /^(CASH|CUR:)/.test(h.ticker ?? "");
export const subtypeLabel = (s: string) => SUBTYPES[s] ?? s.charAt(0).toUpperCase() + s.slice(1);
