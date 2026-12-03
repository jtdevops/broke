import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";

// Inside Docker the server listens on 0.0.0.0, so request.url carries the wrong host.
// Build the return origin from the browser's Host header instead.
function originOf(request: Request) {
  const host = request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") ?? "http";
  return host ? `${proto}://${host}` : new URL(request.url).origin;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const origin = originOf(request);
  const code = searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return home(origin);
    console.error("[broke] sign-in link:", error.message);
  }
  return NextResponse.redirect(`${origin}/login?error=link`);
}

async function home(origin: string) {
  return NextResponse.redirect(`${origin}/`);
}
