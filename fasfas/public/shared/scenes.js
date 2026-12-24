// مشاهد «اكتشف الاختلافات» و«الذاكرة»: رسوم أصلية بالكود. الإحداثيات على لوحة 400×300.
const g = (x, y, s) => `<g transform="translate(${x} ${y})">${s}</g>`;
const star = (x, y, r = 4) =>
  `<path d="M${x} ${y - r}l${r * 0.3} ${r * 0.7} ${r * 0.7} ${r * 0.3}-${r * 0.7} ${r * 0.3}-${r * 0.3} ${r * 0.7}-${r * 0.3}-${r * 0.7}-${r * 0.7}-${r * 0.3} ${r * 0.7}-${r * 0.3}z" fill="#FFE9A6"/>`;
const palm = (x, y, h = 90, c = '#1F7A4D') =>
  g(
    x,
    y,
    `<path d="M-4 0Q0 ${-h / 2} -3 ${-h}L4 ${-h}Q7 ${-h / 2} 5 0z" fill="#8A5A33"/>` +
      [-70, -35, 0, 35, 70, 110, -110]
        .map(a => `<path d="M0 ${-h}q14 -14 38 -2q-20 0 -38 8z" fill="${c}" transform="rotate(${a} 0 ${-h})"/>`)
        .join(''),
  );
const cup = (x, y, c) => g(x, y, `<path d="M-9 -14h18l-3 14h-12z" fill="${c}"/><ellipse cy="-14" rx="9" ry="3" fill="#fff" opacity=".7"/>`);
const cushion = (x, y, c, s = '#fff') =>
  g(
    x,
    y,
    `<rect x="-26" y="-26" width="52" height="26" rx="8" fill="${c}"/><path d="M-13 -26v26M0 -26v26M13 -26v26" stroke="${s}" stroke-width="3" opacity=".65"/>`,
  );

