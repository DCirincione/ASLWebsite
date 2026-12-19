import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getSupabaseServiceRole, isAdminOrOwner } from "@/lib/admin-route-auth";
import { createChristmasPickleballEngine } from "@/lib/christmas-pickleball-engine";

const { E, report } = createChristmasPickleballEngine();
const eventId = "XMAS-PB-2026";
const eventDate = "2026-12-19";
const safeId = /^[A-Za-z0-9_-]{1,100}$/;
const tokenPattern = /^[a-f0-9]{64}$/;
const pinPattern = /^\d{4}$/;
const imagePattern = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const headers = { "Cache-Control": "private, no-store" };

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function json(data, status = 200) {
  return NextResponse.json(data, { status, headers });
}

async function data(query) {
  const result = await query;
  if (!result.error) return result.data;
  const { code, message } = result.error;
  if (/stale tournament version/i.test(message)) throw new RequestError("stale tournament version", 409);
  if (/team session expired/i.test(message)) throw new RequestError(message, 401);
  if (code === "23505") throw new RequestError("That PIN is already in use.", 409);
  if (["42P01", "PGRST202", "PGRST205"].includes(code)) {
    throw new RequestError("The live tournament database has not been set up yet.", 503);
  }
  throw new Error(message);
}

function cleanDocument(doc) {
  if (doc?.schema !== E.SCHEMA || !doc.settings || !doc.playoffs || !doc.giveaway || !doc.tv || !doc.clock ||
      !Array.isArray(doc.teams) || doc.teams.length > 100 || !Array.isArray(doc.games) ||
      doc.games.length > 600 || !doc.teams.every(t => typeof t?.id === "string" && safeId.test(t.id) &&
        typeof t.name === "string" && t.name.trim() && t.name.length <= 150 &&
        E.DIVS.includes(t.div) && t.checkin && Array.isArray(t.players) && t.players.length === 2 &&
        t.players.every(p => typeof p?.name === "string" && p.name.trim() && p.name.length <= 150)) ||
      new Set(doc.teams.map(t => t.id)).size !== doc.teams.length ||
      !doc.games.every(g => typeof g?.id === "string" && safeId.test(g.id) && g.rules && Array.isArray(g.reports)) ||
      new Set(doc.games.map(g => g.id)).size !== doc.games.length) {
    throw new RequestError("The tournament file is missing valid teams, games, or settings.");
  }
  delete doc.settings.adminCode;
  delete doc.settings.staffCode;
  for (const team of doc.teams) delete team.pin;
  doc.meta = { ...doc.meta, eventId, date: eventDate };
  return doc;
}

function publicDocument(doc, teamId) {
  if (!doc) return null;
  const { schema, version, meta, settings, games, playoffs, overrides, giveaway, tv, announce, clock, lastLocked, fifty } = doc;
  const displayName = name => {
    const parts = (name || "").trim().split(/\s+/);
    return parts.length > 1 ? `${parts[0]} ${parts.at(-1)[0]}.` : parts[0];
  };
  return {
    schema, version, meta, settings, games, playoffs, overrides, tv, announce, clock, lastLocked,
    fifty: { winner: fifty?.winner ? { name: displayName(fifty.winner.name) } : null, sales: [] },
    giveaway: {
      timer: giveaway.timer,
      prize: giveaway.prize,
      draws: giveaway.draws.map(({ id, at, name, coal, prize, voided }) => ({
        id, at, name: displayName(name), coal, prize, voided,
      })),
      entries: giveaway.entries.map(({ amount }) => ({ amount })),
    },
    teams: doc.teams.map(team => {
      const own = team.id === teamId;
      const showPhoto = own || team.photoApproved;
      return {
        id: team.id, name: team.name, div: team.div, pool: team.pool, rating: team.rating, status: team.status,
        photoApproved: team.photoApproved, photoV: showPhoto ? team.photoV : 0,
        photoMsg: showPhoto ? team.photoMsg : "",
        checkin: { here: team.checkin.here },
        players: team.players.map(player => own
          ? { name: player.name, u18: player.u18, boxWaiver: player.boxWaiver,
              aldrichWaiver: player.aldrichWaiver, guardian: player.guardian, waiverSig: !!player.waiverSig }
          : { name: player.name }),
      };
    }),
  };
}

const scoreNumber = n => Number.isInteger(n) && n >= 0 && n <= 200;

