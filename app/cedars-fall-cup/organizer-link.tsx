"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { canAccessAdminDashboard } from "@/lib/event-approval";
import { supabase } from "@/lib/supabase/client";
import type { Profile } from "@/lib/supabase/types";

export default function CedarsCupOrganizerLink() {
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    let version = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const loadRole = async (userId?: string) => {
      const current = ++version;
      if (!userId) { if (active) setAllowed(false); return; }
      const { data } = await client.from("profiles").select("role").eq("id", userId).maybeSingle();
      if (active && current === version) setAllowed(canAccessAdminDashboard(data?.role as Profile["role"]));
    };
    void client.auth.getSession().then(({ data }) => loadRole(data.session?.user.id));
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      setAllowed(false);
      clearTimeout(timer);
      timer = setTimeout(() => { void loadRole(session?.user.id); }, 0);
    });
    return () => { active = false; clearTimeout(timer); data.subscription.unsubscribe(); };
  }, []);

  if (!allowed) return null;
  return (
    <div className="cedars-cup-organizer-bar">
      <div className="shell">
        <Link className="button ghost" href="/cedars-fall-cup/team-pins">Manage teams &amp; PINs</Link>
      </div>
    </div>
  );
}
