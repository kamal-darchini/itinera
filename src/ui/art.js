// Kamal, round 6: "theme backgrounds: add pictures; be more creative and artistic". Each theme is an
// original illustration in a quiet poster style, drawn here as inline SVG (no image file, nothing
// downloaded): Coastal a lighthouse, a sailboat and gulls over layered sea; Alpine ranges, pines, a cabin
// and a lake; Desert dunes, a low sun, saguaros and a camel caravan; City lights a skyline at dusk, a
// bridge, lit windows and stars; Classic a paper map with a compass rose, a dotted flight path and a stamp.
//
// Two layers per picture, in the same box so they line up (docs/design/themes.md, round 6):
//   base    every colour is a token in the text-safe band (light: WCAG luminance >= .785; dark: <= .0295),
//           so ink, ash and the theme's ink stay >= 4.5:1 wherever text crosses it (tested);
//   accents richer colours (the lighthouse, sails, pines, cacti, camels, lit windows, the compass, the
//           stamp), drawn only in the side margins of the start page, beside the centred column and above
//           the footer, where no text ever sits; they fade out once the page docks the chat.
// Shapes carry classes only (b1–b8 base, k1–k8 accents); styles.css maps them to each theme's tokens,
// so light and dark follow, and the picture never moves.
//
// Also here: the themed search mark (the working step's round, Kamal: "make the search rounds based
// on the theme"), one small SVG per theme; CSS shows the one for the theme on screen.

export const ART_THEMES = ['classic', 'coastal', 'alpine', 'desert', 'city'];

