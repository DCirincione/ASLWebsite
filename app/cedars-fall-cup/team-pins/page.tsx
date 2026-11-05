import type { Metadata } from "next";
import { PageShell } from "@/components/page-shell";
import TeamPins from "./team-pins";
import "../cup-page.css";

export const metadata: Metadata = {
  title: "Cedars Fall Cup Teams & PINs | Aldrich Sports",
  robots: { index: false, follow: false },
};

export default function CedarsCupTeamPinsPage() {
  return <PageShell><TeamPins /></PageShell>;
}