export const SCENES = {
  camp: {
    name: 'مخيم البر',
    items: {
      moon: {
        x: 330,
        y: 50,
        r: 30,
        a: `<circle cx="330" cy="50" r="22" fill="#FFF3C9"/>`,
        b: `<circle cx="330" cy="50" r="22" fill="#FFF3C9"/><circle cx="340" cy="44" r="19" fill="#17324A"/>`,
      },
      bigstar: { x: 70, y: 40, r: 24, a: star(70, 40, 12), b: '' },
      flag: {
        x: 200,
        y: 68,
        r: 26,
        a: `<path d="M200 95V52" stroke="#5b3a20" stroke-width="3"/><path d="M200 52l26 8-26 9z" fill="#D92B2B"/>`,
        b: `<path d="M200 95V52" stroke="#5b3a20" stroke-width="3"/><path d="M200 52l26 8-26 9z" fill="#1F62E0"/>`,
      },
      door: {
        x: 200,
        y: 180,
        r: 30,
        a: `<path d="M200 128l24 82h-48z" fill="#3a1f12"/>`,
        b: `<path d="M200 128l24 82h-48z" fill="#3a1f12"/><path d="M200 128v82" stroke="#E8C48A" stroke-width="4"/>`,
      },
      fire: {
        x: 90,
        y: 236,
        r: 30,
        a: `<path d="M74 252h32M78 246l24 10M102 246l-24 10" stroke="#6b4423" stroke-width="5"/><path d="M90 212q18 18 8 36h-16q-10 -16 8 -36z" fill="#FF8A1E"/><path d="M90 228q8 10 4 20h-8q-4 -10 4 -20z" fill="#FFE066"/>`,
        b: `<path d="M74 252h32M78 246l24 10M102 246l-24 10" stroke="#6b4423" stroke-width="5"/>`,
      },
      dallah: {
        x: 145,
        y: 244,
        r: 24,
        a: g(
          145,
          260,
          `<path d="M-10 0h20l-4 -16 4 -10h-20l4 10z" fill="#D9A62E"/><path d="M10 -22l14 -4" stroke="#D9A62E" stroke-width="4"/><circle cy="-30" r="4" fill="#D9A62E"/>`,
        ),
        b: g(
          145,
          260,
          `<path d="M-10 0h20l-4 -16 4 -10h-20l4 10z" fill="#B9C2CC"/><path d="M10 -22l14 -4" stroke="#B9C2CC" stroke-width="4"/><circle cy="-30" r="4" fill="#B9C2CC"/>`,
        ),
      },
      camel: {
        x: 335,
        y: 205,
        r: 38,
        a: g(335, 236, `<path d="M-30 0v-30q4 -10 14 -8q6 -18 16 0q14 0 16 8l6 -22q2 -10 14 -8l2 5-9 3-7 30-6 4v18h-5v-18h-24v18z" fill="#C98B4B"/>`),
        b: g(
          335,
          236,
          `<g transform="scale(-1 1)"><path d="M-30 0v-30q4 -10 14 -8q6 -18 16 0q14 0 16 8l6 -22q2 -10 14 -8l2 5-9 3-7 30-6 4v18h-5v-18h-24v18z" fill="#C98B4B"/></g>`,
        ),
      },
      cushion: { x: 262, y: 262, r: 28, a: cushion(262, 276, '#B3262E'), b: cushion(262, 276, '#0B8A4F') },
      cup1: { x: 184, y: 264, r: 18, a: cup(184, 272, '#F4F4F4'), b: '' },
      cactus: {
        x: 32,
        y: 196,
        r: 26,
        a: g(
          32,
          220,
          `<rect x="-6" y="-44" width="12" height="44" rx="6" fill="#2F8F5B"/><path d="M6 -20h10v-14M-6 -14h-10v-12" stroke="#2F8F5B" stroke-width="8" fill="none" stroke-linecap="round"/>`,
        ),
        b: g(
          32,
          220,
          `<rect x="-6" y="-44" width="12" height="44" rx="6" fill="#2F8F5B"/><path d="M6 -20h10v-14" stroke="#2F8F5B" stroke-width="8" fill="none" stroke-linecap="round"/>`,
        ),
      },
    },
    bg: `<rect width="400" height="300" fill="#17324A"/><path d="M0 190Q90 150 190 185T400 170V300H0z" fill="#B9793A"/><path d="M0 220Q130 190 260 222T400 210V300H0z" fill="#D79A55"/>${star(130, 60)}${star(260, 30)}${star(290, 90, 3)}${star(30, 90, 3)}`,
    mid: `<path d="M200 95L130 210h140z" fill="#EADBC0"/><path d="M200 95L165 210h-35zM200 95l35 115h35z" fill="#2B2B2B" opacity=".85"/>`,
  },
  room: {
    name: 'المجلس',
    items: {
      clock: {
        x: 70,
        y: 60,
        r: 28,
        a: `<circle cx="70" cy="60" r="22" fill="#fff" stroke="#3b2a1a" stroke-width="4"/><path d="M70 60V46M70 60h11" stroke="#111" stroke-width="3"/>`,
        b: `<circle cx="70" cy="60" r="22" fill="#fff" stroke="#3b2a1a" stroke-width="4"/><path d="M70 60V46M70 60h-11" stroke="#111" stroke-width="3"/>`,
      },
      frame: {
        x: 200,
        y: 62,
        r: 40,
        a: `<rect x="160" y="34" width="80" height="54" fill="#fff" stroke="#A9762F" stroke-width="5"/><path d="M165 83l22 -28 16 18 10 -10 22 20z" fill="#2F8F5B"/><circle cx="222" cy="48" r="6" fill="#FFB300"/>`,
        b: `<rect x="160" y="34" width="80" height="54" fill="#fff" stroke="#A9762F" stroke-width="5"/><path d="M165 83l22 -28 16 18 10 -10 22 20z" fill="#2F8F5B"/>`,
      },
      window: {
        x: 330,
        y: 80,
        r: 42,
        a: `<rect x="296" y="36" width="68" height="84" fill="#A8DBF5" stroke="#fff" stroke-width="6"/><path d="M330 36v84M296 78h68" stroke="#fff" stroke-width="5"/>`,
        b: `<rect x="296" y="36" width="68" height="84" fill="#A8DBF5" stroke="#fff" stroke-width="6"/><path d="M330 36v84" stroke="#fff" stroke-width="5"/>`,
      },
      lamp: {
        x: 120,
        y: 22,
        r: 24,
        a: `<path d="M120 0v14" stroke="#333" stroke-width="3"/><path d="M104 34l8 -20h16l8 20z" fill="#D92B2B"/>`,
        b: `<path d="M120 0v14" stroke="#333" stroke-width="3"/><path d="M104 34l8 -20h16l8 20z" fill="#FFB300"/>`,
      },
      c1: { x: 60, y: 172, r: 28, a: cushion(60, 188, '#7A35D9'), b: cushion(60, 188, '#C2185B') },
      c2: { x: 200, y: 172, r: 28, a: cushion(200, 188, '#7A35D9'), b: cushion(200, 188, '#7A35D9', '#FFC51F') },
      plant: {
        x: 374,
        y: 186,
        r: 28,
        a: g(
          374,
          214,
          `<path d="M-12 0h24l4 -20h-32z" fill="#B85C00"/><path d="M0 -20q-22 -14 -14 -36q10 12 14 30q2 -22 14 -30q8 22 -14 36z" fill="#1F7A4D"/>`,
        ),
        b: g(
          374,
          214,
          `<path d="M-12 0h24l4 -20h-32z" fill="#1F62E0"/><path d="M0 -20q-22 -14 -14 -36q10 12 14 30q2 -22 14 -30q8 22 -14 36z" fill="#1F7A4D"/>`,
        ),
      },
      tray: {
        x: 200,
        y: 250,
        r: 30,
        a: `<ellipse cx="200" cy="262" rx="44" ry="10" fill="#D9A62E"/>` + cup(180, 260, '#fff') + cup(200, 262, '#fff') + cup(220, 260, '#fff'),
        b: `<ellipse cx="200" cy="262" rx="44" ry="10" fill="#D9A62E"/>` + cup(180, 260, '#fff') + cup(220, 260, '#fff'),
      },
      cat: {
        x: 90,
        y: 250,
        r: 26,
        a: g(
          90,
          270,
          `<ellipse cy="-10" rx="20" ry="11" fill="#444"/><circle cx="18" cy="-20" r="9" fill="#444"/><path d="M11 -26l2 -9 6 6zM20 -29l6 -6 1 9z" fill="#444"/><path d="M-18 -12q-14 -4 -8 -18" stroke="#444" stroke-width="5" fill="none"/>`,
        ),
        b: '',
      },
      ball: {
        x: 310,
        y: 262,
        r: 20,
        a: `<circle cx="310" cy="262" r="13" fill="#fff" stroke="#111" stroke-width="3"/><path d="M310 254l7 5-3 8h-8l-3 -8z" fill="#111"/>`,
        b: `<circle cx="310" cy="262" r="13" fill="#FF8A1E" stroke="#111" stroke-width="3"/><path d="M297 262h26M310 249v26" stroke="#111" stroke-width="2"/>`,
      },
    },
    bg: `<rect width="400" height="300" fill="#E9D9B8"/><rect y="200" width="400" height="100" fill="#8E2B2B"/><path d="M0 212h400M0 288h400" stroke="#E9C46A" stroke-width="4" stroke-dasharray="14 8"/>`,
    mid: `<rect x="20" y="186" width="336" height="22" rx="6" fill="#5B2A86"/>`,
  },
  sea: {
    name: 'البحر',
    items: {
      sun: { x: 60, y: 48, r: 30, a: `<circle cx="60" cy="48" r="22" fill="#FFC51F"/>`, b: `<circle cx="60" cy="48" r="14" fill="#FFC51F"/>` },
      cloud: { x: 250, y: 44, r: 36, a: `<path d="M220 56q-2 -16 16 -16q8 -16 24 -6q18 -2 18 12q10 0 8 10z" fill="#fff"/>`, b: '' },
      sail: {
        x: 150,
        y: 100,
        r: 34,
        a: `<path d="M150 66v66" stroke="#5b3a20" stroke-width="4"/><path d="M154 68q34 28 30 58h-30z" fill="#fff"/><path d="M146 74v52h-26z" fill="#D92B2B"/>`,
        b: `<path d="M150 66v66" stroke="#5b3a20" stroke-width="4"/><path d="M154 68q34 28 30 58h-30z" fill="#fff"/><path d="M146 74v52h-26z" fill="#0B8A4F"/>`,
      },
      bird: {
        x: 320,
        y: 78,
        r: 22,
        a: `<path d="M304 78q8 -10 16 0q8 -10 16 0" stroke="#222" stroke-width="4" fill="none"/>`,
        b: `<path d="M304 78q8 -10 16 0q8 -10 16 0M300 96q6 -8 12 0q6 -8 12 0" stroke="#222" stroke-width="4" fill="none"/>`,
      },
      palm: { x: 356, y: 150, r: 42, a: palm(356, 232, 90), b: palm(356, 232, 62) },
      umb: {
        x: 262,
        y: 206,
        r: 34,
        a: g(
          262,
          256,
          `<path d="M0 0V-58" stroke="#6b4423" stroke-width="4"/><path d="M-36 -46q36 -40 72 0z" fill="#1F62E0"/><path d="M-12 -46q12 -38 24 0z" fill="#fff"/>`,
        ),
        b: g(262, 256, `<path d="M0 0V-58" stroke="#6b4423" stroke-width="4"/><path d="M-36 -46q36 -40 72 0z" fill="#1F62E0"/>`),
      },
      crab: {
        x: 80,
        y: 262,
        r: 24,
        a: g(
          80,
          264,
          `<ellipse rx="16" ry="10" fill="#D92B2B"/><path d="M-14 -6l-10 -10M14 -6l10 -10" stroke="#D92B2B" stroke-width="5"/><circle cx="-5" cy="-11" r="3"/><circle cx="5" cy="-11" r="3"/>`,
        ),
        b: g(
          80,
          264,
          `<ellipse rx="16" ry="10" fill="#7A35D9"/><path d="M-14 -6l-10 -10M14 -6l10 -10" stroke="#7A35D9" stroke-width="5"/><circle cx="-5" cy="-11" r="3"/><circle cx="5" cy="-11" r="3"/>`,
        ),
      },
      bucket: {
        x: 172,
        y: 262,
        r: 22,
        a: g(
          172,
          278,
          `<path d="M-14 -24h28l-5 24h-18z" fill="#FFC51F"/><path d="M-14 -24q14 -20 28 0" stroke="#333" stroke-width="3" fill="none"/>`,
        ),
        b: g(172, 278, `<path d="M-14 -24h28l-5 24h-18z" fill="#FFC51F"/>`),
      },
      fish: {
        x: 44,
        y: 160,
        r: 24,
        a: g(44, 160, `<ellipse rx="16" ry="9" fill="#FF8A1E"/><path d="M14 0l12 -8v16z" fill="#FF8A1E"/><circle cx="-8" cy="-2" r="2"/>`),
        b: g(
          44,
          160,
          `<g transform="scale(-1 1)"><ellipse rx="16" ry="9" fill="#FF8A1E"/><path d="M14 0l12 -8v16z" fill="#FF8A1E"/><circle cx="-8" cy="-2" r="2"/></g>`,
        ),
      },
      towel: {
        x: 312,
        y: 274,
        r: 26,
        a: `<path d="M286 266h52l8 20h-52z" fill="#C2185B"/><path d="M298 266l8 20M314 266l8 20" stroke="#fff" stroke-width="4"/>`,
        b: `<path d="M286 266h52l8 20h-52z" fill="#C2185B"/>`,
      },
    },
    bg: `<rect width="400" height="300" fill="#BFE9F7"/><rect y="128" width="400" height="90" fill="#1787B8"/><path d="M0 150q20 -8 40 0t40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0" stroke="#fff" stroke-width="3" fill="none" opacity=".5"/><path d="M0 214q200 -22 400 0v86H0z" fill="#F0D9A0"/>`,
    mid: `<path d="M106 130h90l-14 22h-62z" fill="#6b4423"/>`,
  },
};

/** يرسم المشهد. changed = مجموعة العناصر التي تظهر بنسختها المختلفة */
export function sceneSVG(id, changed = []) {
  const s = SCENES[id];
  if (!s) return '';
  const set = new Set(changed);
  const parts = Object.entries(s.items)
    .map(([k, it]) => (set.has(k) ? it.b : it.a))
    .join('');
  return `<svg viewBox="0 0 400 300" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${s.name}">${s.bg}${s.mid}${parts}</svg>`;
}
export function hitTest(id, diffs, x, y) {
  const s = SCENES[id];
  if (!s) return null;
  let best = null,
    bd = 1e9;
  for (const k of diffs) {
    const it = s.items[k];
    if (!it) continue;
    const d = Math.hypot(it.x - x, it.y - y);
    if (d <= it.r + 10 && d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}