function applyPlayerAction(doc, teamId, action) {
  const team = E.team(doc, teamId);
  if (!E.active(team)) throw new RequestError("This team is no longer active.", 403);
  if (action?.type === "score") {
    if (!team.players.some(p => p.waiverSig || (p.boxWaiver && p.aldrichWaiver && (!p.u18 || p.guardian)))) {
      throw new RequestError("Sign a player waiver before reporting a score.");
    }
    const game = doc.games.find(item => item.id === action.gameId && item.status !== "void");
    if (!game) throw new RequestError("That game is unavailable.");
    const score = action.score;
    const valid = game.bestOf === 3
      ? Array.isArray(score?.sets) && score.sets.length >= 2 && score.sets.length <= 3 &&
        score.sets.every(set => Array.isArray(set) && set.length === 2 && set.every(scoreNumber))
      : scoreNumber(score?.a) && scoreNumber(score?.b);
    if (!valid) throw new RequestError("Enter a complete, valid score.");
    let outcome;
    try {
      outcome = report(doc, game.id, score, { kind: "team", teamId });
    } catch (error) {
      throw new RequestError(error.message);
    }
    E.resolveBracket(doc);
    return { area: "scores", label: outcome === "locked" ? "Confirmed score" : "Reported score", gameId: game.id };
  }
  if (action?.type === "waiver") {
    const player = Number.isInteger(action.index) && team.players[action.index];
    const name = typeof action.name === "string" ? action.name.trim() : "";
    if (!player || player.waiverSig || name.length > 150 || name.split(/\s+/).length < 2 ||
        typeof action.image !== "string" || action.image.length > 150000 ||
        !action.image.startsWith("data:image/png;") || !imagePattern.test(action.image) ||
        action.agreed !== true || (player.u18 && action.guardian !== true)) {
      throw new RequestError("Enter a valid signature and agreement. A parent or guardian must sign for a minor.");
    }
    player.waiverSig = {
      name, team: team.name, at: Date.now(), img: action.image, v: "v2 · Dec 19, 2026",
      guardian: action.guardian === true,
    };
    player.boxWaiver = true;
    player.aldrichWaiver = true;
    if (action.guardian === true) {
      player.u18 = true;
      player.guardian = true;
    }
    return { area: "checkin", label: "Signed a player waiver" };
  }
  throw new RequestError("Unknown player action.");
}

function photoAction(doc, teamId, admin, action) {
  const team = E.team(doc, action?.teamId);
  if (!team || (!admin && (team.id !== teamId || !E.active(team)))) throw new RequestError("This team photo is unavailable.", 403);
  const { icon, card, message } = action;
  if (typeof message !== "string" || message.length > 70) throw new RequestError("Enter a message of 70 characters or fewer.");
  const hasPhoto = action.type === "photo" && icon !== null;
  if (hasPhoto && (typeof icon !== "string" || icon.length > 200000 || !imagePattern.test(icon) ||
      typeof card !== "string" || card.length > 1300000 || !imagePattern.test(card))) {
    throw new RequestError("This photo is too large or is not a supported image.");
  }
  if (action.type === "photo" && !admin && !hasPhoto) throw new RequestError("Select a photo.");
  team.photoMsg = message;
  team.photoApproved = admin && (action.type === "photo" ? hasPhoto : team.photoApproved);
  if (action.type === "photo") team.photoV = hasPhoto ? (team.photoV || 0) + 1 : 0;
  return action.type === "photo" ? { teamId: team.id, icon, card: card ?? null } : null;
}

async function signupFeed(db) {
  const events = await data(db.from("events").select("id,title").eq("start_date", eventDate));
  const matching = events.filter(({ title }) => /\bchristmas\b/i.test(title) && /\bpickleball\b/i.test(title));
  if (matching.length !== 1) {
    throw new RequestError("The signup feed needs one Christmas Pickleball event dated December 19, 2026. You can add teams or import a roster in the desk meantime.");
  }
  const rows = await data(db.from("event_submissions").select("id,name,email,answers").eq("event_id", matching[0].id).order("created_at"));
  return rows.map(({ id, name, email, answers }) => {
    const { team_name: teamName, teammate_full_name: teammate, division } = answers ?? {};
    const cleanDivision = typeof division === "string" ? division.trim() : "";
    if (![name, teamName, teammate].every(value => typeof value === "string" && value.trim()) ||
        !/^(competitive|casual)\b/i.test(cleanDivision)) {
      throw new RequestError("A signup is missing a team name, teammate name, or Competitive/Casual division. Check the registration fields or import the roster.");
    }
    return {
      registrationId: id, teamName: teamName.trim(), division: cleanDivision, email,
      rating: 0, players: [{ name: name.trim() }, { name: teammate.trim() }],
    };
  });
}

