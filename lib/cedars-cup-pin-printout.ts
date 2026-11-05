import type { CedarsCupTeamPin } from "@/lib/cedars-fall-cup-shared";

const clean = (value: string) => value.replace(/\s+/g, " ").trim();
const byStartingHole = (teams: CedarsCupTeamPin[]) => [...teams].sort(
  (a, b) => (a.start_hole ?? Infinity) - (b.start_hole ?? Infinity),
);

export function formatCedarsCupPinList(teams: CedarsCupTeamPin[]): string {
  const cards = byStartingHole(teams).map(team => [
    clean(team.name),
    `${clean(team.player1)} & ${clean(team.player2)}`,
    `Team PIN: ${team.pin}`,
    `Starting hole: ${team.start_hole ?? "Pending"}`,
  ].join("\n"));
  return ["CEDARS FALL CUP — TEAM PIN LIST", ...cards].join("\n\n");
}

export function formatCedarsCupPinListHtml(teams: CedarsCupTeamPin[]): string {
  const escape = (value: string) => clean(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
  const cards = byStartingHole(teams).map(team =>
    `<p><strong style="font-weight:700">${escape(team.name)}</strong><br>` +
    `${escape(team.player1)} &amp; ${escape(team.player2)}<br>` +
    `Team PIN: ${escape(team.pin)}<br>` +
    `Starting hole: ${team.start_hole ?? "Pending"}</p>`,
  );
  return `<div><p>CEDARS FALL CUP — TEAM PIN LIST</p>${cards.join("")}</div>`;
}

export function getCedarsCupPinPages(teams: CedarsCupTeamPin[]): CedarsCupTeamPin[][] {
  const sorted = byStartingHole(teams);
  const pages: CedarsCupTeamPin[][] = [];
  for (let index = 0; index < sorted.length; index += 6) pages.push(sorted.slice(index, index + 6));
  return pages;
}
