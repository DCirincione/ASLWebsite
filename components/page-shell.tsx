import { ReactNode } from "react";

import { AccessibilityControls } from "./accessibility-controls";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

type PageShellProps = {
  children: ReactNode;
  fullWidth?: boolean;
};

export function PageShell({ children, fullWidth = false }: PageShellProps) {
  return (
    <div className="page-shell">
      <AccessibilityControls />
      <SiteHeader />
      <main className={fullWidth ? "page-content page-content--full-width" : "page-content"}>
        {fullWidth ? children : <div className="shell">{children}</div>}
      </main>
      <SiteFooter />
    </div>
  );
}
