import { NextResponse } from "next/server";
import { importExport } from "@/lib/export-data";
import { sameOrigin } from "@/lib/setup";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";

export const dynamic = "force-dynamic";

// Settings, Database, "Import an export": replaces this user's data and settings with a broke export file.
export async function POST(request: Request) {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!sameOrigin(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { confirm?: string; data?: unknown } | null;
  if (body?.confirm !== "replace") return NextResponse.json({ error: "Not confirmed" }, { status: 400 });
  try {
    const result = await importExport(createAdminClient(), user.id, body.data);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    console.error("[broke] import:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't import that file." }, { status: 400 });
  }
}
