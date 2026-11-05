"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import type { CedarsCupNewTeam, CedarsCupPinRoster, CedarsCupTeamPin } from "@/lib/cedars-fall-cup-shared";
import { formatCedarsCupPinList, formatCedarsCupPinListHtml } from "@/lib/cedars-cup-pin-printout";
import { supabase } from "@/lib/supabase/client";
import PinPrintout from "./pin-printout";

type Status = "loading" | "ready" | "signin" | "forbidden" | "error";
const emptyRoster = (): CedarsCupPinRoster => ({ teams: [], signupCount: 0, pendingSignupCount: 0 });
const emptyTeam = (): CedarsCupNewTeam => ({ name: "", player1: "", player2: "" });

export default function TeamPins() {
  const [roster, setRoster] = useState<CedarsCupPinRoster>(emptyRoster);
  const [status, setStatus] = useState<Status>("loading");
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyAction, setBusyAction] = useState<"add" | "remove" | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [newTeam, setNewTeam] = useState<CedarsCupNewTeam>(emptyTeam);
  const [removeTeam, setRemoveTeam] = useState<CedarsCupTeamPin | null>(null);
  const removeDialog = useRef<HTMLDialogElement>(null);
  const requestVersion = useRef(0);
  const cancelRequests = useCallback(() => { ++requestVersion.current; }, []);

  const load = useCallback(async (sync = false, successMessage = "") => {
    const version = ++requestVersion.current;
    try {
      const { data } = await supabase!.auth.getSession();
      if (version !== requestVersion.current) return;
      setStatus("loading");
      setMessage("");
      if (!data.session?.access_token) {
        setRoster(emptyRoster());
        setStatus("signin");
        return;
      }
      const response = await fetch("/api/cedars-fall-cup/team-pins", {
        method: sync ? "POST" : "GET",
        headers: { Authorization: `Bearer ${data.session.access_token}` },
        cache: "no-store",
      });
      const json = await response.json() as CedarsCupPinRoster & { error?: string };
      if (version !== requestVersion.current) return;
      if (response.status === 401 || response.status === 403) {
        setRoster(emptyRoster());
        setRemoveTeam(null);
        setStatus(response.status === 401 ? "signin" : "forbidden");
        return;
      }
      if (!response.ok) throw new Error(json.error || "Could not load the teams.");
      setRoster(json);
      setStatus("ready");
      setMessage(successMessage || (sync ? "Roster refreshed. Existing team PINs and pairings were kept." : ""));
    } catch (error) {
      if (version !== requestVersion.current) return;
      setRoster(emptyRoster());
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Could not load the teams.");
    }
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => { void load(); }, 0);
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      cancelRequests();
      setRoster(emptyRoster());
      setBusyAction(null);
      if (!session) {
        setRemoveTeam(null);
        setShowAdd(false);
        setNewTeam(emptyTeam());
      }
      clearTimeout(timer);
      timer = setTimeout(() => { void load(); }, 0);
    });
    return () => { cancelRequests(); clearTimeout(timer); data.subscription.unsubscribe(); };
  }, [load, cancelRequests]);

  useEffect(() => {
    const dialog = removeDialog.current;
    if (removeTeam && dialog && !dialog.open) dialog.showModal();
    if (!removeTeam && dialog?.open) dialog.close();
  }, [removeTeam]);

  const mutate = async (action: "add" | "remove", path: string, body?: CedarsCupNewTeam) => {
    const version = ++requestVersion.current;
    setBusyAction(action);
    setMessage("");
    setActionError("");
    try {
      const { data } = await supabase!.auth.getSession();
      if (version !== requestVersion.current) return false;
      if (!data.session?.access_token) {
        setRoster(emptyRoster());
        setRemoveTeam(null);
        setStatus("signin");
        return false;
      }
      const response = await fetch(path, {
        method: action === "add" ? "POST" : "DELETE",
        headers: { Authorization: `Bearer ${data.session.access_token}`, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await response.json() as { error?: string };
      if (version !== requestVersion.current) return false;
      if (response.status === 401 || response.status === 403) {
        setRoster(emptyRoster());
        setRemoveTeam(null);
        setStatus(response.status === 401 ? "signin" : "forbidden");
        return false;
      }
      if (!response.ok) throw new Error(json.error || "Could not update the team.");
      return true;
    } catch (error) {
      if (version === requestVersion.current) {
        const text = error instanceof Error ? error.message : "Could not update the team.";
        setMessage(text);
        setActionError(text);
      }
      return false;
    } finally {
      if (version === requestVersion.current) setBusyAction(null);
    }
  };

  const addTeam = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyAction) return;
    const team = { name: newTeam.name.trim(), player1: newTeam.player1.trim(), player2: newTeam.player2.trim() };
    if (!team.name || !team.player1 || !team.player2) {
      setActionError("Enter a team name and both player names.");
      return;
    }
    if (await mutate("add", "/api/cedars-fall-cup/teams", team)) {
      setShowAdd(false);
      setNewTeam(emptyTeam());
      await load(false, `${team.name} was added. Its PIN and starting assignment are listed below.`);
    }
  };

  const confirmRemove = async () => {
    if (!removeTeam || busyAction) return;
    const team = removeTeam;
    if (await mutate("remove", `/api/cedars-fall-cup/teams/${team.id}`)) {
      setRemoveTeam(null);
      await load(false, `${team.name} was removed from the tournament. Other teams kept their PINs and pairings.`);
    }
  };

  const copyList = async () => {
    try {
      const text = formatCedarsCupPinList(roster.teams);
      let formatted = false;
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
        try {
          await navigator.clipboard.write([new ClipboardItem({
            "text/plain": new Blob([text], { type: "text/plain" }),
            "text/html": new Blob([formatCedarsCupPinListHtml(roster.teams)], { type: "text/html" }),
          })]);
          formatted = true;
        } catch {
          await navigator.clipboard.writeText(text);
        }
      } else {
        await navigator.clipboard.writeText(text);
      }
      setMessage(formatted ? "PIN list copied with bold team names. Paste into an app that supports formatted text." : "Readable PIN list copied as plain text. This browser does not support copying bold formatting.");
    } catch {
      setMessage("Could not copy the list. You can select the PINs in the table to copy them.");
    }
  };

  return (
    <section className="cedars-cup-pins">
      <Link href="/cedars-fall-cup">← Back to the tournament</Link>
      <div className="cedars-cup-pins__heading">
        <div>
          <p className="eyebrow">Cedars Fall Cup · Organizers</p>
          <h1>Teams &amp; PINs</h1>
          <p>Add or remove tournament teams and share each PIN privately with its players.</p>
        </div>
        {(status === "ready" || status === "error") && (
          <div className="cedars-cup-pins__actions">
            {status === "ready" && <button type="button" className="button primary" disabled={!!busyAction || roster.teams.length >= 18} onClick={() => { setShowAdd(true); setActionError(""); }}>Add team</button>}
            <button type="button" className="button ghost" disabled={!!busyAction} onClick={() => void load(true)}>Refresh from event signups</button>
            {roster.teams.length > 0 && <>
              <button type="button" className="button ghost" disabled={!!busyAction} onClick={() => void copyList()}>Copy readable PIN list</button>
              <button type="button" className="button ghost" disabled={!!busyAction || !!removeTeam} onClick={() => window.print()}>Print PIN cards</button>
            </>}
          </div>
        )}
      </div>
      {!supabase ? <p role="status">Sign-in is not configured.</p> : null}
      {status === "loading" && supabase ? <p role="status">Loading teams…</p> : null}
      {status === "signin" ? <p role="status">Sign in using the site header with your admin or owner account to manage teams.</p> : null}
      {status === "forbidden" ? <p role="alert">Only admins and owners can manage teams and view their PINs.</p> : null}
      {message ? <p role={status === "error" || actionError ? "alert" : "status"}>{message}</p> : null}
      {status === "ready" ? (
        <>
          <p><strong>{roster.teams.length}/18 teams loaded</strong> · {roster.signupCount} active event signups · {roster.teams.filter(team => team.is_manual).length} added in this portal.</p>
          {roster.teams.length >= 18 ? <p>All 18 spots are filled. Remove a team to add its replacement.</p> : null}
          {roster.pendingSignupCount > 0 ? <p role="status">There are new signups to load. Refresh the roster to generate their PINs and starting assignments.</p> : null}
          {showAdd ? (
            <form className="cedars-cup-pins__add-form" onSubmit={event => void addTeam(event)}>
              <h2>Add a team</h2>
              <p>This adds a team to the golf tournament with a PIN and an available starting assignment. No player account is required.</p>
              <div className="cedars-cup-pins__fields">
                {([['name', 'Team name'], ['player1', 'Player 1'], ['player2', 'Player 2']] as const).map(([key, label]) => (
                  <label key={key}>{label}<input required maxLength={150} value={newTeam[key]} disabled={!!busyAction} onChange={event => setNewTeam(previous => ({ ...previous, [key]: event.target.value }))} /></label>
                ))}
              </div>
              {actionError ? <p role="alert">{actionError}</p> : null}
              <div className="cedars-cup-pins__actions">
                <button type="button" className="button ghost" disabled={!!busyAction} onClick={() => { setShowAdd(false); setActionError(""); }}>Cancel</button>
                <button type="submit" className="button primary" disabled={!!busyAction || roster.teams.length >= 18}>{busyAction === "add" ? "Adding team…" : "Add team and generate PIN"}</button>
              </div>
            </form>
          ) : null}
          <div className="cedars-cup-pins__table-wrap">
            <table className="cedars-cup-pins__table">
              <caption className="sr-only">Private team PINs and first-round starting holes</caption>
              <thead><tr><th scope="col">Team</th><th scope="col">Players</th><th scope="col">PIN</th><th scope="col">Group</th><th scope="col">Starting hole</th><th scope="col">Actions</th></tr></thead>
              <tbody>{roster.teams.map(team => (
                <tr key={team.id}>
                  <th scope="row">{team.name}{team.is_manual ? <small className="cedars-cup-pins__source">Added in portal</small> : null}</th>
                  <td>{team.player1} &amp; {team.player2}</td>
                  <td><code className="cedars-cup-pins__pin">{team.pin}</code></td>
                  <td>{team.group_no ?? "Pending"}</td>
                  <td>{team.start_hole ?? "Pending"}</td>
                  <td><button type="button" className="button ghost cedars-cup-pins__remove" disabled={!!busyAction} aria-label={`Remove ${team.name}`} onClick={() => { setRemoveTeam(team); setActionError(""); }}>Remove</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </>
      ) : null}
      <dialog ref={removeDialog} className="cedars-cup-pins__dialog" aria-labelledby="cup-remove-title" aria-describedby="cup-remove-description" onCancel={event => { if (busyAction) event.preventDefault(); else setRemoveTeam(null); }} onClose={() => setRemoveTeam(null)}>
        <h2 id="cup-remove-title">Remove {removeTeam?.name}?</h2>
        <p id="cup-remove-description">This invalidates the team’s PIN and removes its tournament scores and pairings. Its original event signup, if any, is kept. Refreshing the roster will keep this team removed.</p>
        {actionError ? <p role="alert">{actionError}</p> : null}
        <div className="cedars-cup-pins__actions">
          <button type="button" className="button ghost" disabled={!!busyAction} onClick={() => setRemoveTeam(null)}>Cancel</button>
          <button type="button" className="button primary cedars-cup-pins__confirm-remove" disabled={!!busyAction} onClick={() => void confirmRemove()}>{busyAction === "remove" ? "Removing team…" : "Remove team"}</button>
        </div>
      </dialog>
      {status === "ready" && roster.teams.length > 0 ? <PinPrintout teams={roster.teams} /> : null}
    </section>
  );
}
