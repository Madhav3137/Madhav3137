import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import * as simpleIcons from "simple-icons";
import subsetFont from "subset-font";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CONFIG_PATH = path.join(__dirname, "config.json");
const DATA_PATH = path.join(__dirname, "data", "github.json");
const CARDS_DIR = path.join(__dirname, "cards");
const README_PATH = path.join(ROOT, "README.md");

const FONT_REGULAR_PATH = path.join(
  ROOT,
  "node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2"
);
const FONT_BOLD_PATH = path.join(
  ROOT,
  "node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2"
);

const config = JSON.parse(await readFile(CONFIG_PATH, "utf8"));
const fontRegularBuf = await readFile(FONT_REGULAR_PATH);
const fontBoldBuf = await readFile(FONT_BOLD_PATH);

// ---------------------------------------------------------------------------
// Utility helpers
// ---------------------------------------------------------------------------

function esc(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function slugify(str) {
  return String(str)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function shortHash(text) {
  return createHash("sha256").update(text).digest("hex").slice(0, 7);
}

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapText(text, maxChars, maxLines = 3, firstLineMaxChars = maxChars) {
  const words = String(text ?? "").trim().split(/\s+/);
  const lines = [];
  let current = "";
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const limit = lines.length === 0 ? firstLineMaxChars : maxChars;
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= limit) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (lines.length === maxLines - 1) {
        const rest = [word, ...words.slice(i + 1)].join(" ");
        const nextLimit = lines.length === 0 ? firstLineMaxChars : maxChars;
        lines.push(rest.length > nextLimit ? `${rest.slice(0, Math.max(0, nextLimit - 1)).trimEnd()}…` : rest);
        return lines;
      }
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function formatDateShort(isoDate) {
  if (!isoDate) return "—";
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function formatDateWithYear(isoDate) {
  if (!isoDate) return "—";
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatRange(start, end) {
  if (!start || !end) return "No active days";
  if (start === end) return formatDateWithYear(start);
  const sYear = start.slice(0, 4);
  const eYear = end.slice(0, 4);
  if (sYear === eYear) {
    return `${formatDateShort(start)} – ${formatDateWithYear(end)}`;
  }
  return `${formatDateWithYear(start)} – ${formatDateWithYear(end)}`;
}

// ---------------------------------------------------------------------------
// Subset & cache embedded JetBrains Mono font per unique character set
// ---------------------------------------------------------------------------

const fontCache = new Map();

async function getEmbeddedFonts(chars) {
  const unique = [...new Set([" ", ...chars])].sort().join("");
  if (fontCache.has(unique)) return fontCache.get(unique);

  const [regSub, boldSub] = await Promise.all([
    subsetFont(fontRegularBuf, unique, { targetFormat: "woff2" }),
    subsetFont(fontBoldBuf, unique, { targetFormat: "woff2" }),
  ]);

  const css = `
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 400;
  font-display: block;
  src: url('data:font/woff2;base64,${Buffer.from(regSub).toString("base64")}') format('woff2');
}
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 700;
  font-display: block;
  src: url('data:font/woff2;base64,${Buffer.from(boldSub).toString("base64")}') format('woff2');
}`.trim();

  fontCache.set(unique, css);
  return css;
}

// ---------------------------------------------------------------------------
// Icons: simple-icons with clean line-icon fallbacks (Java, LinkedIn, UI icons)
// ---------------------------------------------------------------------------

const CUSTOM_ICONS = {
  java: {
    type: "stroke",
    viewBox: "0 0 24 24",
    body: `<path d="M5 10h11v4a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5v-4z" stroke-width="1.8" stroke-linejoin="round"/><path d="M16 11h2a2.5 2.5 0 0 1 0 5h-2" stroke-width="1.8" stroke-linecap="round"/><path d="M4 21h14" stroke-width="1.8" stroke-linecap="round"/><path d="M8.5 6.8c0-1.1 1-1.3 1-2.5 0-.8-.4-1.3-.8-1.6" stroke-width="1.6" stroke-linecap="round"/><path d="M12.2 6.8c0-1.1 1-1.3 1-2.5 0-.8-.4-1.3-.8-1.6" stroke-width="1.6" stroke-linecap="round"/>`,
  },
  linkedin: {
    type: "stroke",
    viewBox: "0 0 24 24",
    body: `<rect x="3" y="3" width="18" height="18" rx="3" stroke-width="1.8"/><path d="M8 10.5v6" stroke-width="1.8" stroke-linecap="round"/><circle cx="8" cy="7.5" r="1" fill="currentColor" stroke="none"/><path d="M12 16.5v-6" stroke-width="1.8" stroke-linecap="round"/><path d="M12 12.6c0-1.3 1-2.1 2.2-2.1 1.3 0 2.3.8 2.3 2.4v3.6" stroke-width="1.8" stroke-linecap="round"/>`,
  },
};

function getSimpleIcon(slug) {
  if (!slug) return null;
  const key = `si${slug.charAt(0).toUpperCase()}${slug.slice(1)}`;
  return simpleIcons[key] ?? null;
}

function renderIconSvg(name, x, y, size, color) {
  if (CUSTOM_ICONS[name]) {
    const ic = CUSTOM_ICONS[name];
    return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${ic.viewBox}" fill="none" stroke="${color}" color="${color}">${ic.body}</svg>`;
  }
  const si = getSimpleIcon(name);
  if (si) {
    return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${color}"><path d="${si.path}"/></svg>`;
  }
  // Minimal geometric fallback icon
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 12h6M12 9v6" stroke-linecap="round"/></svg>`;
}

// ---------------------------------------------------------------------------
// 5x7 Pixel Font (for Header name)
// ---------------------------------------------------------------------------

const PIXEL_FONT_5X7 = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01111", "10000", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

function buildPixelNameSet(text) {
  const letters = text.toUpperCase().split("");
  const set = new Set();
  const colsPerChar = 6; // 5px + 1px gap
  const padLeft = 2;
  const padTop = 1;
  letters.forEach((ch, idx) => {
    const glyph = PIXEL_FONT_5X7[ch] ?? PIXEL_FONT_5X7[" "];
    const colStart = padLeft + idx * colsPerChar;
    glyph.forEach((rowStr, r) => {
      for (let c = 0; c < rowStr.length; c++) {
        if (rowStr[c] === "1") {
          set.add(`${colStart + c},${padTop + r}`);
        }
      }
    });
  });
  const totalCols = padLeft * 2 + letters.length * colsPerChar - 1;
  const totalRows = 7 + padTop * 2;
  return { set, totalCols, totalRows };
}

// ---------------------------------------------------------------------------
// Avatar processing (40x40 rounded square grid, 7 accent shades)
// ---------------------------------------------------------------------------

async function loadAvatarGrid(size = 40) {
  const avatarPath = path.join(ROOT, config.avatar);
  const meta = await sharp(avatarPath).metadata();
  const crop = config.avatarCrop ?? { x: 0.03, y: 0.088, size: 0.454 };
  const side = Math.round(Math.min(meta.width, meta.height) * crop.size);
  const left = Math.max(0, Math.min(meta.width - side, Math.round(meta.width * crop.x)));
  const top = Math.max(0, Math.min(meta.height - side, Math.round(meta.height * crop.y)));

  const { data, info } = await sharp(avatarPath)
    .extract({ left, top, width: side, height: side })
    .resize(size, size, { fit: "cover", kernel: "lanczos3" })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const ch = info.channels;
  // Sample top-left & top-right background corners
  const bgTL = [data[0], data[1], data[2]];
  const bgTR = [data[(size - 1) * ch], data[(size - 1) * ch + 1], data[(size - 1) * ch + 2]];

  const visited = new Uint8Array(size * size);
  const isBg = (i) => {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const d1 = Math.hypot(r - bgTL[0], g - bgTL[1], b - bgTL[2]);
    const d2 = Math.hypot(r - bgTR[0], g - bgTR[1], b - bgTR[2]);
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    return Math.min(d1, d2) < 42 && sat < 24;
  };

  const stack = [];
  for (let x = 0; x < size; x++) {
    stack.push(x);
    stack.push((size - 1) * size + x);
  }
  for (let y = 0; y < size; y++) {
    stack.push(y * size);
    stack.push(y * size + (size - 1));
  }

  while (stack.length) {
    const idx = stack.pop();
    if (visited[idx]) continue;
    if (!isBg(idx * ch)) continue;
    visited[idx] = 1;
    const x = idx % size;
    const y = (idx - x) / size;
    if (x > 0) stack.push(idx - 1);
    if (x < size - 1) stack.push(idx + 1);
    if (y > 0) stack.push(idx - size);
    if (y < size - 1) stack.push(idx + size);
  }

  // Gather foreground luminance values for crisp percentile contrast
  const fgLums = [];
  const rawLum = new Float32Array(size * size);
  for (let idx = 0; idx < size * size; idx++) {
    if (visited[idx]) {
      rawLum[idx] = -1;
      continue;
    }
    const i = idx * ch;
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    rawLum[idx] = lum;
    fgLums.push(lum);
  }

  fgLums.sort((a, b) => a - b);
  const pLow = fgLums[Math.floor(fgLums.length * 0.04)] ?? 20;
  const pHigh = fgLums[Math.floor(fgLums.length * 0.96)] ?? 230;
  const span = Math.max(1, pHigh - pLow);

  const cells = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (visited[idx]) {
        cells.push({ x, y, bg: true, normLum: 0 });
      } else {
        const norm = Math.max(0, Math.min(1, (rawLum[idx] - pLow) / span));
        const touchesBg =
          (x > 0 && visited[idx - 1]) ||
          (x < size - 1 && visited[idx + 1]) ||
          (y > 0 && visited[idx - size]) ||
          (y < size - 1 && visited[idx + size]);
        const fringe = Boolean(touchesBg && norm > 0.58);
        cells.push({ x, y, bg: false, normLum: norm, fringe });
      }
    }
  }
  return { size, cells };
}

const avatarGrid = await loadAvatarGrid(40);

// ---------------------------------------------------------------------------
// Load real GitHub data OR generate clearly-labelled deterministic sample data
// ---------------------------------------------------------------------------

function buildSampleData() {
  const rng = seededRandom(3137);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  // Align to start of 53-week grid (Sunday)
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 364);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());

  const weeks = [];
  const allDays = [];
  const cur = new Date(start);

  // Embed an intentional 18-day streak around 110 days ago and a 7-day current streak
  const streakStart = new Date(today);
  streakStart.setUTCDate(streakStart.getUTCDate() - 120);
  const streakEnd = new Date(streakStart);
  streakEnd.setUTCDate(streakEnd.getUTCDate() + 17);

  const curStreakStart = new Date(today);
  curStreakStart.setUTCDate(curStreakStart.getUTCDate() - 6);

  while (cur <= today) {
    const week = { contributionDays: [] };
    for (let d = 0; d < 7; d++) {
      if (cur > today) break;
      const iso = cur.toISOString().slice(0, 10);
      let count = 0;
      if (cur >= streakStart && cur <= streakEnd) {
        count = 3 + Math.floor(rng() * 9);
      } else if (cur >= curStreakStart && cur <= today) {
        count = 2 + Math.floor(rng() * 6);
      } else {
        const roll = rng();
        if (roll > 0.38) count = 1 + Math.floor(rng() * 3);
        if (roll > 0.72) count = 4 + Math.floor(rng() * 6);
        if (roll > 0.90) count = 10 + Math.floor(rng() * 8);
      }
      const level =
        count === 0
          ? "NONE"
          : count <= 2
            ? "FIRST_QUARTILE"
            : count <= 5
              ? "SECOND_QUARTILE"
              : count <= 9
                ? "THIRD_QUARTILE"
                : "FOURTH_QUARTILE";
      const dayObj = { date: iso, contributionCount: count, contributionLevel: level };
      week.contributionDays.push(dayObj);
      allDays.push(dayObj);
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    if (week.contributionDays.length) weeks.push(week);
  }

  let longest = { count: 0, start: null, end: null };
  let run = 0;
  let runStart = null;
  for (const day of allDays) {
    if (day.contributionCount > 0) {
      if (run === 0) runStart = day.date;
      run += 1;
      if (run > longest.count) longest = { count: run, start: runStart, end: day.date };
    } else {
      run = 0;
      runStart = null;
    }
  }

  let current = { count: 0, start: null, end: null };
  let i = allDays.length - 1;
  while (i >= 0 && allDays[i].contributionCount > 0) {
    current.end = current.end ?? allDays[i].date;
    current.start = allDays[i].date;
    current.count += 1;
    i -= 1;
  }

  const total = allDays.reduce((s, d) => s + d.contributionCount, 0);

  return {
    isSample: true,
    fetchedAt: null,
    username: config.username,
    followers: 24,
    stats: {
      commits: 412,
      prs: 18,
      issues: 12,
      stars: 16,
      repos: 19,
    },
    languages: [
      { name: "Python", bytes: 42000, percent: 42 },
      { name: "JavaScript", bytes: 24000, percent: 24 },
      { name: "TypeScript", bytes: 14000, percent: 14 },
      { name: "Java", bytes: 9000, percent: 9 },
      { name: "CSS", bytes: 6000, percent: 6 },
      { name: "HTML", bytes: 5000, percent: 5 },
    ],
    contributions: {
      total,
      currentStreak: current,
      longestStreak: longest,
      weeks,
    },
  };
}

let githubData;
if (existsSync(DATA_PATH)) {
  try {
    githubData = JSON.parse(await readFile(DATA_PATH, "utf8"));
    githubData.isSample = Boolean(githubData.isSample);
    console.log(`Using fetched GitHub data from ${path.relative(ROOT, DATA_PATH)}`);
  } catch (err) {
    console.warn(`Failed to parse ${DATA_PATH}, falling back to sample data: ${err.message}`);
    githubData = buildSampleData();
  }
} else {
  console.log("No profile/data/github.json found — using sample data with 'Sample data' badges.");
  githubData = buildSampleData();
}

// ---------------------------------------------------------------------------
// Shared SVG shell & small reusable UI components
// ---------------------------------------------------------------------------

async function wrapSvg({ width, height, title, css, body, textChars, mode }) {
  const t = config.theme[mode];
  const fontCss = await getEmbeddedFonts(textChars);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
  <title>${esc(title)}</title>
  <style>
${fontCss}
* { box-sizing: border-box; }
svg { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace; }
.t { fill: ${t.text}; }
.m { fill: ${t.muted}; }
.card-bg { fill: ${t.card}; stroke: ${t.border}; stroke-width: 2; }
.hairline { stroke: ${t.border}; stroke-width: 1; }
${css}
@media (prefers-reduced-motion: reduce) {
  .anim, .anim * {
    animation: none !important;
    transition: none !important;
    opacity: 1 !important;
    transform: none !important;
    stroke-dashoffset: 0 !important;
  }
  .hide-reduced {
    opacity: 0 !important;
    animation: none !important;
  }
  .name-on {
    opacity: 1 !important;
    animation: none !important;
  }
}
  </style>
  <rect class="card-bg" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="18"/>
  ${body}
</svg>
`;
}

function sampleBadge(x, y, t, isSample, label = "Sample data") {
  if (!isSample) return "";
  const w = label.length * 6.8 + 18;
  return `<g transform="translate(${x - w}, ${y})">
    <rect x="0" y="0" width="${w.toFixed(1)}" height="22" rx="6" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
    <rect x="7" y="8" width="6" height="6" rx="1.5" fill="${t.squares[3]}"/>
    <text x="18" y="15" font-size="10" font-weight="700" fill="${t.muted}">${esc(label)}</text>
  </g>`;
}

function sectionHeader(x, y, width, title, rightNode, t) {
  return `
  <g>
    <rect x="${x}" y="${y + 2}" width="10" height="10" rx="2.5" fill="${t.squares[3]}"/>
    <rect x="${x + 13}" y="${y + 2}" width="10" height="10" rx="2.5" fill="${t.squares[1]}"/>
    <text x="${x + 32}" y="${y + 12}" font-size="13" font-weight="700" letter-spacing="1.8" class="t">${esc(title)}</text>
    ${rightNode}
    <line x1="${x}" y1="${y + 26}" x2="${x + width}" y2="${y + 26}" class="hairline"/>
  </g>`;
}

function langColorFor(name, t, fallbackIdx = 3) {
  const map = config.theme.languageColors ?? {};
  if (map[name]) return map[name];
  return t.squares[Math.max(1, Math.min(4, fallbackIdx))];
}

// ---------------------------------------------------------------------------
// 1. HEADER CARD (1280 x 420)
// ---------------------------------------------------------------------------

async function renderHeader(mode) {
  const t = config.theme[mode];
  const W = 1280;
  const H = 420;
  const cycle = 13;

  // Avatar grid on left: 40x40 rounded squares
  const avSize = avatarGrid.size; // 40
  const avCell = 7;
  const avGap = 1.5;
  const avTotal = avSize * avCell + (avSize - 1) * avGap; // 338.5
  const avFrameX = 34;
  const avFrameY = 30;
  const avFrameS = 360;
  const avStartX = avFrameX + (avFrameS - avTotal) / 2;
  const avStartY = avFrameY + (avFrameS - avTotal) / 2;

  const shades = t.avatarShades; // 7 shades
  const avRects = [];
  for (const cell of avatarGrid.cells) {
    const x = avStartX + cell.x * (avCell + avGap);
    const y = avStartY + cell.y * (avCell + avGap);
    const diag = cell.x + cell.y; // 0..78
    const bucket = Math.floor(diag / 4); // 0..19 buckets for super compact CSS
    let fill;
    if (cell.bg) {
      fill = t.squares[0];
    } else {
      // Flip mapping between light and dark so portrait always reads as a face!
      const effectiveLum = mode === "dark" && cell.fringe ? cell.normLum * 0.22 : cell.normLum;
      const tone = mode === "dark" ? effectiveLum : 1 - effectiveLum;
      const shadeIdx = Math.min(6, Math.max(0, Math.round(tone * 6)));
      fill = shades[shadeIdx];
    }
    avRects.push(
      `<rect class="anim ab${bucket}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${avCell}" height="${avCell}" rx="1.6" fill="${fill}"${cell.bg ? ' opacity="0.65"' : ""}/>`
    );
  }

  // Name grid on right (5x7 pixel font over random contribution graph)
  const { set: namePixels, totalCols, totalRows } = buildPixelNameSet(config.name);
  const gridCell = 17;
  const gridGap = 3.5;
  const gridW = totalCols * gridCell + (totalCols - 1) * gridGap;
  const gridH = totalRows * gridCell + (totalRows - 1) * gridGap;
  const gridX = 432;
  const gridY = 48;

  const rng = seededRandom(1337);
  const graphRects = [];
  const nameRects = [];
  const colDelay = [];
  for (let c = 0; c < totalCols; c++) {
    colDelay[c] = (c * 0.042).toFixed(3);
  }

  for (let r = 0; r < totalRows; r++) {
    for (let c = 0; c < totalCols; c++) {
      const px = gridX + c * (gridCell + gridGap);
      const py = gridY + r * (gridCell + gridGap);
      const isLit = namePixels.has(`${c},${r}`);
      const roll = rng();
      const bgLevel = roll < 0.45 ? 0 : roll < 0.78 ? 1 : 2;
      const bgFill = t.squares[bgLevel];
      graphRects.push(
        `<rect x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${gridCell}" height="${gridCell}" rx="3.5" fill="${bgFill}"/>`
      );
      if (isLit) {
        const litFill = mode === "dark" ? t.squares[4] : t.squares[3];
        nameRects.push(
          `<rect class="anim name-on nc${c}" x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${gridCell}" height="${gridCell}" rx="3.5" fill="${litFill}"/>`
        );
      }
    }
  }

  // Role & location
  const roleLines = wrapText(config.role, 68, 3);
  const roleY = gridY + gridH + 46;
  const roleSvg = roleLines
    .map(
      (line, i) =>
        `<text x="${gridX}" y="${roleY + i * 25}" font-size="16" font-weight="400" class="m">${esc(line)}</text>`
    )
    .join("\n  ");

  const metaY = 362;
  const locationText = config.location;
  const handleText = `@${config.username}`;
  const tagText = "PROFILE README";

  // CSS rules for avatar diagonal buckets + name left-to-right lighting + sheen sweep
  const avBucketCss = Array.from({ length: 20 }, (_, b) => {
    const delay = (b * 0.055).toFixed(3);
    return `.ab${b} { animation: avPop ${cycle}s ease-in-out ${delay}s infinite; }`;
  }).join("\n");

  const nameColCss = Array.from({ length: totalCols }, (_, c) => {
    const delay = (0.35 + c * 0.045).toFixed(3);
    return `.nc${c} { animation: nameLit ${cycle}s ease-in-out ${delay}s infinite; }`;
  }).join("\n");

  const sweepClipId = `name-clip-${mode}`;
  const sweepGradId = `name-sweep-${mode}`;
  const sheenColor = mode === "dark" ? "#FFFFFF" : "#FFF7F0";

  const css = `
@keyframes avPop {
  0% { opacity: 0; transform: scale(0.35); }
  5% { opacity: 1; transform: scale(1); }
  78% { opacity: 1; transform: scale(1); }
  88% { opacity: 0; transform: scale(0.5); }
  100% { opacity: 0; transform: scale(0.35); }
}
@keyframes nameLit {
  0% { opacity: 0; transform: scale(0.55); }
  5% { opacity: 1; transform: scale(1); }
  78% { opacity: 1; transform: scale(1); }
  87% { opacity: 0; transform: scale(0.65); }
  100% { opacity: 0; transform: scale(0.55); }
}
@keyframes sheenSweep {
  0%, 18% { transform: translateX(-220px); opacity: 0; }
  22% { opacity: 0.72; }
  36% { transform: translateX(${Math.round(gridW + 180)}px); opacity: 0.72; }
  40%, 100% { transform: translateX(${Math.round(gridW + 180)}px); opacity: 0; }
}
.anim rect, .ab0, .ab1 { transform-box: fill-box; transform-origin: center; }
${avBucketCss}
${nameColCss}
.sheen { animation: sheenSweep ${cycle}s ease-in-out infinite; }
.meta-fade { animation: avPop ${cycle}s ease-in-out 0.9s infinite; }
`;

  const body = `
  <defs>
    <clipPath id="${sweepClipId}">
      ${nameRects.map((r) => r.replace(/class="[^"]*"\s*/, "").replace(/fill="[^"]*"/, "")).join("\n      ")}
    </clipPath>
    <linearGradient id="${sweepGradId}" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${sheenColor}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${sheenColor}" stop-opacity="${mode === "dark" ? "0.48" : "0.68"}"/>
      <stop offset="100%" stop-color="${sheenColor}" stop-opacity="0"/>
    </linearGradient>
  </defs>

  <!-- Avatar frame -->
  <rect x="${avFrameX}" y="${avFrameY}" width="${avFrameS}" height="${avFrameS}" rx="14" fill="${t.card}" stroke="${t.border}" stroke-width="1.5"/>
  <g transform-box="fill-box">
    ${avRects.join("\n    ")}
  </g>

  <!-- Pixel name grid -->
  <g>
    ${graphRects.join("\n    ")}
  </g>
  <g>
    ${nameRects.join("\n    ")}
  </g>
  <g clip-path="url(#${sweepClipId})" class="hide-reduced">
    <rect class="sheen" x="${gridX - 180}" y="${gridY - 20}" width="170" height="${gridH + 40}" fill="url(#${sweepGradId})" transform="skewX(-22)"/>
  </g>

  <!-- Divider accent -->
  <g class="anim meta-fade">
    <rect x="${gridX}" y="${gridY + gridH + 18}" width="26" height="5" rx="2" fill="${t.squares[3]}"/>
    <rect x="${gridX + 32}" y="${gridY + gridH + 18}" width="10" height="5" rx="2" fill="${t.squares[2]}"/>
    <rect x="${gridX + 48}" y="${gridY + gridH + 18}" width="5" height="5" rx="2" fill="${t.squares[1]}"/>
  </g>

  <!-- Role text -->
  ${roleSvg}

  <!-- Bottom metadata strip -->
  <line x1="${gridX}" y1="336" x2="1244" y2="336" class="hairline"/>
  <g>
    <svg x="${gridX}" y="${metaY - 13}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${t.squares[3]}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z"/>
      <circle cx="12" cy="10" r="3"/>
    </svg>
    <text x="${gridX + 24}" y="${metaY}" font-size="14" font-weight="700" class="t">${esc(locationText)}</text>

    <rect x="${1244 - 280}" y="${metaY - 15}" width="136" height="22" rx="6" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
    <rect x="${1244 - 272}" y="${metaY - 7}" width="6" height="6" rx="1.5" fill="${t.squares[3]}"/>
    <text x="${1244 - 260}" y="${metaY}" font-size="12" font-weight="700" class="t">${esc(handleText)}</text>

    <text x="1244" y="${metaY}" text-anchor="end" font-size="11" font-weight="700" letter-spacing="1.4" class="m">${esc(tagText)}</text>
  </g>
`;

  const chars = [config.name, config.role, locationText, handleText, tagText, "·"].join("");
  return wrapSvg({
    width: W,
    height: H,
    title: `${config.name} — ${config.username}`,
    css,
    body,
    textChars: chars,
    mode,
  });
}