export async function POST(request) {
  try {
    if (request.headers.get("origin") && request.headers.get("origin") !== request.nextUrl.origin) {
      throw new RequestError("Open the tournament on the Aldrich Sports website.", 403);
    }
    const db = getSupabaseServiceRole();
    if (!db) throw new RequestError("The live tournament database is unavailable.", 503);
    const raw = await request.text();
    if (raw.length > 4_000_000) throw new RequestError("The tournament request is too large.", 413);
    let body;
    try { body = JSON.parse(raw); } catch { throw new RequestError("Invalid tournament request."); }
    const { op } = body ?? {};

    if (op === "login") {
      if (typeof body.teamId !== "string" || !safeId.test(body.teamId) || typeof body.pin !== "string" || !pinPattern.test(body.pin)) {
        throw new RequestError("Choose your team and enter its four-digit PIN.");
      }
      return json(await data(db.rpc("xmas_pb_login", { p_team: body.teamId, p_pin: body.pin })));
    }
    const teamToken = request.headers.get("x-tournament-session");
    const admin = request.headers.has("authorization") && await isAdminOrOwner(request);
    const token = teamToken && tokenPattern.test(teamToken) ? teamToken : null;
    if (op === "logout") {
      if (token) await data(db.rpc("xmas_pb_logout", { p_token: token }));
      return json(null);
    }
    if (!admin && request.headers.has("x-tournament-organizer")) {
      throw new RequestError("Organizer sign-in expired. Sign in to Aldrich Sports again.", 403);
    }
    if (op === "desk") {
      if (!admin) throw new RequestError("Sign in to the Aldrich site as an admin or owner first.", 403);
      return json({ role: "admin" });
    }
    if (op === "pins" || op === "pin" || op === "feed" || op === "history" || op === "save-history") {
      if (!admin) throw new RequestError("Organizer access is required.", 403);
      if (op === "pins") {
        const rows = await data(db.from("xmas_pb_access").select("team_id,pin"));
        return json(Object.fromEntries(rows.map(row => [row.team_id, row.pin])));
      }
      if (op === "pin") {
        if (typeof body.teamId !== "string" || !safeId.test(body.teamId) ||
            (body.pin !== null && (typeof body.pin !== "string" || !pinPattern.test(body.pin)))) {
          throw new RequestError("Enter a four-digit PIN.");
        }
        return json(await data(db.rpc("xmas_pb_change_pin", { p_team: body.teamId, p_pin: body.pin })));
      }
      if (op === "feed") return json(await signupFeed(db));
      if (!["snapshot", "log"].includes(body.kind)) throw new RequestError("Invalid history type.");
      if (op === "save-history") {
        if (typeof body.entry?.id !== "string" || !safeId.test(body.entry.id)) throw new RequestError("Invalid history entry.");
        await data(db.from("xmas_pb_history").upsert({ kind: body.kind, id: body.entry.id, data: body.entry }));
        return json(null);
      }
      const query = db.from("xmas_pb_history").select("data").eq("kind", body.kind).order("at", { ascending: false });
      if (body.id) return json((await data(query.eq("id", body.id).maybeSingle()))?.data ?? null);
      const rows = await data(query.limit(body.kind === "log" ? 400 : 24));
      return json(rows.map(({ data: entry }) => {
        if (body.kind === "log") return entry;
        const { id, at, label, who } = entry;
        return { id, at, label, who };
      }));
    }

    const teamId = token ? await data(db.rpc("xmas_pb_session_team", { p_token: token })) : null;
    if (teamToken && !teamId) throw new RequestError("Team session expired. Sign in again.", 401);
    const state = await data(db.from("xmas_pb_event").select("doc,version").eq("id", eventId).single());
    if (op === "doc") return json(admin ? state.doc : publicDocument(state.doc, teamId));
    if (op === "photos") {
      const teams = state.doc?.teams ?? [];
      const allowed = teams.filter(team => admin || (E.active(team) && (team.photoApproved || team.id === teamId)));
      if (!allowed.length) return json({});
      const column = body.cards ? "card" : "icon";
      const rows = await data(db.from("xmas_pb_assets").select(`team_id,${column}`).in("team_id", allowed.map(t => t.id)));
      return json(Object.fromEntries(rows.filter(row => row[column]).map(row => [row.team_id, row[column]])));
    }
    if (op !== "save") throw new RequestError("Unknown tournament request.");
    if (!admin && !teamId) throw new RequestError("Sign in with your team PIN first.", 401);
    if (body.base !== state.version) throw new RequestError("stale tournament version", 409);

    const action = body.action;
    let doc = action || !admin ? state.doc : cleanDocument(body.doc);
    if (!doc) throw new RequestError("The organizer needs to set up the roster first.", 409);
    let photo = null;
    let log = null;
    if (action?.type === "photo" || action?.type === "photo-message") {
      photo = photoAction(doc, teamId, admin, action);
      log = { area: "photos", label: action.type === "photo" ? "Updated team photo" : "Updated team photo message" };
    } else if (!admin) {
      log = applyPlayerAction(doc, teamId, action);
    } else if (action) {
      throw new RequestError("Unknown organizer action.");
    }
    doc.version = state.version + 1;
    doc.updatedAt = Date.now();
    if (log) {
      Object.assign(log, { id: randomUUID(), at: doc.updatedAt, who: teamId ? E.team(doc, teamId).name : "Admin", undoable: false });
    }
    await data(db.rpc("xmas_pb_save", {
      p_base: state.version, p_doc: doc, p_team: admin ? null : teamId, p_token: token, p_photo: photo, p_log: log,
    }));
    return json(admin ? doc : publicDocument(doc, teamId));
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message }, error.status);
    console.error("Christmas Pickleball API:", error.message);
    return json({ error: "The tournament could not load or save. Try again in a moment." }, 500);
  }
}