// The drawing helpers and the five pictures live in one closure, so their short names never meet the
// rest of the app in the one-file prototype build (scripts/build.mjs).
const ART_KIT = (() => {
  // ---- Tiny drawing helpers (strings only; fine in the browser, the build and the tests) -------------
  const n = (v) => Math.round(v * 10) / 10;
  const P = (cls, d, extra = '') => `<path class="${cls}" d="${d}"${extra}/>`;
  const C = (cls, cx, cy, r, extra = '') => `<circle class="${cls}" cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"${extra}/>`;
  const R = (cls, x, y, w, h, extra = '') => `<rect class="${cls}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${extra}/>`;
  const G = (attrs, body) => `<g ${attrs}>${body}</g>`;

  /** A deterministic random series (the same picture every time). */
  function rnd(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** A soft wave band: crests every `period`, mean line at y, filled down to `bottom`. */
  function waveBand(y, amp, period, phase = 0, bottom = 480) {
    const x0 = -period - phase;
    let d = `M${n(x0)} ${n(y)}`;
    for (let x = x0; x < 1480; x += period) d += `q${n(period / 4)} ${n(-amp)} ${n(period / 2)} 0t${n(period / 2)} 0`;
    return `${d}V${bottom}H${n(x0)}Z`;
  }
  /** The same wave as an open line (a crest of foam, a ridge highlight). */
  function waveLine(y, amp, period, phase = 0, from = -40, to = 1480) {
    const x0 = from - phase;
    let d = `M${n(x0)} ${n(y)}`;
    for (let x = x0; x < to; x += period) d += `q${n(period / 4)} ${n(-amp)} ${n(period / 2)} 0t${n(period / 2)} 0`;
    return d;
  }
  /** A smooth hill line through points (quadratic midpoints), filled down to `bottom`. */
  function hills(pts, bottom = 480) {
    let d = `M${pts[0][0]} ${bottom}L${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [x, y] = pts[i];
      const [x2, y2] = pts[i + 1];
      d += `Q${x} ${y} ${n((x + x2) / 2)} ${n((y + y2) / 2)}`;
    }
    const last = pts[pts.length - 1];
    return `${d}L${last[0]} ${last[1]}L${last[0]} ${bottom}Z`;
  }
  /** The top edge of hills() as an open line (a sunlit crest), the same curve. */
  function crest(pts) {
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [x, y] = pts[i];
      const [x2, y2] = pts[i + 1];
      d += `Q${x} ${y} ${n((x + x2) / 2)} ${n((y + y2) / 2)}`;
    }
    const last = pts[pts.length - 1];
    return `${d}L${last[0]} ${last[1]}`;
  }
  /** A soft cloud on a flat base, left end at (x, y), width about 170 × s. */
  const cloud = (x, y, s = 1) => `M${n(x + 20 * s)} ${y}q${n(-28 * s)} ${n(-2 * s)} ${n(-20 * s)} ${n(-10 * s)}q${n(4 * s)} ${n(-14 * s)} ${n(30 * s)} ${n(-12 * s)}q${n(18 * s)} ${n(-26 * s)} ${n(52 * s)} ${n(-18 * s)}q${n(16 * s)} ${n(-26 * s)} ${n(50 * s)} ${n(-16 * s)}q${n(34 * s)} ${n(-4 * s)} ${n(40 * s)} ${n(22 * s)}q${n(28 * s)} ${n(2 * s)} ${n(26 * s)} ${n(22 * s)}Z`;
  /** A jagged ridge through points, filled down to `bottom`. */
  const ridge = (pts, bottom = 480) => `M${pts[0][0]} ${bottom}${pts.map(([x, y]) => `L${x} ${y}`).join('')}L${pts[pts.length - 1][0]} ${bottom}Z`;
  /** Snow on a peak: a small cap under the summit. */
  const snowcap = (x, y, w, h) => `M${x} ${y}L${n(x - w / 2)} ${n(y + h)}L${n(x - w / 6)} ${n(y + h * 0.7)}L${x} ${n(y + h)}L${n(x + w / 5)} ${n(y + h * 0.65)}L${n(x + w / 2)} ${n(y + h)}Z`;
  /** A pine: three stacked tiers and a trunk; base at (x, y), height h. */
  function pine(x, y, h, dark = 'k1', light = 'k2', trunk = 'k3') {
    const w = h * 0.42;
    const tier = (top, bot, half) => `M${n(x)} ${n(top)}L${n(x - half)} ${n(bot)}L${n(x + half)} ${n(bot)}Z`;
    return R(trunk, x - h * 0.035, y - h * 0.12, h * 0.07, h * 0.12)
      + P(dark, tier(y - h, y - h * 0.55, w * 0.55) + tier(y - h * 0.78, y - h * 0.3, w * 0.75) + tier(y - h * 0.55, y - h * 0.1, w))
      + P(light, `M${n(x)} ${n(y - h)}L${n(x + w * 0.55)} ${n(y - h * 0.55)}L${n(x)} ${n(y - h * 0.62)}Z M${n(x)} ${n(y - h * 0.78)}L${n(x + w * 0.75)} ${n(y - h * 0.3)}L${n(x)} ${n(y - h * 0.38)}Z M${n(x)} ${n(y - h * 0.55)}L${n(x + w)} ${n(y - h * 0.1)}L${n(x)} ${n(y - h * 0.16)}Z`);
  }
  /** A gull: two soft arcs. */
  const gull = (x, y, s) => `M${n(x - s)} ${n(y)}q${n(s / 2)} ${n(-s * 0.55)} ${n(s)} 0q${n(s / 2)} ${n(-s * 0.55)} ${n(s)} 0`;
  /** A saguaro: trunk and two arms, rounded; base at (x, y), height h. */
  function saguaro(x, y, h, cls, shade) {
    const w = h * 0.16;
    const trunk = `M${n(x - w / 2)} ${y}V${n(y - h + w / 2)}a${n(w / 2)} ${n(w / 2)} 0 0 1 ${n(w)} 0V${y}Z`;
    const armL = `M${n(x - w / 2)} ${n(y - h * 0.42)}h${n(-w * 1.1)}a${n(w / 2.2)} ${n(w / 2.2)} 0 0 1 ${n(-w / 2.2)} ${n(-w / 2.2)}V${n(y - h * 0.72)}a${n(w / 2.4)} ${n(w / 2.4)} 0 0 1 ${n(w * 0.84)} 0V${n(y - h * 0.55)}h${n(w * 0.77)}Z`;
    const armR = `M${n(x + w / 2)} ${n(y - h * 0.56)}h${n(w * 0.9)}V${n(y - h * 0.86)}a${n(w / 2.4)} ${n(w / 2.4)} 0 0 1 ${n(w * 0.84)} 0V${n(y - h * 0.52)}a${n(w / 2.2)} ${n(w / 2.2)} 0 0 1 ${n(-w / 2.2)} ${n(w / 2.2)}h${n(-w * 1.25)}Z`;
    return P(cls, trunk + armL + armR) + P(shade, `M${n(x + w * 0.12)} ${y}V${n(y - h + w * 0.7)}a${n(w * 0.38)} ${n(w * 0.38)} 0 0 1 ${n(w * 0.38)} 0V${y}Z`);
  }
  /** A camel walking right, base of the feet at (x, y), scale s (about 46 × 34 at s = 1). */
  function camel(x, y, s, cls) {
    const t = (px, py) => `${n(x + px * s)} ${n(y + py * s)}`;
    return P(cls, `M${t(0, -18)}C${t(2, -30)} ${t(10, -34)} ${t(15, -26)}C${t(19, -33)} ${t(27, -33)} ${t(30, -24)}L${t(36, -27)}C${t(38, -34)} ${t(42, -36)} ${t(46, -33)}L${t(46, -30)}L${t(41, -29)}L${t(38, -19)}L${t(33, -16)}L${t(32, 0)}L${t(30, 0)}L${t(29, -13)}L${t(24, -13)}L${t(23, 0)}L${t(21, 0)}L${t(19, -14)}L${t(11, -14)}L${t(10, 0)}L${t(8, 0)}L${t(7, -14)}L${t(4, -15)}L${t(3, 0)}L${t(1, 0)}L${t(1, -15)}C${t(-1, -14)} ${t(-2, -12)} ${t(-3, -6)}L${t(-1.6, -6)}C${t(-1, -11)} ${t(-0.5, -14)} ${t(0, -18)}Z`);
  }
  /** A five-point star. */
  function star(cx, cy, r) {
    let d = '';
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI / 5) * i - Math.PI / 2;
      const rr = i % 2 ? r * 0.42 : r;
      d += `${i ? 'L' : 'M'}${n(cx + rr * Math.cos(a))} ${n(cy + rr * Math.sin(a))}`;
    }
    return `${d}Z`;
  }

  /** Lit windows on a tower: a grid, some lit (k2 warm, k3 soft), deterministic. */
  function windows(x, y, w, h, seed, cols, rows) {
    const r = rnd(seed);
    const cw = w / cols;
    const rh = h / rows;
    let warm = '';
    let soft = '';
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const v = r();
      const cell = `M${n(x + i * cw + cw * 0.28)} ${n(y + j * rh + rh * 0.25)}h${n(cw * 0.44)}v${n(rh * 0.5)}h${n(-cw * 0.44)}Z`;
      if (v < 0.3) warm += cell; else if (v < 0.52) soft += cell;
    }
    return (warm ? P('k2', warm) : '') + (soft ? P('k3', soft) : '');
  }

  // ---- The pictures ---------------------------------------------------------------------------------
  // Bottom layer: viewBox 1440 × 480, full width, anchored at the bottom of the window.
  // Top layer: viewBox 1440 × 300, full width, anchored at the top.
  // Accents keep to x 20–220 and 1220–1420 (the side margins at 1100–1520 px) and above y 345 (the footer).

  function coastal() {
    const bottomBase = [
      P('b6', hills([[-40, 246], [60, 214], [170, 196], [300, 222], [420, 240], [520, 246]], 250)),
      P('b6', hills([[930, 248], [1040, 230], [1160, 204], [1290, 190], [1380, 214], [1480, 236]], 250)),
      R('b1', -40, 244, 1520, 240),
      P('b7', 'M1232 266h76M1246 278h48M1258 290h24', ' fill="none" stroke-width="2.5" stroke-linecap="round" class-s="1"'),
      P('b2', waveBand(300, 7, 190, 40)),
      P('b4', waveLine(298, 7, 190, 40), ' fill="none" stroke-width="2" class-s="1"'),
      P('b3', waveBand(352, 10, 250, 110)),
      P('b4', waveLine(350, 10, 250, 110), ' fill="none" stroke-width="2.5" class-s="1"'),
      P('b5', 'M-40 418Q180 402 380 420T760 458Q860 470 980 480H-40Z'),
      P('b4', 'M-40 416Q180 400 380 418T760 456Q860 468 980 478', ' fill="none" stroke-width="3" class-s="1"'),
      P('b2', waveBand(452, 6, 300, 30)),
    ].join('');
    const bottomAcc = [
      // Left: a lighthouse on its rock, its light on.
      P('k7', 'M114 185L206 170Q210 185 206 200Z M106 185L24 172Q20 185 24 198Z', ' opacity=".3"'),
      P('k5', 'M26 352Q40 326 74 330Q96 318 120 326Q150 320 168 336Q196 340 206 356Z'),
      P('k8', 'M74 330Q96 318 120 326Q150 320 168 336L150 340Q122 330 96 336Z'),
      P('k3', 'M96 332L101 200H119L124 332Z'),
      P('k1', 'M98.6 276L99.8 246H120.2L121.4 276Z M100.6 222L101.4 202H118.6L119.4 222Z M97.4 330L98.2 300H121.8L122.6 330Z'),
      R('k2', 93, 194, 34, 6),
      R('k7', 102, 176, 16, 18),
      P('k2', 'M100 176H120M110 176V194', ' fill="none" stroke-width="2" class-s="1"'),
      P('k2', 'M98 177L110 160L122 177Z'),
      // Right: a sailboat.
      P('k2', 'M1262 334H1366L1350 350H1278Z'),
      P('k2', 'M1312 210V334', ' fill="none" stroke-width="2.5" class-s="1"'),
      P('k3', 'M1316 214Q1350 270 1378 326H1316Z'),
      P('k4', 'M1308 232Q1286 280 1266 326H1308Z'),
      P('k1', 'M1312 210L1330 216L1312 222Z'),
      P('k6', 'M1270 362h60M1292 372h44', ' fill="none" stroke-width="2" stroke-linecap="round" opacity=".45" class-s="1"'),
    ].join('');
    const topBase = [
      C('b8', 1270, 118, 104), C('b7', 1270, 118, 66),
      P('b4', cloud(214, 92, 1) + cloud(700, 58, 0.72)),
    ].join('');
    const topAcc = [
      C('k7', 1270, 118, 40),
      P('k6', [gull(80, 150, 16), gull(130, 122, 12), gull(170, 160, 9), gull(1330, 214, 13), gull(1370, 190, 9)].join(''), ' fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class-s="1"'),
    ].join('');
    return { bottomBase, bottomAcc, topBase, topAcc };
  }

  function alpine() {
    const far = [[-40, 236], [40, 214], [110, 226], [190, 168], [260, 206], [330, 186], [420, 132], [500, 196], [590, 170], [680, 214], [760, 158], [850, 118], [940, 184], [1020, 160], [1110, 206], [1190, 146], [1280, 196], [1360, 172], [1480, 220]];
    const mid = [[-40, 280], [70, 248], [170, 270], [280, 232], [390, 266], [520, 238], [640, 276], [760, 250], [880, 278], [1000, 240], [1120, 270], [1240, 236], [1350, 262], [1480, 248]];
    const bottomBase = [
      P('b1', ridge(far, 330)),
      P('b4', snowcap(420, 132, 52, 26) + snowcap(850, 118, 58, 30) + snowcap(190, 168, 40, 20) + snowcap(1190, 146, 48, 24) + snowcap(760, 158, 40, 18)),
      P('b6', waveBand(262, 5, 320, 80, 300)),
      P('b2', ridge(mid, 360)),
      P('b3', hills([[-40, 338], [120, 316], [300, 334], [520, 312], [760, 336], [980, 314], [1200, 332], [1360, 318], [1480, 330]], 400)),
      R('b5', -40, 384, 1520, 100),
      P('b2', 'M-40 384L120 404L280 392L520 410L760 394L980 412L1200 396L1480 406V384Z'),
    ].join('');
    const bottomAcc = [
      // Left: pines on the shore.
      pine(54, 352, 96), pine(104, 348, 132), pine(150, 354, 86), pine(196, 350, 112),
      // Right: a cabin with its window lit, and pines.
      P('k6', 'M1262 352V318L1290 296L1318 318V352Z'),
      P('k1', 'M1254 322L1290 290L1326 322L1320 326L1290 300L1260 326Z'),
      R('k5', 1282, 326, 14, 12),
      R('k3', 1302, 292, 7, 16),
      pine(1236, 354, 104), pine(1352, 350, 128), pine(1398, 356, 90),
    ].join('');
    const topBase = [
      C('b8', 1250, 96, 92), C('b7', 1250, 96, 54),
      P('b4', cloud(250, 84, 0.9) + cloud(780, 52, 0.66)),
    ].join('');
    const topAcc = [
      C('k7', 1250, 96, 32),
      P('k4', [gull(70, 130, 11), gull(104, 110, 8), gull(1340, 170, 10), gull(1372, 152, 7)].join(''), ' fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class-s="1"'),
    ].join('');
    return { bottomBase, bottomAcc, topBase, topAcc };
  }

  function desert() {
    const D1 = [[-40, 270], [160, 252], [380, 282], [620, 258], [860, 286], [1100, 254], [1300, 276], [1480, 262]];
    const D2 = [[-40, 330], [200, 306], [460, 346], [760, 312], [1040, 350], [1300, 318], [1480, 336]];
    const D3 = [[-40, 410], [260, 380], [600, 420], [940, 386], [1240, 418], [1480, 396]];
    const bottomBase = [
      C('b7', 1290, 236, 124), C('b6', 1290, 236, 70),
      P('b1', 'M-40 256H90L112 226H260L282 256H560L572 240H660L676 256H900L918 222H1010L1028 256H1480V300H-40Z'),
      P('b2', hills(D1, 480)),
      P('b5', crest(D1), ' fill="none" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="150 260" class-s="1"'),
      P('b3', hills(D2, 480)),
      P('b5', crest(D2), ' fill="none" stroke-width="3" stroke-linecap="round" stroke-dasharray="210 330" stroke-dashoffset="-60" class-s="1"'),
      P('b4', hills(D3, 480)),
      P('b5', crest(D3), ' fill="none" stroke-width="3" stroke-linecap="round" stroke-dasharray="260 420" stroke-dashoffset="-120" class-s="1"'),
    ].join('');
    const bottomAcc = [
      // Left: saguaros on the dune.
      P('k4', 'M30 346q30-14 70-6q40-10 70 2q20 4 30 10H30Z'),
      saguaro(66, 344, 116, 'k2', 'k3'), saguaro(160, 346, 74, 'k2', 'k3'),
      // Right: a caravan along the crest.
      camel(1236, 318, 0.92, 'k1'), camel(1292, 314, 1, 'k1'), camel(1352, 318, 0.86, 'k1'),
      P('k1', 'M1250 300l10-14 8 2-6 14Z'),
      P('k5', 'M1228 320Q1300 306 1420 322', ' fill="none" stroke-width="2" stroke-linecap="round" class-s="1"'),
    ].join('');
    const topBase = [
      P('b8', cloud(170, 96, 0.8) + cloud(760, 62, 0.6)),
    ].join('');
    const topAcc = [
      P('k6', [gull(84, 150, 10), gull(118, 132, 7), gull(1352, 132, 9)].join(''), ' fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class-s="1"'),
    ].join('');
    return { bottomBase, bottomAcc, topBase, topAcc };
  }

  function city() {
    // A skyline as blocks, deterministic.
    const sky = (seed, base, minH, maxH, step) => {
      const r = rnd(seed);
      let d = `M-40 ${base}`;
      let x = -40;
      while (x < 1480) {
        const w = step * (0.6 + r());
        const h = minH + (maxH - minH) * r();
        d += `V${n(base - h)}H${n(x + w)}`;
        x += w;
      }
      return `${d}V${base}Z`;
    };
    const bottomBase = [
      P('b1', `${sky(7, 330, 40, 130, 58)}`),
      P('b2', `${sky(19, 352, 20, 84, 74)}`),
      R('b3', -40, 352, 1520, 130),
      // The bridge: towers, the deck and its cables.
      P('b4', 'M548 352V226h14V352ZM878 352V226h14V352ZM380 344H1060V352H380Z'),
      P('b4', 'M380 344Q470 300 555 228Q720 330 885 228Q970 300 1060 344', ' fill="none" stroke-width="3" class-s="1"'),
      P('b2', 'M120 372h160M420 386h280M780 374h240M1120 390h200M240 404h120M620 410h160M980 412h140', ' fill="none" stroke-width="3" stroke-linecap="round" class-s="1"'),
    ].join('');
    const bottomAcc = [
      // Left: towers with lit windows.
      P('k1', 'M24 352V214H78V352Z M84 352V160H132V352Z M138 352V238H196V352Z M100 160V136H116V160Z'),
      windows(28, 222, 46, 124, 3, 4, 9), windows(88, 170, 40, 176, 5, 3, 13), windows(142, 246, 50, 100, 11, 4, 7),
      C('k4', 108, 132, 3.5),
      // Right: towers, a spire.
      P('k1', 'M1236 352V230H1290V352Z M1296 352V176H1350V352Z M1356 352V246H1412V352Z M1316 176L1323 128L1330 176Z'),
      windows(1240, 238, 46, 108, 13, 4, 8), windows(1300, 186, 46, 160, 17, 4, 12), windows(1360, 254, 48, 92, 23, 4, 7),
      C('k4', 1323, 126, 3.5),
    ].join('');
    const topBase = [
      C('b6', 1262, 92, 84), C('b5', 1262, 92, 44),
    ].join('');
    const r = rnd(41);
    let stars = '';
    for (let i = 0; i < 18; i++) {
      const left = i % 2 === 0;
      const x = left ? 24 + r() * 190 : 1226 + r() * 190;
      const y = 30 + r() * 230;
      stars += i % 6 === 0 ? star(x, y, 5) : `M${n(x)} ${n(y)}m-1.6 0a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0`;
    }
    const topAcc = [
      C('k5', 1262, 92, 26), C('b5', 1274, 84, 22),
      P('k5', stars),
    ].join('');
    return { bottomBase, bottomAcc, topBase, topAcc };
  }

  function classic() {
    // A paper map: soft land, lines of latitude, a coast.
    const bottomBase = [
      P('b2', 'M-40 480V330Q60 300 150 318Q230 284 330 300Q400 270 470 296Q520 330 600 318Q700 300 760 336Q820 372 900 350Q980 318 1060 330Q1150 300 1240 318Q1330 296 1420 312L1480 306V480Z'),
      P('b3', 'M-40 380Q360 360 720 382T1480 380M-40 430Q360 412 720 432T1480 430', ' fill="none" stroke-width="1.5" class-s="1"'),
      P('b3', 'M150 330Q230 312 330 326Q400 304 470 322M900 366Q980 342 1060 352Q1150 330 1240 342', ' fill="none" stroke-width="1.5" class-s="1"'),
    ].join('');
    // The compass rose (left) and the stamp with its postmark (right).
    const rose = (cx, cy, r) => {
      const pts = (rot, len, w) => { const a = (rot * Math.PI) / 180; const p = (ang, l) => `${n(cx + l * Math.sin(ang))} ${n(cy - l * Math.cos(ang))}`; return `M${p(a, len)}L${p(a + Math.PI / 2, w)}L${n(cx)} ${n(cy)}L${p(a - Math.PI / 2, w)}Z`; };
      return C('k3', cx, cy, r * 1.06) + C('k1', cx, cy, r * 1.06, ' fill="none" stroke-width="1.5" class-s="1"') + C('k1', cx, cy, r * 0.9, ' fill="none" stroke-width="1" stroke-dasharray="2 4" class-s="1"')
        + P('k6', [45, 135, 225, 315].map((d) => pts(d, r * 0.6, r * 0.12)).join(''))
        + P('k1', [90, 180, 270].map((d) => pts(d, r * 0.86, r * 0.16)).join(''))
        + P('k2', pts(0, r * 0.92, r * 0.16))
        + C('k3', cx, cy, r * 0.07) + C('k1', cx, cy, r * 0.07, ' fill="none" stroke-width="1.5" class-s="1"');
    };
    const perf = (x, y, w, h, r) => {
      let d = `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
      for (let i = x + 7; i < x + w - 3; i += 12) d += `M${i} ${y}m-${r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0-${2 * r} 0M${i} ${y + h}m-${r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0-${2 * r} 0`;
      for (let j = y + 7; j < y + h - 3; j += 12) d += `M${x} ${j}m-${r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0-${2 * r} 0M${x + w} ${j}m-${r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0-${2 * r} 0`;
      return d;
    };
    const bottomAcc = [
      rose(118, 250, 74),
      G('transform="rotate(-6 1316 250)"', P('k4', perf(1262, 186, 108, 128, 3.2), ' fill-rule="evenodd"')
        + R('k5', 1272, 196, 88, 108) + R('k7', 1276, 200, 80, 100)
        + C('k8', 1336, 228, 12) + P('k5', 'M1276 300V268L1300 246L1318 262L1336 238L1356 266V300Z') + P('k3', 'M1276 300V282Q1316 270 1356 284V300Z')),
      C('k1', 1262, 322, 34, ' fill="none" stroke-width="1.6" opacity=".7" class-s="1"'), C('k1', 1262, 322, 26, ' fill="none" stroke-width="1" opacity=".7" class-s="1"'),
      P('k1', 'M1300 306q14-8 28 0t28 0t28 0M1300 318q14-8 28 0t28 0t28 0M1300 330q14-8 28 0t28 0t28 0', ' fill="none" stroke-width="1.6" opacity=".7" class-s="1"'),
    ].join('');
    const topBase = [
      P('b3', 'M-40 150Q720 40 1480 150M-40 250Q720 150 1480 250', ' fill="none" stroke-width="1.5" class-s="1"'),
    ].join('');
    const topAcc = [
      // The dotted route of the logo: from a ring at the left, up and away; on the right, down to a terra point.
      P('k1', 'M60 282C80 200 140 120 230 70', ' fill="none" stroke-width="3" stroke-linecap="round" stroke-dasharray="0.1 10" class-s="1"'),
      C('k3', 60, 282, 8), C('k1', 60, 282, 8, ' fill="none" stroke-width="3" class-s="1"'),
      G('transform="translate(196 92) rotate(-32)"', P('k1', 'M-14 0l26-10 4 4-14 8 12 6-3 3-17-4-8 6-3-2 6-8z')),
      P('k1', 'M1220 40C1310 70 1370 140 1384 226', ' fill="none" stroke-width="3" stroke-linecap="round" stroke-dasharray="0.1 10" class-s="1"'),
      C('k2', 1386, 238, 11),
    ].join('');
    return { bottomBase, bottomAcc, topBase, topAcc };
  }

  return { n, scenes: { classic, coastal, alpine, desert, city } };
})();