// ---------------------------------------------------------------------------
// 2. ABOUT CARD (git log --graph) (1280 x 390)
// ---------------------------------------------------------------------------

async function renderAbout(mode) {
  const t = config.theme[mode];
  const W = 1280;
  const H = 396;
  const cycle = 12;

  const commits = config.about;
  const rowY0 = 86;
  const rowGap = 62;
  const railX = 52;
  const lineEndY = rowY0 + (commits.length - 1) * rowGap;
  const lineLen = lineEndY - rowY0;

  const commitRows = commits.map((c, idx) => {
    const hash = shortHash(`${idx}:${c.message}`);
    const y = rowY0 + idx * rowGap;
    const isHead = idx === 0;
    const lines = wrapText(c.message, 90, 2, isHead ? 70 : 88);
    const delay = (idx * 0.28).toFixed(2);
    const badgeX = railX + 104;
    const msgX = isHead ? badgeX + 128 : railX + 102;

    return {
      hash,
      date: c.date,
      lines,
      svg: `
    <g class="anim c-row" style="animation-delay: ${delay}s;">
      <rect x="${railX - 7}" y="${y - 7}" width="14" height="14" rx="3.5" fill="${isHead ? t.squares[3] : t.card}" stroke="${isHead ? t.squares[3] : t.squares[2]}" stroke-width="2.5"/>
      <text x="${railX + 24}" y="${y + 4}" font-size="13.5" font-weight="700" fill="${t.squares[3]}">${esc(hash)}</text>
      ${
        isHead
          ? `<rect x="${badgeX}" y="${y - 12}" width="116" height="22" rx="6" fill="${t.squares[0]}" stroke="${t.squares[2]}" stroke-width="1.2"/>
             <text x="${badgeX + 58}" y="${y + 3}" text-anchor="middle" font-size="11.5" font-weight="700" fill="${t.squares[mode === "dark" ? 4 : 4]}">(HEAD -&gt; main)</text>`
          : ""
      }
      <text x="${msgX}" y="${y + 4}" font-size="14" font-weight="400" class="t">${esc(lines[0])}</text>
      ${lines[1] ? `<text x="${railX + 102}" y="${y + 24}" font-size="14" font-weight="400" class="t">${esc(lines[1])}</text>` : ""}
      <text x="${W - 42}" y="${y + 4}" text-anchor="end" font-size="12.5" font-weight="700" class="m">${esc(c.date)}</text>
    </g>`,
    };
  });

  const edu = config.education;
  const eduText = `${edu.degree}  ·  ${edu.institution}  ·  ${edu.period}  ·  CGPA ${edu.cgpa}`;

  const css = `
@keyframes drawLine {
  0% { stroke-dashoffset: ${lineLen}; opacity: 0.2; }
  12% { stroke-dashoffset: 0; opacity: 1; }
  80% { stroke-dashoffset: 0; opacity: 1; }
  90% { stroke-dashoffset: ${lineLen}; opacity: 0.15; }
  100% { stroke-dashoffset: ${lineLen}; opacity: 0.15; }
}
@keyframes rowIn {
  0% { opacity: 0; transform: translateX(-10px); }
  7% { opacity: 1; transform: translateX(0); }
  78% { opacity: 1; transform: translateX(0); }
  88% { opacity: 0; transform: translateX(6px); }
  100% { opacity: 0; transform: translateX(-10px); }
}
.branch-line {
  stroke-dasharray: ${lineLen};
  stroke-dashoffset: 0;
  animation: drawLine ${cycle}s ease-in-out infinite;
}
.c-row {
  transform-box: fill-box;
  animation: rowIn ${cycle}s ease-out both infinite;
}
`;

  const body = `
  ${sectionHeader(
    36,
    26,
    W - 72,
    "ABOUT",
    `<text x="${W - 36}" y="38" text-anchor="end" font-size="12" class="m">git log --graph --oneline --decorate</text>`,
    t
  )}

  <!-- Branch line -->
  <line x1="${railX}" y1="${rowY0}" x2="${railX}" y2="${lineEndY}" stroke="${t.squares[2]}" stroke-width="3" stroke-linecap="round" class="anim branch-line"/>

  ${commitRows.map((r) => r.svg).join("\n")}

  <!-- Education strip -->
  <line x1="36" y1="334" x2="${W - 36}" y2="334" class="hairline"/>
  <g class="anim c-row" style="animation-delay: 1.15s;">
    <rect x="36" y="352" width="12" height="12" rx="3" fill="${t.squares[3]}"/>
    <text x="58" y="363" font-size="12.5" font-weight="700" letter-spacing="1" class="m">EDUCATION</text>
    <text x="160" y="363" font-size="13.5" font-weight="400" class="t">${esc(eduText)}</text>
  </g>
`;

  const chars = [
    "ABOUT git log --graph --oneline --decorate EDUCATION (HEAD -> main) ·",
    ...commitRows.flatMap((r) => [r.hash, r.date, ...r.lines]),
    eduText,
  ].join("");

  return wrapSvg({
    width: W,
    height: H,
    title: "About — git log",
    css,
    body,
    textChars: chars,
    mode,
  });
}

