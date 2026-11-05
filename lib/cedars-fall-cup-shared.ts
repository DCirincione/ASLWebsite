export const CEDARS_FALL_CUP_EVENT_ID = "38374d96-012f-4750-940b-55f0ce9a4e2b";

export type CedarsCupTeamPin = {
  id: number;
  name: string;
  player1: string;
  player2: string;
  pin: string;
  group_no: number | null;
  start_hole: number | null;
  is_manual: boolean;
};

export type CedarsCupPinRoster = {
  teams: CedarsCupTeamPin[];
  signupCount: number;
  pendingSignupCount: number;
};

export type CedarsCupNewTeam = { name: string; player1: string; player2: string };

export function parseCedarsCupNewTeam(value: unknown): CedarsCupNewTeam | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  const result = { name: "", player1: "", player2: "" };
  for (const key of ["name", "player1", "player2"] as const) {
    if (typeof body[key] !== "string") return null;
    const text = body[key].trim();
    if (!text || text.length > 150) return null;
    result[key] = text;
  }
  return result;
}
