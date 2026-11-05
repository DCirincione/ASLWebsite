import { readFile } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

export const runtime = "nodejs";

const embeddedStyles = `<style>
html[data-embedded] { overflow: hidden; padding: 0; }
html[data-embedded] body { display: flow-root; padding-bottom: 0; }
html[data-embedded] .tabs { position: relative; inset: auto; }
</style>`;

const embeddedBridge = `<script>
(function () {
  let scheduled = false;
  function reportHeight() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(function () {
      scheduled = false;
      window.parent.postMessage({
        type: 'cedars-cup:resize',
        height: Math.ceil(document.body.getBoundingClientRect().height) + 2
      }, window.location.origin);
    });
  }
  new ResizeObserver(reportHeight).observe(document.body);
  window.addEventListener('load', reportHeight);
  window.addEventListener('resize', reportHeight);
  window.addEventListener('message', function (event) {
    if (event.origin === window.location.origin && event.source === window.parent &&
        event.data && event.data.type === 'cedars-cup:measure') reportHeight();
  });
  document.fonts.ready.then(reportHeight);
  const tvLink = document.querySelector('a[href="#tv"]');
  if (tvLink) {
    tvLink.href = '/api/cedars-fall-cup#tv';
    tvLink.target = '_blank';
    tvLink.rel = 'noopener';
  }
  reportHeight();
})();
</script>`;

export async function GET(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !supabaseAnonKey) {
    return new NextResponse("Tournament page is not configured yet.", { status: 503 });
  }

  const templatePath = path.join(process.cwd(), "app", "api", "cedars-fall-cup", "portal-template.html");
  const template = await readFile(templatePath, "utf8");
  let html = template
    .replaceAll("'__CUP_SUPABASE_URL__'", JSON.stringify(supabaseUrl).replaceAll("<", "\\u003c"))
    .replaceAll("'__CUP_SUPABASE_ANON_KEY__'", JSON.stringify(supabaseAnonKey).replaceAll("<", "\\u003c"));

  if (new URL(request.url).searchParams.get("embedded") === "1") {
    html = html
      .replace("<html>", "<html data-embedded>")
      .replace("</head>", `${embeddedStyles}</head>`)
      .replace("</body>", `${embeddedBridge}</body>`);
  }

  return new NextResponse(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      "x-content-type-options": "nosniff",
    },
  });
}