// ---------------------------------------------------------------------------
// 3. STACK CARD (8 square tiles per row, flipping in one by one) (1280 x 356)
// ---------------------------------------------------------------------------

async function renderStack(mode) {
  const t = config.theme[mode];
  const W = 1280;
  const H = 362;
  const cycle = 12;

  const items = config.stack.slice(0, 16);
  const cols = 8;
  const padX = 36;
  const gap = 14;
  const tileW = (W - padX * 2 - gap * (cols - 1)) / cols; // 138.75
  const tileH = 126;
  const startY = 76;

  const tiles = items
    .map((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = padX + col * (tileW + gap);
      const y = startY + row * (tileH + gap);
      const delay = (idx * 0.085).toFixed(3);
      const accentCorner = t.squares[1 + (idx % 3)];
      const iconColor = mode === "dark" ? t.text : t.text;

      return `
  <g class="anim tile" style="animation-delay: ${delay}s;">
    <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${tileW.toFixed(1)}" height="${tileH}" rx="12" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1.2"/>
    <rect x="${(x + tileW - 14).toFixed(1)}" y="${(y + 8).toFixed(1)}" width="6" height="6" rx="1.5" fill="${accentCorner}"/>
    ${renderIconSvg(item.icon, (x + tileW / 2 - 20).toFixed(1), (y + 28).toFixed(1), 40, iconColor)}
    <text x="${(x + tileW / 2).toFixed(1)}" y="${(y + 98).toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="700" class="t">${esc(item.name)}</text>
  </g>`;
    })
    .join("\n");

  const css = `
@keyframes tileFlip {
  0% { opacity: 0; transform: scaleX(0.05); }
  6% { opacity: 1; transform: scaleX(1); }
  78% { opacity: 1; transform: scaleX(1); }
  88% { opacity: 0; transform: scaleX(0.05); }
  100% { opacity: 0; transform: scaleX(0.05); }
}
.tile {
  transform-box: fill-box;
  transform-origin: center;
  animation: tileFlip ${cycle}s ease-in-out both infinite;
}
`;

  const body = `
  ${sectionHeader(
    padX,
    26,
    W - padX * 2,
    "STACK",
    `<text x="${W - padX}" y="38" text-anchor="end" font-size="12" class="m">${items.length} tools · 8 × ${Math.ceil(items.length / 8)}</text>`,
    t
  )}
  ${tiles}
`;

  const chars = ["STACK tools × 0123456789", ...items.map((i) => i.name)].join("");
  return wrapSvg({
    width: W,
    height: H,
    title: "Tech Stack",
    css,
    body,
    textChars: chars,
    mode,
  });
}

