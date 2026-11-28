import { PageShell } from "@/components/page-shell";
import PowderPuffPortal from "./portal";

import "./powder-puff-page.css";

export default function PowderPuffPage() {
  return (
    <PageShell fullWidth>
      <PowderPuffPortal />
    </PageShell>
  );
}
