import { getSupabaseServiceRole } from "@/lib/admin-route-auth";
import { CEDARS_FALL_CUP_EVENT_ID, type CedarsCupNewTeam, type CedarsCupPinRoster, type CedarsCupTeamPin } from "@/lib/cedars-fall-cup-shared";

export async function loadCedarsCupPinRoster(sync = false): Promise<CedarsCupPinRoster> {
  const client = getSupabaseServiceRole();
  if (!client) throw new Error("Server Supabase access is not configured.");

  if (sync) {
    const { error } = await client.rpc("cup_sync_event_roster");
    if (error) throw new Error(error.message || "Could not refresh the event roster.");
  }

  const [pins, submissions, access] = await Promise.all([
    client.rpc("cup_admin_team_pins"),
    client.from("event_submissions").select("id").eq("event_id", CEDARS_FALL_CUP_EVENT_ID),
    client.from("cup_team_access").select("id,event_submission_id,removed_at"),
  ]);
  if (pins.error) throw new Error(pins.error.message || "Could not load team PINs.");
  if (submissions.error) throw new Error(submissions.error.message || "Could not count event signups.");
  if (access.error) throw new Error(access.error.message || "Could not load tournament team details.");

  const accessBySignup = new Map((access.data ?? []).filter(row => row.event_submission_id).map(row => [row.event_submission_id, row]));
  const accessById = new Map((access.data ?? []).map(row => [row.id, row]));
  const activeSignups = (submissions.data ?? []).filter(row => !accessBySignup.get(row.id)?.removed_at);
  const teams = ((pins.data ?? []) as Omit<CedarsCupTeamPin, "is_manual">[]).map(team => ({
    ...team, is_manual: accessById.get(team.id)?.event_submission_id == null,
  }));
  return {
    teams,
    signupCount: activeSignups.length,
    pendingSignupCount: activeSignups.filter(row => !accessBySignup.has(row.id)).length,
  };
}

export async function addCedarsCupTeam(team: CedarsCupNewTeam, actorId: string): Promise<number> {
  const client = getSupabaseServiceRole();
  if (!client) throw new Error("Server Supabase access is not configured.");
  const { data, error } = await client.rpc("cup_admin_add_team", {
    p_name: team.name, p_player1: team.player1, p_player2: team.player2, p_actor: actorId,
  });
  if (error) throw new Error(error.message || "Could not add the team.");
  return Number(data);
}

export async function removeCedarsCupTeam(teamId: number, actorId: string): Promise<void> {
  const client = getSupabaseServiceRole();
  if (!client) throw new Error("Server Supabase access is not configured.");
  const { error } = await client.rpc("cup_admin_remove_team", { p_team: teamId, p_actor: actorId });
  if (error) throw new Error(error.message || "Could not remove the team.");
}