// ---------------------------------------------------------------------------
// 4. STATS CARD (half-width, 628 x 370) — log-scaled stacked block towers
// ---------------------------------------------------------------------------

async function renderStats(mode) {
  const t = config.theme[mode];
  const W = 628;
  const H = 370;
  const cycle = 12;

  const stats = githubData.stats;
  const cols = [
    { label: "Commits", value: stats.commits ?? 0 },
    { label: "PRs", value: stats.prs ?? 0 },
    { label: "Issues", value: stats.issues ?? 0 },
    { label: "Stars", value: stats.stars ?? 0 },
    { label: "Repos", value: stats.repos ?? 0 },
  ];

  const maxBlocks = 10;
  const maxLog = Math.max(Math.log10(Math.max(...cols.map((c) => c.value), 1) + 1), 1.5);

  const blockW = 66;
  const blockH = 14;
  const blockGap = 5;
  const colSpan = (W - 72) / cols.length;
  const baseY = 286;

  const towerSvgs = [];
  cols.forEach((col, cIdx) => {
    const cx = 36 + cIdx * colSpan + colSpan / 2;
    const x = cx - blockW / 2;
    const logVal = col.value > 0 ? Math.log10(col.value + 1) : 0;
    const count = col.value === 0 ? 0 : Math.max(1, Math.min(maxBlocks, Math.round((logVal / maxLog) * maxBlocks)));

    // Empty faint slot guides for visual grid continuity
    for (let b = 0; b < maxBlocks; b++) {
      const y = baseY - (b + 1) * blockH - b * blockGap;
      towerSvgs.push(
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${blockW}" height="${blockH}" rx="3.5" fill="${t.squares[0]}" opacity="0.45"/>`
      );
    }

    // Active blocks dropping in bottom-to-top
    for (let b = 0; b < count; b++) {
      const y = baseY - (b + 1) * blockH - b * blockGap;
      const shadeIdx = Math.min(4, Math.max(1, 1 + Math.floor((b / Math.max(1, count - 1)) * 3)));
      const delay = (cIdx * 0.14 + b * 0.055).toFixed(3);
      towerSvgs.push(
        `<rect class="anim blk" style="animation-delay: ${delay}s;" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${blockW}" height="${blockH}" rx="3.5" fill="${t.squares[shadeIdx]}"/>`
      );
    }

    const topY = count > 0 ? baseY - count * (blockH + blockGap) - 8 : baseY - 12;
    const labelDelay = (cIdx * 0.14 + count * 0.055 + 0.08).toFixed(3);
    towerSvgs.push(
      `<text class="anim num-in t" style="animation-delay: ${labelDelay}s;" x="${cx.toFixed(1)}" y="${topY.toFixed(1)}" text-anchor="middle" font-size="18" font-weight="700" fill="${t.text}">${esc(String(col.value))}</text>`
    );
    towerSvgs.push(
      `<text x="${cx.toFixed(1)}" y="${baseY + 24}" text-anchor="middle" font-size="12" font-weight="700" class="m">${esc(col.label)}</text>`
    );
  });

  const css = `
@keyframes blockDrop {
  0% { opacity: 0; transform: translateY(-28px); }
  5% { opacity: 1; transform: translateY(0); }
  78% { opacity: 1; transform: translateY(0); }
  88% { opacity: 0; transform: translateY(10px); }
  100% { opacity: 0; transform: translateY(-28px); }
}
@keyframes numPop {
  0% { opacity: 0; transform: translateY(-6px); }
  6% { opacity: 1; transform: translateY(0); }
  78% { opacity: 1; transform: translateY(0); }
  88% { opacity: 0; }
  100% { opacity: 0; }
}
.blk {
  transform-box: fill-box;
  animation: blockDrop ${cycle}s cubic-bezier(0.22, 1, 0.36, 1) both infinite;
}
.num-in {
  transform-box: fill-box;
  animation: numPop ${cycle}s ease-out both infinite;
}
`;

  const footerNote = githubData.isSample
    ? `${githubData.followers ?? 0} followers · log₁₀ scale`
    : `${githubData.followers ?? 0} followers · log₁₀ scale`;

  const body = `
  ${sectionHeader(30, 24, W - 60, "STATS", sampleBadge(W - 30, 22, t, githubData.isSample), t)}
  ${towerSvgs.join("\n  ")}
  <line x1="30" y1="${baseY + 2}" x2="${W - 30}" y2="${baseY + 2}" stroke="${t.border}" stroke-width="1.5"/>
  <text x="30" y="344" font-size="11.5" class="m">${esc(footerNote)}</text>
  <text x="${W - 30}" y="344" text-anchor="end" font-size="11.5" class="m">@${esc(config.username)}</text>
`;

  const chars = [
    "STATS Sample data followers log₁₀ scale @0123456789·",
    ...cols.map((c) => `${c.label}${c.value}`),
    config.username,
  ].join("");

  return wrapSvg({
    width: W,
    height: H,
    title: "GitHub Stats",
    css,
    body,
    textChars: chars,
    mode,
  });
}

