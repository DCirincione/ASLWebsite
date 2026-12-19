import { readFile } from "node:fs/promises";
import path from "node:path";

import { type NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const preview = request.nextUrl.searchParams.get("mode") === "demo";
  const [template, engine] = await Promise.all([
    readFile(path.join(process.cwd(), "app/christmas-pickleball/portal-template.html"), "utf8"),
    readFile(path.join(process.cwd(), "lib/christmas-pickleball-engine.js"), "utf8"),
  ]);
  const supabaseUrl = preview ? "" : process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const projectHost = supabaseUrl ? new URL(supabaseUrl).hostname.split(".")[0] : "";
  const config = JSON.stringify({
    adapter: preview ? "demo" : "site",
    eventId: preview ? "XMAS-PB-2026-PREVIEW" : "XMAS-PB-2026",
    authStorageKey: projectHost ? `sb-${projectHost}-auth-token` : "",
    supabaseUrl,
    supabaseKey: preview ? "" : process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  }).replaceAll("<", "\\u003c");

  const html = template
    .replace("/* __TOURNAMENT_CONFIG__ */", () => `window.ALDRICH_CONFIG = ${config};`)
    .replace("/* __TOURNAMENT_ENGINE__ */", () => engine.replace("export function", "function") +
      "\nwindow.XmasEngine = createChristmasPickleballEngine(); window.E = window.XmasEngine.E;")
    .replace(" data-preview", preview ? " data-preview" : "")
    .replace("Christmas Pickleball Tournament | Preview", preview ? "Christmas Pickleball Tournament | Preview" : "Christmas Pickleball Tournament");

  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
