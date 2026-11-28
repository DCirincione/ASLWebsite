"use client";

import { useEffect, useRef, useState } from "react";

export default function PowderPuffPortal() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(900);

  useEffect(() => {
    const receivePortalMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow) return;
      if (!event.data || typeof event.data !== "object") return;

      if (event.data.type === "powder-puff:resize") {
        const nextHeight = event.data.height;
        if (typeof nextHeight === "number" && Number.isFinite(nextHeight) && nextHeight > 0) {
          setHeight(Math.ceil(nextHeight));
        }
      }
    };

    window.addEventListener("message", receivePortalMessage);
    return () => window.removeEventListener("message", receivePortalMessage);
  }, []);

  return (
    <iframe
      ref={frameRef}
      className="powder-puff-page__portal"
      src="/powder-puff-app/index.html?embedded=1"
      title="Powder Puff Flag Football and BEC Eating Contest live event hub"
      style={{ height }}
      scrolling="no"
      onLoad={() => {
        frameRef.current?.contentWindow?.postMessage({ type: "powder-puff:measure" }, window.location.origin);
      }}
      allow="fullscreen; clipboard-read; clipboard-write"
    />
  );
}