// ---------------------------------------------------------------------------
// 5. LANGUAGES CARD (half-width, 628 x 370) — 10x10 square percent grid
// ---------------------------------------------------------------------------

function allocate100Squares(languages) {
  if (!languages.length) {
    return [{ name: "No data", percent: 100, count: 100 }];
  }
  const top = languages.slice(0, 6);
  const restBytes = languages.slice(6).reduce((s, l) => s + (l.bytes ?? 0), 0);
  const items = [...top];
  if (restBytes > 0) {
    items.push({ name: "Other", bytes: restBytes });
  }
  const totalBytes = items.reduce((s, l) => s + (l.bytes ?? l.percent ?? 0), 0) || 1;
  const raw = items.map((l) => {
    const exact = ((l.bytes ?? l.percent ?? 0) / totalBytes) * 100;
    return { name: l.name, exact, floor: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  let sum = raw.reduce((s, r) => s + r.floor, 0);
  const sortedByFrac = [...raw].sort((a, b) => b.frac - a.frac);
  let idx = 0;
  while (sum < 100 && idx < sortedByFrac.length) {
    sortedByFrac[idx].floor += 1;
    sum += 1;
    idx += 1;
  }
  return raw
    .filter((r) => r.floor > 0)
    .map((r) => ({ name: r.name, count: r.floor, percent: Math.round(r.exact) }));
}

async function renderLanguages(mode) {
  const t = config.theme[mode];
  const W = 628;
  const H = 370;
  const cycle = 12;

  const palette =
    mode === "dark"
      ? ["#FF5A5E", "#E1141A", "#F08A80", "#9A1218", "#C84B4E", "#7A4346", "#5A0D12"]
      : ["#9A0B10", "#E1141A", "#F08A80", "#C44642", "#F7C6BF", "#7A5E5A", "#D97A73"];

  const slices = allocate100Squares(githubData.languages ?? []).map((s, idx) => ({
    ...s,
    color: palette[idx % palette.length],
  }));

  const gridColors = [];
  for (const s of slices) {
    for (let i = 0; i < s.count; i++) gridColors.push(s.color);
  }
  while (gridColors.length < 100) gridColors.push(t.squares[0]);

  const cell = 22;
  const gap = 4;
  const gx = 30;
  const gy = 76;

  const rects = [];
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 10; c++) {
      const idx = r * 10 + c;
      const x = gx + c * (cell + gap);
      const y = gy + r * (cell + gap);
      const bucket = Math.floor(idx / 5); // 20 delay buckets
      rects.push(
        `<rect class="anim lb${bucket}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="4" fill="${gridColors[idx]}"/>`
      );
    }
  }

  const lx = 326;
  const ly0 = 84;
  const legendSvgs = slices.map((s, idx) => {
    const y = ly0 + idx * 38;
    const barW = Math.max(6, Math.round((s.count / 100) * 272));
    const delay = (0.35 + idx * 0.14).toFixed(2);
    return `
    <g class="anim leg-in" style="animation-delay: ${delay}s;">
      <rect x="${lx}" y="${y}" width="14" height="14" rx="3.5" fill="${s.color}"/>
      <text x="${lx + 22}" y="${y + 12}" font-size="13.5" font-weight="700" class="t">${esc(s.name)}</text>
      <text x="${W - 30}" y="${y + 12}" text-anchor="end" font-size="13" font-weight="700" class="m">${s.count}%</text>
      <rect x="${lx}" y="${y + 20}" width="272" height="4" rx="2" fill="${t.squares[0]}"/>
      <rect x="${lx}" y="${y + 20}" width="${barW}" height="4" rx="2" fill="${s.color}"/>
    </g>`;
  });

  const bucketCss = Array.from({ length: 20 }, (_, b) => {
    const delay = (b * 0.055).toFixed(3);
    return `.lb${b} { animation: sqPop ${cycle}s ease-out ${delay}s infinite; }`;
  }).join("\n");

  const css = `
@keyframes sqPop {
  0% { opacity: 0; transform: scale(0.3); }
  5% { opacity: 1; transform: scale(1); }
  78% { opacity: 1; transform: scale(1); }
  88% { opacity: 0; transform: scale(0.4); }
  100% { opacity: 0; transform: scale(0.3); }
}
@keyframes legIn {
  0% { opacity: 0; transform: translateX(8px); }
  6% { opacity: 1; transform: translateX(0); }
  78% { opacity: 1; transform: translateX(0); }
  88% { opacity: 0; }
  100% { opacity: 0; }
}
rect { transform-box: fill-box; transform-origin: center; }
${bucketCss}
.leg-in { transform-box: fill-box; animation: legIn ${cycle}s ease-out both infinite; }
`;

  const body = `
  ${sectionHeader(30, 24, W - 60, "LANGUAGES", sampleBadge(W - 30, 22, t, githubData.isSample), t)}
  ${rects.join("\n  ")}
  ${legendSvgs.join("\n  ")}
  <text x="30" y="348" font-size="11.5" class="m">10 × 10 grid · each square = 1%</text>
`;

  const chars = [
    "LANGUAGES Sample data 10 × 10 grid · each square = 1% 0123456789%",
    ...slices.map((s) => `${s.name}${s.count}%`),
  ].join("");

  return wrapSvg({
    width: W,
    height: H,
    title: "Top Languages",
    css,
    body,
    textChars: chars,
    mode,
  });
}

// ---------------------------------------------------------------------------
// 6. STREAK CARD (full-width, 1280 x 312) — full year graph + streak highlight
// ---------------------------------------------------------------------------

async function renderStreak(mode) {
  const t = config.theme[mode];
  const W = 1280;
  const H = 312;
  const cycle = 13;

  const contrib = githubData.contributions;
  const weeks = contrib.weeks ?? [];
  const longest = contrib.longestStreak ?? { count: 0, start: null, end: null };
  const current = contrib.currentStreak ?? { count: 0, start: null, end: null };

  // Keep last 53 weeks at most
  const displayWeeks = weeks.slice(-53);
  const cell = 12;
  const gap = 3;
  const gx = 38;
  const gy = 104;

  const levelToIdx = (day) => {
    const c = day.contributionCount ?? 0;
    if (c === 0) return 0;
    switch (day.contributionLevel) {
      case "FIRST_QUARTILE":
        return 1;
      case "SECOND_QUARTILE":
        return 2;
      case "THIRD_QUARTILE":
        return 3;
      case "FOURTH_QUARTILE":
        return 4;
      default:
        return c <= 2 ? 1 : c <= 5 ? 2 : c <= 9 ? 3 : 4;
    }
  };

  // Month labels above weeks
  const monthLabels = [];
  let prevMonth = "";
  displayWeeks.forEach((w, wIdx) => {
    const firstDay = w.contributionDays?.[0];
    if (!firstDay?.date) return;
    const m = firstDay.date.slice(0, 7);
    if (m !== prevMonth) {
      prevMonth = m;
      const d = new Date(`${firstDay.date}T00:00:00Z`);
      const label = d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
      if (wIdx === 0 || wIdx > 2) {
        const mx = gx + wIdx * (cell + gap);
        monthLabels.push(`<text x="${mx}" y="${gy - 12}" font-size="10.5" class="m">${esc(label)}</text>`);
      }
    }
  });

  // Determine ordered longest streak day indices so they light up one day at a time
  const longestDates = [];
  const streakIndexByDate = new Map();
  if (longest.start && longest.end) {
    displayWeeks.forEach((w) => {
      (w.contributionDays ?? []).forEach((d) => {
        if (d.date >= longest.start && d.date <= longest.end) {
          streakIndexByDate.set(d.date, longestDates.length);
          longestDates.push(d.date);
        }
      });
    });
  }

  const graphRects = [];
  const streakOverlayRects = [];

  displayWeeks.forEach((w, wIdx) => {
    (w.contributionDays ?? []).forEach((day, dIdx) => {
      const dateObj = new Date(`${day.date}T00:00:00Z`);
      const dow = Number.isNaN(dateObj.getTime()) ? dIdx : dateObj.getUTCDay();
      const x = gx + wIdx * (cell + gap);
      const y = gy + dow * (cell + gap);
      const lvl = levelToIdx(day);
      const delayBucket = Math.min(18, Math.floor(wIdx / 3));

      graphRects.push(
        `<rect class="anim gb${delayBucket}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" fill="${t.squares[lvl]}"/>`
      );

      if (streakIndexByDate.has(day.date)) {
        const sOrder = streakIndexByDate.get(day.date);
        const sDelay = (1.6 + sOrder * 0.08).toFixed(3);
        const highlightColor = mode === "dark" ? "#FFFFFF" : t.squares[4];
        streakOverlayRects.push(
          `<rect class="anim sk" style="animation-delay: ${sDelay}s;" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" fill="${highlightColor}" stroke="${mode === "dark" ? t.squares[4] : "#1E0B0C"}" stroke-width="1"/>`
        );
      }
    });
  });

  const graphRight = gx + displayWeeks.length * (cell + gap);
  const panelX = Math.max(graphRight + 34, 868);
  const panelW = W - 36 - panelX;

  const firstDate = displayWeeks[0]?.contributionDays?.[0]?.date;
  const lastWeekDays = displayWeeks[displayWeeks.length - 1]?.contributionDays ?? [];
  const lastDate = lastWeekDays[lastWeekDays.length - 1]?.date;

  const statBlocks = [
    {
      label: "Total contributions",
      value: `${contrib.total ?? 0}`,
      sub: firstDate && lastDate ? formatRange(firstDate, lastDate) : "Last 12 months",
      accent: false,
    },
    {
      label: "Current streak",
      value: `${current.count} ${current.count === 1 ? "day" : "days"}`,
      sub: formatRange(current.start, current.end),
      accent: false,
    },
    {
      label: "Longest streak",
      value: `${longest.count} ${longest.count === 1 ? "day" : "days"}`,
      sub: formatRange(longest.start, longest.end),
      accent: true,
    },
  ];

  const statsSvg = statBlocks
    .map((sb, idx) => {
      const y = 78 + idx * 70;
      const delay = (0.65 + idx * 0.16).toFixed(2);
      return `
    <g class="anim sb-in" style="animation-delay: ${delay}s;">
      <rect x="${panelX}" y="${y}" width="${panelW}" height="58" rx="10" fill="${t.squares[0]}" stroke="${sb.accent ? t.squares[3] : t.border}" stroke-width="${sb.accent ? "1.6" : "1"}"/>
      <rect x="${panelX + 12}" y="${y + 16}" width="5" height="26" rx="2.5" fill="${sb.accent ? t.squares[3] : t.squares[2]}"/>
      <text x="${panelX + 26}" y="${y + 24}" font-size="11.5" font-weight="700" class="m">${esc(sb.label)}</text>
      <text x="${panelX + 26}" y="${y + 44}" font-size="12" class="m">${esc(sb.sub)}</text>
      <text x="${panelX + panelW - 14}" y="${y + 34}" text-anchor="end" font-size="19" font-weight="700" fill="${sb.accent ? t.squares[mode === "dark" ? 4 : 3] : t.text}">${esc(sb.value)}</text>
    </g>`;
    })
    .join("\n");

  const graphBucketCss = Array.from({ length: 19 }, (_, b) => {
    const delay = (b * 0.055).toFixed(3);
    return `.gb${b} { animation: gPop ${cycle}s ease-out ${delay}s infinite; }`;
  }).join("\n");

  const css = `
@keyframes gPop {
  0% { opacity: 0; transform: scale(0.4); }
  5% { opacity: 1; transform: scale(1); }
  80% { opacity: 1; transform: scale(1); }
  90% { opacity: 0; transform: scale(0.5); }
  100% { opacity: 0; transform: scale(0.4); }
}
@keyframes streakPulse {
  0% { opacity: 0; }
  4% { opacity: 0.92; }
  44% { opacity: 0.92; }
  54% { opacity: 0; }
  100% { opacity: 0; }
}
@keyframes sbIn {
  0% { opacity: 0; transform: translateX(10px); }
  7% { opacity: 1; transform: translateX(0); }
  80% { opacity: 1; transform: translateX(0); }
  90% { opacity: 0; }
  100% { opacity: 0; }
}
rect { transform-box: fill-box; transform-origin: center; }
${graphBucketCss}
.sk { opacity: 0; animation: streakPulse ${cycle}s ease-in-out both infinite; }
.sb-in { transform-box: fill-box; animation: sbIn ${cycle}s ease-out both infinite; }
`;

  // Legend below graph
  const legendY = gy + 7 * (cell + gap) + 26;
  const legendSquares = t.squares
    .map((c, i) => `<rect x="${gx + 40 + i * 15}" y="${legendY - 10}" width="11" height="11" rx="2.5" fill="${c}"/>`)
    .join("");

  const rightHeader = githubData.isSample
    ? sampleBadge(W - 36, 22, t, true)
    : `<text x="${W - 36}" y="38" text-anchor="end" font-size="12" class="m">Last 52 weeks</text>`;

  const body = `
  ${sectionHeader(36, 24, W - 72, "CONTRIBUTIONS & STREAK", rightHeader, t)}

  <g>${monthLabels.join("")}</g>
  <g>${graphRects.join("")}</g>
  <g class="hide-reduced">${streakOverlayRects.join("")}</g>

  <g>
    <text x="${gx}" y="${legendY}" font-size="11" class="m">Less</text>
    ${legendSquares}
    <text x="${gx + 122}" y="${legendY}" font-size="11" class="m">More</text>
    <rect x="${gx + 190}" y="${legendY - 10}" width="11" height="11" rx="2.5" fill="${mode === "dark" ? "#FFFFFF" : t.squares[4]}" stroke="${mode === "dark" ? t.squares[4] : "#1E0B0C"}" stroke-width="1"/>
    <text x="${gx + 208}" y="${legendY}" font-size="11" class="m">Longest streak highlighted</text>
  </g>

  <line x1="${panelX - 18}" y1="74" x2="${panelX - 18}" y2="284" class="hairline"/>
  ${statsSvg}
`;

  const chars = [
    "CONTRIBUTIONS & STREAK Sample data Last 52 weeks Less More Longest streak highlighted Total contributions Current streak Longest streak day days – JanFebMarAprMayJunJulAugSepOctNovDec 0123456789,",
    ...statBlocks.map((s) => `${s.label}${s.value}${s.sub}`),
  ].join("");

  return wrapSvg({
    width: W,
    height: H,
    title: "Contributions and Streak",
    css,
    body,
    textChars: chars,
    mode,
  });
}

// ---------------------------------------------------------------------------
// 7. PROJECTS HEADING & PROJECT CARDS
// ---------------------------------------------------------------------------

async function renderProjectsHeading(mode) {
  const t = config.theme[mode];
  const W = 1280;
  const H = 74;
  const cycle = 11;
  const countStr = String(config.projects.length).padStart(2, "0");

  const dots = Array.from({ length: 8 }, (_, i) => {
    const shade = t.squares[i % 5];
    const delay = (i * 0.1).toFixed(2);
    return `<rect class="anim dot" style="animation-delay: ${delay}s;" x="${W - 36 - (8 - i) * 16}" y="31" width="11" height="11" rx="2.5" fill="${shade}"/>`;
  }).join("");

  const css = `
@keyframes dotPop {
  0% { opacity: 0; transform: scale(0.3); }
  7% { opacity: 1; transform: scale(1); }
  80% { opacity: 1; transform: scale(1); }
  90% { opacity: 0; transform: scale(0.4); }
  100% { opacity: 0; transform: scale(0.3); }
}
.dot { transform-box: fill-box; transform-origin: center; animation: dotPop ${cycle}s ease-out both infinite; }
`;

  const body = `
  <rect x="36" y="31" width="12" height="12" rx="3" fill="${t.squares[3]}"/>
  <rect x="52" y="31" width="12" height="12" rx="3" fill="${t.squares[1]}"/>
  <text x="76" y="42" font-size="14" font-weight="700" letter-spacing="2" class="t">PROJECTS</text>
  <text x="210" y="42" font-size="12.5" class="m">Selected builds · ${countStr}</text>
  ${dots}
`;

  return wrapSvg({
    width: W,
    height: H,
    title: "Projects",
    css,
    body,
    textChars: `PROJECTS Selected builds · ${countStr}`,
    mode,
  });
}

async function renderProjectCard(project, index, mode) {
  const t = config.theme[mode];
  const W = 628;
  const H = 274;
  const cycle = 12;
  const delay = (index * 0.18).toFixed(2);

  const descLines = wrapText(project.description, 68, 4);
  const langColor = langColorFor(project.language, t, 3);
  const hasUrl = Boolean(project.url && /^https?:\/\//.test(project.url));

  // Corner mini-grid motif
  const motif = [];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 4; c++) {
      const shade = t.squares[(r * 2 + c + index) % 5];
      motif.push(
        `<rect class="anim mp" style="animation-delay: ${(0.15 + (r * 4 + c) * 0.06).toFixed(2)}s;" x="${W - 30 - (4 - c) * 10}" y="${28 + r * 10}" width="7" height="7" rx="1.8" fill="${shade}" opacity="${hasUrl ? 1 : 0.65}"/>`
      );
    }
  }

  // Tag pills
  let tagX = W - 30;
  const tagNodes = [];
  for (let i = project.tags.length - 1; i >= 0; i--) {
    const tag = project.tags[i];
    const tw = tag.length * 6.9 + 18;
    tagX -= tw;
    tagNodes.push(
      `<g>
        <rect x="${tagX.toFixed(1)}" y="224" width="${tw.toFixed(1)}" height="24" rx="6" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
        <text x="${(tagX + tw / 2).toFixed(1)}" y="240" text-anchor="middle" font-size="11" font-weight="700" class="m">${esc(tag)}</text>
      </g>`
    );
    tagX -= 8;
  }

  const repoDisplay = project.repo ? `${config.username}/${project.repo}` : config.username;

  const css = `
@keyframes cardIn {
  0% { opacity: 0; transform: translateY(8px); }
  7% { opacity: 1; transform: translateY(0); }
  80% { opacity: 1; transform: translateY(0); }
  90% { opacity: 0; transform: translateY(-4px); }
  100% { opacity: 0; transform: translateY(8px); }
}
@keyframes mpPop {
  0% { opacity: 0; transform: scale(0.3); }
  7% { opacity: 1; transform: scale(1); }
  80% { opacity: 1; transform: scale(1); }
  90% { opacity: 0; }
  100% { opacity: 0; }
}
.pc-in { transform-box: fill-box; animation: cardIn ${cycle}s ease-out both infinite; }
.mp { transform-box: fill-box; transform-origin: center; animation: mpPop ${cycle}s ease-out both infinite; }
`;

  const pendingBadge = hasUrl
    ? ""
    : `<g transform="translate(${W - 178}, 27)">
        <rect x="0" y="0" width="96" height="20" rx="5" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
        <text x="48" y="14" text-anchor="middle" font-size="9.5" font-weight="700" class="m">URL pending</text>
      </g>`;

  const body = `
  <g class="anim pc-in" style="animation-delay: ${delay}s;">
    <!-- Top repo line -->
    <rect x="30" y="30" width="12" height="12" rx="3" fill="${t.squares[3]}"/>
    <text x="50" y="41" font-size="12" class="m">${esc(repoDisplay)}</text>
    ${pendingBadge}
    ${motif.join("\n    ")}

    <!-- Title -->
    <text x="30" y="80" font-size="22" font-weight="700" class="t">${esc(project.name)}</text>

    <!-- Description -->
    ${descLines
      .map((line, i) => `<text x="30" y="${112 + i * 21}" font-size="13" class="m">${esc(line)}</text>`)
      .join("\n    ")}

    <!-- Bottom bar -->
    <line x1="30" y1="208" x2="${W - 30}" y2="208" class="hairline"/>
    <rect x="30" y="230" width="12" height="12" rx="3" fill="${langColor}"/>
    <text x="49" y="240" font-size="12.5" font-weight="700" class="t">${esc(project.language)}</text>
    ${tagNodes.join("\n    ")}
  </g>
`;

  const chars = [
    repoDisplay,
    project.name,
    ...descLines,
    project.language,
    ...project.tags,
    hasUrl ? "" : "URL pending",
  ].join("");

  return wrapSvg({
    width: W,
    height: H,
    title: project.name,
    css,
    body,
    textChars: chars,
    mode,
  });
}