/**
 * The picture for one theme: four SVGs (base and accents, bottom and top), decorative only.
 * Paths drawn as lines carry `class-s` and are given stroke colour (not fill) by CSS.
 */
export function artHtml(themeId) {
  const id = ART_THEMES.includes(themeId) ? themeId : 'classic';
  const s = ART_KIT.scenes[id]();
  const svg = (cls, vb, ar, body) => `<svg class="${cls}" viewBox="${vb}" preserveAspectRatio="${ar}" focusable="false" aria-hidden="true">${body.replace(/ class-s="1"/g, ' data-s="1"')}</svg>`;
  return svg('opart-b opart-bot', '0 0 1440 480', 'xMidYMax meet', s.bottomBase)
    + svg('opart-k opart-bot', '0 0 1440 480', 'xMidYMax meet', s.bottomAcc)
    + svg('opart-b opart-top', '0 0 1440 300', 'xMidYMin meet', s.topBase)
    + svg('opart-k opart-top', '0 0 1440 300', 'xMidYMin meet', s.topAcc);
}

/** The classes the pictures use: base b1–b8 (text-safe tokens) and accents k1–k8. */
export const ART_BASE = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'];
export const ART_ACCENTS = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8'];

// ---- The themed search mark (the working step's round) --------------------------------------------
// 24 × 24, inside the step's ring. Classic: a small plane on the logo's dotted circle; Coastal: waves
// rolling in a porthole; Alpine: a sun rising and setting behind a ridge; Desert: a turning sun over a
// dune; City lights: windows coming on in two towers. Calm (2.4–9 s loops); reduced motion: a still frame.
export function searchMarkSvg() {
  const { n } = ART_KIT;
  const clip = '<clipPath id="smclip"><circle cx="12" cy="12" r="10.25"/></clipPath>';
  const wave = (y, a) => { let d = `M-12 ${y}`; for (let i = 0; i < 8; i++) d += `q3 ${-a} 6 0t6 0`; return `${d}V26H-12Z`; };
  const rays = Array.from({ length: 8 }, (_, i) => { const a = (Math.PI / 4) * i; return `M${n(12 + 5.2 * Math.cos(a))} ${n(10 + 5.2 * Math.sin(a))}L${n(12 + 7.4 * Math.cos(a))} ${n(10 + 7.4 * Math.sin(a))}`; }).join('');
  const win = (x, y, k) => `<rect class="smw smw${k}" x="${x}" y="${y}" width="1.8" height="2"/>`;
  return `<svg class="smk" viewBox="0 0 24 24" width="24" height="24" focusable="false" aria-hidden="true"><defs>${clip}</defs>
<g class="sm sm-classic"><circle class="sm-dots" cx="12" cy="12" r="8.5"/><g class="sm-orbit"><path class="sm-ink" d="M12 1.6l3.2 1.9-0.5 0.7-1.9-0.6 0.3 1.7-0.7 0.4-1-1.6-1.5 0.6-0.3-0.5z"/></g><circle class="sm-acc" cx="12" cy="12" r="2.2"/></g>
<g class="sm sm-coastal" clip-path="url(#smclip)"><rect class="sm-soft" x="0" y="0" width="24" height="24"/><circle class="sm-sun" cx="16" cy="8" r="2.6"/><path class="sm-acc sm-w1" d="${wave(13.5, 2.2)}"/><path class="sm-ink sm-w2" d="${wave(16.5, 2)}"/></g>
<g class="sm sm-alpine" clip-path="url(#smclip)"><rect class="sm-soft" x="0" y="0" width="24" height="24"/><circle class="sm-sun sm-rise" cx="14.5" cy="10" r="3.4"/><path class="sm-ink" d="M-1 24V17L5 11L8.5 14L13 8L19 15L22 12.5L25 15V24Z"/><path class="sm-snow" d="M13 8L11.6 10L12.7 9.6L13.6 10.6L14.4 9.6Z"/></g>
<g class="sm sm-desert" clip-path="url(#smclip)"><rect class="sm-soft" x="0" y="0" width="24" height="24"/><g class="sm-turn"><path class="sm-ray" d="${rays}"/></g><circle class="sm-ink" cx="12" cy="10" r="3.6"/><path class="sm-acc" d="M-1 24V18Q6 14.5 12 17.5T25 16.5V24Z"/></g>
<g class="sm sm-city" clip-path="url(#smclip)"><rect class="sm-soft" x="0" y="0" width="24" height="24"/><circle class="sm-sun" cx="17.5" cy="6.5" r="1.3"/><path class="sm-ink" d="M4 24V11H10V24Z M11 24V6.5H18V24Z"/>${win(5.2, 13, 1)}${win(7.4, 16.4, 2)}${win(5.2, 19.8, 3)}${win(12.4, 9, 2)}${win(15.2, 12.4, 1)}${win(12.4, 15.8, 3)}${win(15.2, 19.2, 2)}</g>
<circle class="sm-ring" cx="12" cy="12" r="11.25"/></svg>`;
}
