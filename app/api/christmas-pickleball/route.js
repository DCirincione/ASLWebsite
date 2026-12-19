import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getAuthenticatedProfile, getSupabaseServiceRole, isAdminOrOwner } from "@/lib/admin-route-auth";
import { createChristmasPickleballEngine } from "@/lib/christmas-pickleball-engine";
import { CHRISTMAS_PICKLEBALL_EVENT_ID } from "@/lib/christmas-pickleball-event";
import { canAccessAdminDashboard } from "@/lib/event-approval";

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

async function data(query, missingMessage = "The live tournament database has not been set up yet.") {
  const result = await query;
  if (!result.error) return result.data;
  const { code, message } = result.error;
  if (/stale tournament version/i.test(message)) throw new RequestError("stale tournament version", 409);
  if (/(team|staff) session expired/i.test(message)) throw new RequestError(message, 401);
  if (code === "23505") throw new RequestError("That PIN is already in use.", 409);
  if (["42P01", "PGRST202", "PGRST205"].includes(code)) {
    throw new RequestError(missingMessage, 503);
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
      settings: { bags: giveaway.settings?.bags, coalBags: giveaway.settings?.coalBags },
      draws: giveaway.draws.map(({ id, at, name, coal, prize, prizeAt, voided }) => ({
        id, at, name: displayName(name), coal, prize, prizeAt, voided,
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

function deskDocument(doc) {
  if (!doc) return null;
  const view = publicDocument(doc);
  view.pinned = doc.pinned;
  view.giveaway = doc.giveaway;
  view.fifty = doc.fifty;
  view.teams.forEach((team, index) => {
    const source = doc.teams[index];
    const { here, hereAt, paid, amount, method } = source.checkin;
    team.checkin = { here, hereAt, paid, amount, method };
    team.players = source.players.map(({ name, u18, boxWaiver, aldrichWaiver, guardian, waiverSig }) =>
      ({ name, u18, boxWaiver, aldrichWaiver, guardian, waiverSig: !!waiverSig }));
  });
  return view;
}

function applyScore(doc, action, actor) {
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
    outcome = report(doc, game.id, score, actor);
  } catch (error) {
    throw new RequestError(error.message);
  }
  E.resolveBracket(doc);
  return {
    area: "scores", gameId: game.id,
    label: actor.kind === "staff" ? "Entered score" : outcome === "locked" ? "Confirmed score" : "Reported score",
  };
}

function applyStaffAction(doc, action) {
  if (action?.type === "score") return applyScore(doc, action, { kind: "staff" });
  if (action?.type === "checkin" || action?.type === "checkin-waiver") {
    const team = E.team(doc, action.teamId);
    if (!team || team.status === "dropped") throw new RequestError("That team is unavailable.");
    const { field, value, index } = action;
    if (action.type === "checkin-waiver") {
      const player = Number.isInteger(index) && team.players[index];
      if (!player || !["boxWaiver", "aldrichWaiver", "guardian"].includes(field) || typeof value !== "boolean") {
        throw new RequestError("Invalid waiver check-in.");
      }
      player[field] = value;
    } else if (["here", "paid", "waiver"].includes(field) && typeof value === "boolean") {
      if (field === "waiver") {
        team.players.forEach(player => {
          player.boxWaiver = value;
          player.aldrichWaiver = value;
          if (player.u18) player.guardian = value;
        });
      } else {
        team.checkin[field] = value;
        if (field === "here" && value) team.checkin.hereAt = Date.now();
      }
    } else {
      throw new RequestError("Invalid check-in update.");
    }
    return { area: "checkin", label: `Updated check-in for ${team.name}` };
  }
  if (action?.type === "giveaway-entry" || action?.type === "raffle-sale") {
    const name = typeof action.name === "string" ? action.name.trim() : "";
    const amount = action.amount;
    if (!name || name.length > 150 || !Number.isFinite(amount) || amount < 1 || amount > 10000) {
      throw new RequestError("Enter a valid name and amount.");
    }
    const entry = { id: randomUUID(), name, amount, by: "Staff", at: Date.now() };
    if (action.type === "giveaway-entry") {
      const team = action.teamId ? E.team(doc, action.teamId) : null;
      if (action.teamId && (!team || team.status === "dropped" || !team.players.some(player => player.name === name))) {
        throw new RequestError("Choose a player on that team.");
      }
      doc.giveaway.entries.push({ ...entry, teamId: team?.id ?? null });
      return { area: "giveaway", label: `Added giveaway entry for ${name}` };
    }
    if (!Number.isInteger(action.tickets) || action.tickets < 1 || action.tickets > 10000 ||
        typeof action.nums !== "string" || action.nums.length > 150) throw new RequestError("Enter valid ticket details.");
    doc.fifty ??= { sales: [], winner: null };
    doc.fifty.sales.push({ ...entry, tickets: action.tickets, nums: action.nums });
    return { area: "fifty", label: `Logged raffle sale for ${name}` };
  }
  throw new RequestError("This action requires an organizer account.", 403);
}

function applyPlayerAction(doc, teamId, action) {
  const team = E.team(doc, teamId);
  if (!E.active(team)) throw new RequestError("This team is no longer active.", 403);
  if (action?.type === "score") {
    if (!team.players.some(p => p.waiverSig || (p.boxWaiver && p.aldrichWaiver && (!p.u18 || p.guardian)))) {
      throw new RequestError("Sign a player waiver before reporting a score.");
    }
    return applyScore(doc, action, { kind: "team", teamId });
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
  const rows = await data(db.from("event_submissions").select("id,name,email,answers")
    .eq("event_id", CHRISTMAS_PICKLEBALL_EVENT_ID).order("created_at").order("id"));
  return rows.map(({ id, name, email, answers }) => {
    const { team_name: teamName, player_2_full_name: teammate, division, rate_your_team_skill_1_10: skill } = answers ?? {};
    const cleanDivision = typeof division === "string" ? division.trim() : "";
    if (![name, teamName, teammate].every(value => typeof value === "string" && value.trim()) ||
        !/^(competitive|casual)\b/i.test(cleanDivision)) {
      throw new RequestError("An Events signup is missing a team name, Player 2 Full Name, or division.");
    }
    const rating = Number(skill);
    return {
      registrationId: id, teamName: teamName.trim(), division: cleanDivision, email,
      rating: Number.isInteger(rating) && rating >= 1 && rating <= 10 ? rating : 0,
      players: [{ name: name.trim() }, { name: teammate.trim() }],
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
    if (op === "staff-login") {
      if (typeof body.pin !== "string" || !pinPattern.test(body.pin)) throw new RequestError("Enter the four-digit staff PIN.");
      return json(await data(db.rpc("xmas_pb_staff_login", { p_pin: body.pin }),
        "Staff PIN sign-in is awaiting the tournament database update."));
    }
    if (op === "desk") {
      const profile = await getAuthenticatedProfile(request);
      if (!profile) throw new RequestError("Sign in to Aldrich Sports to open the front desk.", 401);
      if (!canAccessAdminDashboard(profile.role)) {
        throw new RequestError("This Aldrich Sports account needs an admin or owner role to open the front desk.", 403);
      }
      return json({ role: "admin" });
    }
    const teamToken = request.headers.get("x-tournament-session");
    const staffHeader = request.headers.get("x-tournament-staff");
    const staffToken = staffHeader && tokenPattern.test(staffHeader) ? staffHeader : null;
    const admin = request.headers.has("authorization") && await isAdminOrOwner(request);
    const token = teamToken && tokenPattern.test(teamToken) ? teamToken : null;
    if (op === "logout") {
      if (token) await data(db.rpc("xmas_pb_logout", { p_token: token }));
      if (staffToken) await data(db.rpc("xmas_pb_staff_logout", { p_token: staffToken }));
      return json(null);
    }
    if (!admin && request.headers.has("x-tournament-organizer")) {
      throw new RequestError("Organizer sign-in expired. Sign in to Aldrich Sports again.", 403);
    }
    if (op === "staff-pin") {
      if (!admin) throw new RequestError("Organizer access is required.", 403);
      if (typeof body.pin !== "string" || !pinPattern.test(body.pin)) throw new RequestError("Enter a four-digit staff PIN.");
      await data(db.rpc("xmas_pb_staff_set_pin", { p_pin: body.pin }),
        "Run the tournament staff PIN migration before setting a PIN.");
      return json(null);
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
    const staff = staffToken ? await data(db.rpc("xmas_pb_staff_session", { p_token: staffToken })) : false;
    if (staffHeader && !staff) throw new RequestError("Staff session expired. Sign in again.", 401);
    const state = await data(db.from("xmas_pb_event").select("doc,version").eq("id", eventId).single());
    const visible = doc => admin ? doc : staff ? deskDocument(doc) : publicDocument(doc, teamId);
    if (op === "doc") return json(visible(state.doc));
    if (op === "photos") {
      const teams = state.doc?.teams ?? [];
      const allowed = teams.filter(team => admin || (E.active(team) && (team.photoApproved || team.id === teamId)));
      if (!allowed.length) return json({});
      const column = body.cards ? "card" : "icon";
      const rows = await data(db.from("xmas_pb_assets").select(`team_id,${column}`).in("team_id", allowed.map(t => t.id)));
      return json(Object.fromEntries(rows.filter(row => row[column]).map(row => [row.team_id, row[column]])));
    }
    if (op !== "save") throw new RequestError("Unknown tournament request.");
    if (!admin && !staff && !teamId) throw new RequestError("Sign in with your team PIN first.", 401);
    if (body.base !== state.version) throw new RequestError("stale tournament version", 409);

    const action = body.action;
    let doc = action || !admin ? state.doc : cleanDocument(body.doc);
    if (!doc) throw new RequestError("The organizer needs to set up the roster first.", 409);
    let photo = null;
    let log = null;
    if (staff && !admin) {
      log = applyStaffAction(doc, action);
    } else if (action?.type === "photo" || action?.type === "photo-message") {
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
      Object.assign(log, { id: randomUUID(), at: doc.updatedAt, who: admin ? "Admin" : staff ? "Staff" : E.team(doc, teamId).name, undoable: false });
    }
    if (staff && !admin) {
      await data(db.rpc("xmas_pb_staff_save", { p_base: state.version, p_doc: doc, p_token: staffToken, p_log: log }));
    } else {
      await data(db.rpc("xmas_pb_save", {
        p_base: state.version, p_doc: doc, p_team: admin ? null : teamId, p_token: token, p_photo: photo, p_log: log,
      }));
    }
    return json(visible(doc));
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message }, error.status);
    console.error("Christmas Pickleball API:", error.message);
    return json({ error: "The tournament could not load or save. Try again in a moment." }, 500);
  }
}