// ---------------------------------------------------------------------------
// 8. LINK BUTTON CARDS (quarter-width, 296 x 96)
// ---------------------------------------------------------------------------

async function renderLinkCard(link, index, mode) {
  const t = config.theme[mode];
  const W = 296;
  const H = 96;
  const cycle = 11;
  const delay = (index * 0.14).toFixed(2);

  const css = `
@keyframes linkIn {
  0% { opacity: 0; transform: scale(0.92); }
  7% { opacity: 1; transform: scale(1); }
  80% { opacity: 1; transform: scale(1); }
  90% { opacity: 0; transform: scale(0.95); }
  100% { opacity: 0; transform: scale(0.92); }
}
.lk { transform-box: fill-box; transform-origin: center; animation: linkIn ${cycle}s ease-out both infinite; }
`;

  const handleText = link.handle.length > 21 ? `${link.handle.slice(0, 20)}…` : link.handle;

  const body = `
  <g class="anim lk" style="animation-delay: ${delay}s;">
    <rect x="20" y="22" width="52" height="52" rx="12" fill="${t.squares[0]}" stroke="${t.border}" stroke-width="1"/>
    ${renderIconSvg(link.icon, 33, 35, 26, t.squares[mode === "dark" ? 4 : 3])}
    <text x="86" y="44" font-size="16" font-weight="700" class="t">${esc(link.label)}</text>
    <text x="86" y="65" font-size="11" class="m">${esc(handleText)}</text>
    <rect x="${W - 28}" y="22" width="8" height="8" rx="2" fill="${t.squares[3]}"/>
    <rect x="${W - 28}" y="34" width="8" height="8" rx="2" fill="${t.squares[1]}"/>
  </g>
`;

  return wrapSvg({
    width: W,
    height: H,
    title: `${link.label} — ${link.handle}`,
    css,
    body,
    textChars: `${link.label}${handleText}`,
    mode,
  });
}

