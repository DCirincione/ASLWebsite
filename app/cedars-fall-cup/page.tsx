import { PageShell } from "@/components/page-shell";
import CedarsCupPortal from "./portal";
import CedarsCupOrganizerLink from "./organizer-link";

import "./cup-page.css";

export default function CedarsFallCupPage() {
  return (
    <PageShell fullWidth>
      <CedarsCupOrganizerLink />
      <CedarsCupPortal />
    </PageShell>
  );
}
