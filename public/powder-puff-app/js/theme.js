/* =====================================================================
   THEME — the one file to tweak the look and the event details.
   Change a color, font, logo or sponsor here and every screen
   (public, judges, admin, TV, print) picks it up.
   ===================================================================== */
window.PP_THEME = {
  /* ---------- Event ---------- */
  event: {
    title: 'Powder Puff Flag Football',
    subtitle: 'Tournament + Bacon, Egg & Cheese Eating Contest',
    contestTitle: 'Bacon, Egg & Cheese Eating Contest',
    contestShort: 'BEC Eating Contest',
    date: 'Saturday, November 28, 2026',
    time: '10 AM – 5 PM',
    contestTime: 'Halftime show · 2 PM',
    place: 'Aldrich Fields, Laurel, NY',
  },

  /* ---------- Colors ---------- */
  colors: {
    navy: '#0b1224',        // main background on dark screens (Aldrich navy)
    navy2: '#131c33',
    navy3: '#1d2846',
    orange: '#e95d2a',      // Aldrich orange
    orange2: '#f58142',
    gold: '#f2b445',        // Black Sheep bagel gold
    gold2: '#ffd27a',
    red: '#d7263d',         // Black Sheep bow tie red
    cream: '#fff5e1',
    ink: '#0b1224',         // text on light screens
    muted: '#64748b',
    line: '#e5e7eb',
    bg: '#f7f5f0',          // light page background
    card: '#ffffff',
    green: '#16a34a',
    pink: '#ff4f8b',        // Powder Puff accent
  },

  /* ---------- Fonts (Google Fonts) ---------- */
  fonts: {
    display: "'Anton', Impact, 'Arial Narrow Bold', sans-serif",  // big headlines, scores, timer
    body: "'Inter', system-ui, -apple-system, sans-serif",
    googleFontsUrl: 'https://fonts.googleapis.com/css2?family=Anton&family=Inter:wght@400;600;700;800;900&display=swap',
  },

  /* ---------- Logos ----------
     Paths are relative to this app's folder. To swap a logo, drop the new
     file in assets/ and change the path. `text` is shown if there's no file. */
  logos: {
    aldrich: { name: 'Aldrich Sports', src: 'assets/aldrich-sports.png' },
    blackSheep: { name: 'Black Sheep Bagels', src: 'assets/black-sheep-bagels.png' },
  },

  /* Sponsors and partners, in display order. `dark: true` means the logo
     already has a dark background. `invert: true` turns a black logo white
     on dark screens. `text` is used when src is empty. */
  sponsors: [
    { name: 'Liquid Death', src: 'assets/liquid-death.png', text: 'LIQUID DEATH', note: 'Official water' },
    { name: 'North Fork Animal Welfare League', src: 'assets/nfawl-the-league.png', note: 'Shelter partner' },
    { name: 'Mixology Clothing Company', src: 'assets/mixology.png', note: 'Pop-up partner' },
    { name: 'Riverhead Beverage', src: 'assets/riverhead-beverage.png', note: 'Beverage partner' },
  ],

  /* ---------- Contest rules (shown on public + judge pages) ---------- */
  contestRules: [
    'Most bacon, egg and cheese sandwiches in 8 minutes wins, then 30 seconds of chewing time.',
    'Each eater has an eating plate and a bank of sandwiches. Finish the one on your plate before taking the next.',
    'Eat the sandwich whole. No taking it apart.',
    'No dunking in water or any drink. Liquid Death water to drink anytime.',
    'Ketchup and hot sauce allowed, before and during.',
    'Judges may tell an eater to finish heavy scraps.',
    'Leaving the table ends your run.',
    'Mouth check after chewing time. Anything left in the mouth or dropped doesn’t count.',
    'Partial sandwiches count to the nearest half. Ties go to a 1-minute eat-off.',
    'Disqualification: taking it apart, dunking, starting a new one early, hiding or spitting food, vomiting, starting early.',
    'Judges’ decisions are final.',
  ],

  /* ---------- TV timing ---------- */
  tv: {
    slideSeconds: 12,       // tournament TV: time on each slide
    rotateSeconds: 45,      // rotate mode: time on each part
  },
};

/* Apply the theme as CSS variables + load fonts. (No need to edit below.) */
(function () {
  const t = window.PP_THEME, s = document.documentElement.style;
  for (const [k, v] of Object.entries(t.colors)) s.setProperty('--' + k, v);
  s.setProperty('--display', t.fonts.display);
  s.setProperty('--body', t.fonts.body);
  if (t.fonts.googleFontsUrl && !document.getElementById('pp-fonts')) {
    const l = document.createElement('link');
    l.id = 'pp-fonts'; l.rel = 'stylesheet'; l.href = t.fonts.googleFontsUrl;
    document.head.appendChild(l);
  }

  // Match the accessibility theme used by the surrounding Aldrich Sports site.
  // All event screens share this origin, including standalone admin/judge pages.
  const storageKey = 'asl-accessibility-settings';
  const darkColors = { bg: '#101827', card: '#1b2638', ink: '#f1f5f9', muted: '#a9b6c9', line: '#39465b' };
  function applySiteTheme(theme) {
    const dark = theme === 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    for (const [key, value] of Object.entries(t.colors)) s.setProperty('--' + key, value);
    if (dark) for (const [key, value] of Object.entries(darkColors)) s.setProperty('--' + key, value);
  }
  function readSiteTheme() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      applySiteTheme(saved.theme === 'dark' ? 'dark' : 'light');
    } catch { applySiteTheme('light'); }
  }
  readSiteTheme();
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey) readSiteTheme();
  });
  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin || event.data?.type !== 'asl:theme') return;
    applySiteTheme(event.data.theme === 'dark' ? 'dark' : 'light');
  });
})();