// ---------------------------------------------------------------------------
// 9. FOOTER CARD (1280 x 92) — git push origin main progress bar
// ---------------------------------------------------------------------------

async function renderFooter(mode) {
  const t = config.theme[mode];
  const W = 1280;
  const H = 92;
  const cycle = 11;

  const totalSq = 30;
  const sqSize = 14;
  const sqGap = 5;
  const barX = 330;
  const barY = 39;

  const emptySq = [];
  const fillSq = [];
  for (let i = 0; i < totalSq; i++) {
    const x = barX + i * (sqSize + sqGap);
    const shade = t.squares[1 + Math.min(3, Math.floor((i / totalSq) * 4))];
    const delay = (0.35 + i * 0.055).toFixed(3);
    emptySq.push(`<rect x="${x}" y="${barY}" width="${sqSize}" height="${sqSize}" rx="3" fill="${t.squares[0]}"/>`);
    fillSq.push(
      `<rect class="anim fs" style="animation-delay: ${delay}s;" x="${x}" y="${barY}" width="${sqSize}" height="${sqSize}" rx="3" fill="${shade}"/>`
    );
  }

  const css = `
@keyframes barFill {
  0% { opacity: 0; transform: scale(0.4); }
  4% { opacity: 1; transform: scale(1); }
  76% { opacity: 1; transform: scale(1); }
  88% { opacity: 0; transform: scale(0.5); }
  100% { opacity: 0; transform: scale(0.4); }
}
@keyframes doneFade {
  0% { opacity: 0; transform: translateX(-6px); }
  6% { opacity: 1; transform: translateX(0); }
  76% { opacity: 1; transform: translateX(0); }
  88% { opacity: 0; }
  100% { opacity: 0; }
}
.fs { transform-box: fill-box; transform-origin: center; animation: barFill ${cycle}s ease-out both infinite; }
.done-txt { transform-box: fill-box; animation: doneFade ${cycle}s ease-out 2.05s both infinite; }
`;

  const body = `
  <text x="38" y="51" font-size="14.5" font-weight="700" fill="${t.squares[3]}">$</text>
  <text x="58" y="51" font-size="14.5" font-weight="700" class="t">git push origin main</text>

  ${emptySq.join("\n  ")}
  ${fillSq.join("\n  ")}

  <g class="anim done-txt">
    <rect x="${W - 252}" y="40" width="10" height="10" rx="2.5" fill="${t.squares[3]}"/>
    <text x="${W - 234}" y="51" font-size="14" font-weight="700" class="t">Everything up-to-date</text>
  </g>
`;

  return wrapSvg({
    width: W,
    height: H,
    title: "git push origin main — Everything up-to-date",
    css,
    body,
    textChars: "$ git push origin main Everything up-to-date",
    mode,
  });
}

