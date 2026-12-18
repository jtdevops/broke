import { NextResponse } from "next/server";
import { buildExport } from "@/lib/export-data";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";

export const dynamic = "force-dynamic";

// Settings, Database, "Export everything": all of the signed-in user's tables, profile/AI settings and
// bank connection tokens, as one downloadable JSON file. Contains secrets; never cache it.
export async function GET() {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  try {
    const bundle = await buildExport(createAdminClient(), user.id);
    const day = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(bundle, null, 2), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="broke-export-${day}.json"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    console.error("[broke] export:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't build the export." }, { status: 500 });
  }
}
