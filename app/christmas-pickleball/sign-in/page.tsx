import type { Metadata } from "next";
import Link from "next/link";

import { AccountSigninForm } from "@/components/account-signin-form";
import { PageShell } from "@/components/page-shell";

import "@/app/account/account.css";

export const metadata: Metadata = { title: "Christmas Pickleball Front Desk Sign-in" };

export default function ChristmasPickleballSignInPage() {
  return (
    <PageShell>
      <section className="section" style={{ maxWidth: 520, marginInline: "auto" }}>
        <h1>Christmas Pickleball Front Desk</h1>
        <p>Sign in with your Aldrich Sports admin or owner account.</p>
        <AccountSigninForm redirectTo="/christmas-pickleball#admin" />
        <p><Link href="/christmas-pickleball">Return to the tournament</Link></p>
      </section>
    </PageShell>
  );
}
