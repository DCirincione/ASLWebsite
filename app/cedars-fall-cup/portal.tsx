"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export default function CedarsCupPortal() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(900);
  const syncTheme = useCallback(() => {
    frameRef.current?.contentWindow?.postMessage({
      type: "cedars-cup:theme",
      theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
    }, window.location.origin);
  }, []);

  useEffect(() => {
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    syncTheme();
    return () => observer.disconnect();
  }, [syncTheme]);

  useEffect(() => {
    const receivePortalMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow) return;
      if (!event.data || typeof event.data !== "object") return;

      if (event.data.type === "cedars-cup:resize") {
        const nextHeight = event.data.height;
        if (typeof nextHeight === "number" && Number.isFinite(nextHeight) && nextHeight > 0) {
          setHeight(Math.ceil(nextHeight));
        }
      }

      if (event.data.type === "cedars-cup:scroll-top" && frameRef.current) {
        const headerHeight = document.querySelector(".site-header")?.getBoundingClientRect().height ?? 0;
        const top = frameRef.current.getBoundingClientRect().top + window.scrollY - headerHeight - 12;
        window.scrollTo({ top: Math.max(0, top), behavior: "instant" });
      }
    };

    window.addEventListener("message", receivePortalMessage);
    return () => window.removeEventListener("message", receivePortalMessage);
  }, []);

  return (
    <iframe
      ref={frameRef}
      className="cedars-cup-page__portal"
      src="/api/cedars-fall-cup?embedded=1"
      title="Cedars Fall Cup leaderboard, pairings, and score entry"
      style={{ height }}
      scrolling="no"
      onLoad={() => {
        syncTheme();
        frameRef.current?.contentWindow?.postMessage({ type: "cedars-cup:measure" }, window.location.origin);
      }}
      allow="clipboard-read; clipboard-write"
    />
  );
}
