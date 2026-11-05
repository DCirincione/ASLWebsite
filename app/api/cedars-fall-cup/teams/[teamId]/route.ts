import { NextRequest, NextResponse } from "next/server";

import { getAuthenticatedProfile } from "@/lib/admin-route-auth";
import { removeCedarsCupTeam } from "@/lib/cedars-fall-cup";
import { canAccessAdminDashboard } from "@/lib/event-approval";

export const runtime = "nodejs";

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ teamId: string }> }) {
  const headers = { "cache-control": "private, no-store, max-age=0" };
  const profile = await getAuthenticatedProfile(req);
  if (!profile) return NextResponse.json({ error: "Sign in to manage teams." }, { status: 401, headers });
  if (!canAccessAdminDashboard(profile.role)) {
    return NextResponse.json({ error: "Only admins and owners can remove teams." }, { status: 403, headers });
  }
  const rawId = (await params).teamId;
  const teamId = Number(rawId);
  if (!/^\d+$/.test(rawId) || !Number.isSafeInteger(teamId) || teamId < 1) {
    return NextResponse.json({ error: "A valid team ID is required." }, { status: 400, headers });
  }
  try {
    await removeCedarsCupTeam(teamId, profile.id);
    return NextResponse.json({ ok: true }, { headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not remove the team." }, { status: 409, headers });
  }
}
