import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedProfile } from "@/lib/admin-route-auth";
import { addCedarsCupTeam } from "@/lib/cedars-fall-cup";
import { parseCedarsCupNewTeam } from "@/lib/cedars-fall-cup-shared";
import { canAccessAdminDashboard } from "@/lib/event-approval";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const headers = { "cache-control": "private, no-store, max-age=0" };
  const profile = await getAuthenticatedProfile(req);
  if (!profile) return NextResponse.json({ error: "Sign in to manage teams." }, { status: 401, headers });
  if (!canAccessAdminDashboard(profile.role)) {
    return NextResponse.json({ error: "Only admins and owners can add teams." }, { status: 403, headers });
  }
  const team = parseCedarsCupNewTeam(await req.json().catch(() => null));
  if (!team) {
    return NextResponse.json({ error: "Enter a team name and both player names, each at most 150 characters." }, { status: 400, headers });
  }
  try {
    const teamId = await addCedarsCupTeam(team, profile.id);
    return NextResponse.json({ ok: true, teamId }, { status: 201, headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not add the team." }, { status: 409, headers });
  }
}
