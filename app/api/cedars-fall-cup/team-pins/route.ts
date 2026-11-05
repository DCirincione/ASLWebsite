import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedProfile } from "@/lib/admin-route-auth";
import { loadCedarsCupPinRoster } from "@/lib/cedars-fall-cup";
import { canAccessAdminDashboard } from "@/lib/event-approval";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function respond(req: NextRequest, sync: boolean) {
  const headers = { "cache-control": "private, no-store, max-age=0" };
  const profile = await getAuthenticatedProfile(req);
  if (!profile) return NextResponse.json({ error: "Sign in to view team PINs." }, { status: 401, headers });
  if (!canAccessAdminDashboard(profile.role)) {
    return NextResponse.json({ error: "Only admins and owners can view team PINs." }, { status: 403, headers });
  }

  try {
    return NextResponse.json(await loadCedarsCupPinRoster(sync), { headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load the team PINs.";
    return NextResponse.json({ error: message }, { status: 500, headers });
  }
}

export async function GET(req: NextRequest) {
  return respond(req, false);
}

export async function POST(req: NextRequest) {
  return respond(req, true);
}