// ---------------------------------------------------------------------------
// Generate all cards (light & dark) + README.md
// ---------------------------------------------------------------------------

await mkdir(CARDS_DIR, { recursive: true });

const written = [];
async function saveCard(name, generator) {
  for (const mode of ["light", "dark"]) {
    const svg = await generator(mode);
    const outFile = path.join(CARDS_DIR, `${name}-${mode}.svg`);
    await writeFile(outFile, svg, "utf8");
    written.push(`${name}-${mode}.svg`);
  }
}

await saveCard("header", renderHeader);
await saveCard("about", renderAbout);
await saveCard("stack", renderStack);
await saveCard("stats", renderStats);
await saveCard("languages", renderLanguages);
await saveCard("streak", renderStreak);
await saveCard("projects-heading", renderProjectsHeading);

for (let i = 0; i < config.projects.length; i++) {
  const proj = config.projects[i];
  const slug = slugify(proj.repo || proj.name);
  await saveCard(`project-${slug}`, (mode) => renderProjectCard(proj, i, mode));
}

for (let i = 0; i < config.links.length; i++) {
  const link = config.links[i];
  const slug = slugify(link.label);
  await saveCard(`link-${slug}`, (mode) => renderLinkCard(link, i, mode));
}

await saveCard("footer", renderFooter);

// Build README.md using <picture> + prefers-color-scheme
function pictureTag(cardBase, alt, widthAttr) {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${cardBase}-dark.svg"><img alt="${esc(alt)}" src="profile/cards/${cardBase}-light.svg" width="${widthAttr}"></picture>`;
}

function linkedPicture(cardBase, alt, widthAttr, url) {
  const pic = pictureTag(cardBase, alt, widthAttr);
  if (url && /^(https?:\/\/|mailto:)/.test(url)) {
    return `<a href="${esc(url)}">${pic}</a>`;
  }
  return pic;
}

const projectCards = config.projects.map((proj) => ({
  base: `project-${slugify(proj.repo || proj.name)}`,
  alt: `${proj.name}: ${proj.description}`,
  url: proj.url,
}));

const projectPairs = [];
for (let i = 0; i < projectCards.length; i += 2) {
  const a = projectCards[i];
  const b = projectCards[i + 1];
  if (b) {
    projectPairs.push(
      `<p align="center">\n  ${linkedPicture(a.base, a.alt, "49%", a.url)}\n  ${linkedPicture(b.base, b.alt, "49%", b.url)}\n</p>`
    );
  } else {
    projectPairs.push(`<p align="center">\n  ${linkedPicture(a.base, a.alt, "49%", a.url)}\n</p>`);
  }
}

const linkButtons = config.links
  .map((link) => {
    const base = `link-${slugify(link.label)}`;
    return `  ${linkedPicture(base, `${link.label} (${link.handle})`, "23%", link.url)}`;
  })
  .join("\n");

const readme = `<p align="center">
  ${pictureTag("header", `${config.name} — ${config.role} Based in ${config.location}`, "100%")}
</p>

<p align="center">
  ${pictureTag("about", `About ${config.name} — Git commit timeline and education`, "100%")}
</p>

<p align="center">
  ${pictureTag("stack", `Tech stack: ${config.stack.map((s) => s.name).join(", ")}`, "100%")}
</p>

<p align="center">
  ${pictureTag("stats", `GitHub stats for ${config.username}${githubData.isSample ? " (sample data)" : ""}`, "49%")}
  ${pictureTag("languages", `Top languages for ${config.username}${githubData.isSample ? " (sample data)" : ""}`, "49%")}
</p>

<p align="center">
  ${pictureTag("streak", `Contribution calendar and streak for ${config.username}${githubData.isSample ? " (sample data)" : ""}`, "100%")}
</p>

<p align="center">
  ${pictureTag("projects-heading", "Selected Projects", "100%")}
</p>

${projectPairs.join("\n\n")}

<p align="center">
${linkButtons}
</p>

<p align="center">
  ${pictureTag("footer", "git push origin main — Everything up-to-date", "100%")}
</p>
`;

await writeFile(README_PATH, readme, "utf8");
console.log(`Rendered ${written.length} SVGs to profile/cards/ and updated README.md.`);
