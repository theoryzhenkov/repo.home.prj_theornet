import { COLORS, markByName, type Glyph } from '@theornet/brand';
import { startLighting } from './light';

const INK = COLORS.ink;
const PAPER = COLORS.paper;
const COBALT = COLORS.cobalt;
const LIME = COLORS.lime;
const DEEP = COLORS.deep;
const ORANGE = COLORS.orange;
const NOCTURNAL_AMBER = '#d9883b';

function isDarkTheme(): boolean {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

const VINE_PALETTE = ['#1f4d22', '#2f6b2a', '#4f9a3a', '#9bd84e', '#f0a01e', '#ffd97a'] as const;
const RISO_PAPER = '#f3eee3';
const RISO_PAPER_RGB = [243, 238, 227] as const;
const RISO_INKS = ['#d93a2b', '#2c53a6', '#efb21b'] as const;
const GRASS_RAMP = [
  '#17381f',
  '#1f4a25',
  '#2b602b',
  '#3f7a30',
  '#5a9634',
  '#7fb53a',
  '#a5d145',
  '#c9ea5c',
  '#e6f78f',
] as const;
const GRASS_CHARS = ['.', "'", ',', ':', ';', 'i', '!', '|', 'l', '|'] as const;

const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60,
  28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47,
  7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
] as const;

interface Pointer {
  x: number;
  y: number;
}

interface Env {
  ctx: CanvasRenderingContext2D;
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  dpr: number;
  kind: string;
  seed: string;
}

interface LiveInstance {
  frame?: (t: number, pointer: Pointer) => void;
  /**
   * Light sources this sim emits right now, as flat [x, y, rgb, x, y, rgb, ...]
   * triples: canvas-local CSS pixels plus the light's colour packed as
   * 0xRRGGBB (see packHex); shadows near it take on that colour. Only glowing things publish: flowers, particles,
   * charges. Stems, lichen and machinery bodies never do. Polled by
   * ./light.ts every ~1.5 s, so keep it cheap and keep positions stable.
   */
  lights?: () => readonly number[];
}

function packHex(hex: string): number {
  const [r, g, b] = rgb(hex);
  return (r << 16) | (g << 8) | b;
}

// Pre-rendered Bayer-dithered halo sprites (1 sprite pixel = 1 sim cell).
// Glow is drawn per light point inside each sim. No CSS/SVG filters on canvases.
const haloCache = new Map<string, HTMLCanvasElement>();

function haloSprite(color: string, radius: number, strength: number): HTMLCanvasElement {
  const key = `${color}:${radius}:${strength}`;
  const cached = haloCache.get(key);
  if (cached) return cached;
  const size = radius * 2 + 1;
  const sprite = document.createElement('canvas');
  sprite.width = size;
  sprite.height = size;
  const g = sprite.getContext('2d');
  if (g) {
    g.fillStyle = color;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x - radius, y - radius) / (radius + 0.5);
        if (d >= 1) continue;
        const density = (1 - d) ** 1.7 * strength;
        if (density > (BAYER[(y & 7) * 8 + (x & 7)]! + 0.5) / 64) g.fillRect(x, y, 1, 1);
      }
    }
  }
  haloCache.set(key, sprite);
  return sprite;
}

/** Stamp a halo centred on cell (cx, cy). Caller sets globalAlpha. */
function drawHalo(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  cx: number,
  cy: number,
  px: number,
) {
  const radius = (sprite.width - 1) / 2;
  ctx.drawImage(
    sprite,
    (Math.round(cx) - radius) * px,
    (Math.round(cy) - radius) * px,
    sprite.width * px,
    sprite.height * px,
  );
}

function hash(str: string): number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

function rng(seed: string | number): () => number {
  let a = typeof seed === 'string' ? hash(seed) : seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noise(seed: string): (x: number, y: number) => number {
  const r = rng(`noise:${seed}`);
  const values = new Float32Array(256);
  const perm = new Uint8Array(512);
  const order = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0; i < 256; i++) values[i] = r();
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  for (let i = 0; i < 512; i++) perm[i] = order[i & 255]!;
  const at = (x: number, y: number) => values[perm[(x & 255) + perm[y & 255]!]!]!;
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = ease(x - x0);
    const fy = ease(y - y0);
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
    const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
    return top + (bottom - top) * fy;
  };
}

function fbm(
  n: (x: number, y: number) => number,
  x: number,
  y: number,
  octaves = 4,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += n(x, y) * amp;
    norm += amp;
    x = x * 2 + 17.3;
    y = y * 2 + 9.1;
    amp *= 0.5;
  }
  return sum / norm;
}

const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v));

function rgb(hex: string): [number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

// ---- 1. Bayer-dithered organic lichen mass & writing specimens ----

interface BlobForm {
  px: number;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  grain: number;
  veins: number;
  wobble: number;
  contrast?: number;
}

const BLOB_FORMS: Record<string, BlobForm> = {
  mass: {
    px: 3,
    cx: 0.72,
    cy: 0.5,
    rx: 0.62,
    ry: 0.46,
    grain: 0.0058,
    veins: 0.8,
    wobble: 1.5,
    contrast: 2.3,
  },
  specimen: {
    px: 2,
    cx: 0.5,
    cy: 0.5,
    rx: 0.52,
    ry: 0.52,
    grain: 0.03,
    veins: 0.75,
    wobble: 1.2,
  },
  article: {
    px: 3,
    cx: 0.94,
    cy: 0.44,
    rx: 0.54,
    ry: 0.44,
    grain: 0.0064,
    veins: 0.78,
    wobble: 1.3,
    contrast: 2.35,
  },
};

function mountBlob(
  { ctx, w, h, seed }: Env,
  form: BlobForm,
  color: string,
  secondaryColor?: string,
): LiveInstance | undefined {
  const { px, cx, cy, rx, ry, grain, veins, wobble, contrast = 3.2 } = form;
  const [red, green, blue] = rgb(color);
  const secRgb = secondaryColor ? rgb(secondaryColor) : null;
  const dark = isDarkTheme();
  const n = noise(`d:${seed}`);
  const cols = Math.ceil(w / px);
  const rows = Math.ceil(h / px);
  const buffer = document.createElement('canvas');
  buffer.width = cols;
  buffer.height = rows;
  const bctx = buffer.getContext('2d');
  if (!bctx) return undefined;
  const image = bctx.createImageData(cols, rows);
  const scale = grain * px;
  const aspect = w / Math.max(1, h);

  const shape = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const nx = (x / cols - cx) / rx;
      const ny = (y / rows - cy) / ry;
      const edge = fbm(n, (x / cols) * 3.1 * aspect + 31, (y / rows) * 3.1 + 7, 4);
      shape[y * cols + x] = clamp((1 - Math.hypot(nx, ny) - (0.5 - edge) * wobble) * 2.6);
    }
  }

  // Secondary riso drum pass (Nocturnal Ink warm amber) shifted slightly down-left
  // using the same organic ridge-noise field — zero extra fbm evaluations per frame.
  const field = secRgb ? new Float32Array(cols * rows) : null;
  const shiftX = Math.max(2, Math.round(cols * 0.055));
  const shiftY = Math.max(1, Math.round(rows * 0.022));
  const amberGain = dark ? 0.88 : 0.72;

  let tick = 0;
  // `parity` interlaces the expensive noise pass: each redraw recomputes only
  // every other row. The drift is ~0.03 units/s, so the half-frame lag is
  // invisible and the hero lichen costs half the CPU. Omit for a full pass.
  const draw = (t: number, parity?: number) => {
    const d = image.data;
    const drift = t * 0.03;
    const y0 = parity ?? 0;
    const yStep = parity === undefined ? 1 : 2;
    for (let y = y0; y < rows; y += yStep) {
      for (let x = 0; x < cols; x++) {
        const idx = y * cols + x;
        const i = idx * 4;
        const inside = shape[idx]!;
        if (inside <= 0) {
          if (field) field[idx] = 0;
          d[i + 3] = 0;
          continue;
        }
        const u = x * scale;
        const v = y * scale;
        const warp = fbm(n, u + drift, v, 3);
        const raw = fbm(n, u + warp * 2.4, v + warp * 2.4 - drift, 4);
        const ridge = 1 - Math.abs(2 * raw - 1);
        const light = clamp((raw + (ridge - raw) * veins - 0.5) * contrast + 0.5) * inside;
        if (field) field[idx] = light;
        const on = light > (BAYER[(y & 7) * 8 + (x & 7)]! + 0.5) / 64;
        if (on) {
          d[i] = red;
          d[i + 1] = green;
          d[i + 2] = blue;
          d[i + 3] = 255;
        } else {
          d[i + 3] = 0;
        }
      }
    }

    if (secRgb && field) {
      const [ar, ag, ab] = secRgb;
      for (let y = 0; y < rows; y++) {
        const sy = y - shiftY;
        if (sy < 0 || sy >= rows) continue;
        const syOff = sy * cols;
        for (let x = 0; x < cols; x++) {
          const idx = y * cols + x;
          const i = idx * 4;
          if (d[i + 3] !== 0) continue; // Cobalt pass prints over the amber under-pass
          const sx = x + shiftX;
          if (sx < 0 || sx >= cols) continue;
          const src = field[syOff + sx]!;
          if (src <= 0.04) continue;
          const amberLight = clamp(Math.pow(src, 0.88) * amberGain);
          // Phase-offset Bayer screen so the 2nd riso drum reads as genuine halftone overprint
          const thresh = (BAYER[((y + 3) & 7) * 8 + ((x + 5) & 7)]! + 0.5) / 64;
          if (amberLight > thresh) {
            d[i] = ar;
            d[i + 1] = ag;
            d[i + 2] = ab;
            d[i + 3] = 255;
          }
        }
      }
    }

    bctx.putImageData(image, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buffer, 0, 0, cols * px, rows * px);
  };

  draw(0);
  if (cols * rows < 2500) return undefined;
  return {
    frame(t) {
      if (tick++ % 4 === 0) draw(t, (tick >> 2) & 1);
    },
  };
}

// ---- 2. Scavengers Reign / Vesta Alien Symbiotic Flora (bifurcating, zero-clip) ----

interface VestaStart {
  x: number;
  y: number;
  a: number;
  reach: number;
  pull?: number;
  splits?: number;
  via?: [number, number][];
}

interface VestaPlan {
  px: number;
  rootEdge: 'left' | 'right';
  /** Normalized x limit (0..1) keeping branches gracefully in their intended zone */
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  starts: VestaStart[];
}

const VINE_PLANS: Record<string, VestaPlan> = {
  stage: {
    px: 3,
    rootEdge: 'left',
    xMax: 0.52,
    yMin: 0.54,
    yMax: 0.91,
    starts: [
      {
        x: 0.0,
        y: 0.74,
        a: -0.18,
        reach: 0.46,
        pull: 0.18,
        splits: 2,
        via: [
          [0.09, 0.71],
          [0.21, 0.65],
          [0.34, 0.72],
          [0.44, 0.82],
        ],
      },
    ],
  },
  collageLeft: {
    px: 3,
    rootEdge: 'left',
    xMax: 0.52,
    yMin: 0.34,
    yMax: 0.9,
    starts: [
      {
        x: 0.0,
        y: 0.58,
        a: -0.25,
        reach: 0.46,
        pull: 0.18,
        splits: 2,
        via: [
          [0.09, 0.54],
          [0.2, 0.47],
          [0.32, 0.54],
          [0.42, 0.68],
        ],
      },
    ],
  },
  collageRight: {
    px: 3,
    rootEdge: 'right',
    xMin: 0.72,
    yMin: 0.52,
    yMax: 0.94,
    starts: [
      {
        x: 1.0,
        y: 0.82,
        a: Math.PI + 0.32,
        reach: 0.25,
        pull: 0.16,
        splits: 1,
        via: [
          [0.92, 0.78],
          [0.84, 0.71],
          [0.79, 0.63],
        ],
      },
    ],
  },
  article: {
    px: 3,
    rootEdge: 'left',
    xMax: 0.82,
    yMin: 0.16,
    yMax: 0.86,
    starts: [
      {
        x: 0.0,
        y: 0.64,
        a: -0.4,
        reach: 0.54,
        pull: 0.18,
        splits: 1,
        via: [
          [0.26, 0.56],
          [0.48, 0.42],
          [0.64, 0.3],
        ],
      },
    ],
  },
};

interface SporeMote {
  x: number;
  y: number;
  colorIdx: number;
  phase: number;
  speed: number;
  ampX: number;
  ampY: number;
}

function mountVine({ ctx, w, h, seed }: Env, planName: string): LiveInstance | undefined {
  const plan = VINE_PLANS[planName] ?? VINE_PLANS.stage!;
  const { px, rootEdge } = plan;
  const cols = Math.ceil(w / px);
  const rows = Math.ceil(h / px);
  const r = rng(`vesta:${planName}:${seed}`);
  const n = noise(`vesta:${planName}:${seed}`);
  const cobalt = resolveLiveCobalt();

  // Scavengers Reign / Vesta alien botanical palette harmonized with @theornet/brand
  const dark = isDarkTheme();
  const PALETTE = [
    dark ? '#1f544c' : '#0f2e2b', // 0 abyssal teal shadow (lifted on dark charcoal)
    dark ? '#2d7568' : '#194b44', // 1 oxidized teal stem
    dark ? '#419683' : '#2a7263', // 2 verdigris gill / calyx
    dark ? '#68c2a2' : '#4ea88b', // 3 sea-sage frond
    dark ? '#a2e6c6' : '#8cd6b2', // 4 pale celadon highlight
    '#c9f03a', // 5 bioluminescent acid lime
    '#f0a01e', // 6 warm amber spore sac
    '#ffd97a', // 7 bright spore nucleus
    '#f2621d', // 8 alien coral-orange bulb
    cobalt,    // 9 symbiotic cobalt spore bead
  ] as const;

  const cmds: number[] = [];
  const motes: SporeMote[] = [];
  // Light-emitting organs (lantern pods, halo blooms). `at` = paint-command index,
  // so a glow only switches on once the growth animation has actually drawn it.
  const glows: { x: number; y: number; c: number; at: number }[] = [];

  const put = (x: number, y: number, c: number) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= cols || iy >= rows) return;
    cmds.push(ix, iy, c);
  };

  // Safe interior envelope so branches NEVER get awkwardly clipped at non-rooted box edges
  const pad = Math.min(10, Math.floor(Math.min(cols, rows) * 0.12));
  const minX = rootEdge === 'left' ? -2 : Math.max(pad, Math.round((plan.xMin ?? 0.08) * cols));
  const maxX = rootEdge === 'right' ? cols + 2 : Math.min(cols - pad, Math.round((plan.xMax ?? 0.92) * cols));
  const minY = Math.max(pad, Math.round((plan.yMin ?? 0.08) * rows));
  const maxY = Math.min(rows - pad, Math.round((plan.yMax ?? 0.92) * rows));

  // Alien organ 1: translucent segmented gill-paddle with bioluminescent node dot
  const gillPad = (x: number, y: number, angle: number, length: number) => {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const mx = x + cos * (length * 0.55 + 1);
    const my = y + sin * (length * 0.55 + 1);
    const nodeColor = r() < 0.45 ? 5 : 9;
    for (let dy = -length; dy <= length; dy++) {
      for (let dx = -length; dx <= length; dx++) {
        const along = (dx * cos + dy * sin) / (length * 0.55);
        const across = Math.abs(-dx * sin + dy * cos);
        if (Math.abs(along) > 1) continue;
        const width = length * 0.24 * (1 - Math.abs(along)) ** 0.65 + 0.35;
        if (across > width) continue;
        put(mx + dx, my + dy, across < 0.45 ? 4 : along > 0.3 ? 3 : 2);
      }
    }
    put(x + cos * 1.4, y + sin * 1.4, nodeColor);
  };

  // Alien organ 2: hanging bioluminescent lantern spore-pod on a short filament
  const lanternPod = (x: number, y: number) => {
    const drop = 2 + Math.floor(r() * 3);
    const sway = (r() - 0.5) * 1.2;
    for (let s = 1; s <= drop; s++) {
      put(x + sway * (s / drop), y + s, 1);
    }
    const bx = x + sway;
    const by = y + drop + 1;
    const sacColor = r() < 0.45 ? 6 : r() < 0.78 ? 5 : 8;
    // Calyx cap
    put(bx - 1, by - 1, 2);
    put(bx, by - 1, 2);
    put(bx + 1, by - 1, 2);
    // Glowing bulb body
    put(bx - 1, by, sacColor);
    put(bx, by, 7);
    put(bx + 1, by, sacColor);
    put(bx - 1, by + 1, sacColor);
    put(bx, by + 1, sacColor);
    put(bx + 1, by + 1, sacColor);
    put(bx, by + 2, sacColor === 5 ? 4 : 7);
    if (bx >= 0 && by >= 0 && bx < cols && by < rows) glows.push({ x: bx, y: by + 1, c: sacColor, at: cmds.length / 3 });

    if (r() < 0.55) {
      motes.push({
        x: bx + (r() - 0.5) * 4,
        y: by + 4 + r() * 3,
        colorIdx: sacColor === 5 ? 5 : 7,
        phase: r() * Math.PI * 2,
        speed: 0.9 + r() * 0.8,
        ampX: 1.4,
        ampY: 1.8,
      });
    }
  };

  // Alien organ 3: ringed hollow spore-halo crown at major branch terminations
  const haloBloom = (x: number, y: number, angle: number, big: boolean) => {
    const ringColor = r() < 0.38 ? 5 : r() < 0.72 ? 6 : r() < 0.88 ? 8 : 9;
    const coreColor = ringColor === 9 ? 5 : 7;
    if (big) {
      const cx = x + Math.cos(angle) * 2.2;
      const cy = y + Math.sin(angle) * 2.2;
      // Calyx base
      put(x, y, 2);
      // Hollow 5x5 luminous ring
      const ring: [number, number][] = [
        [-2, -1], [-2, 0], [-2, 1],
        [2, -1], [2, 0], [2, 1],
        [-1, -2], [0, -2], [1, -2],
        [-1, 2], [0, 2], [1, 2],
      ];
      for (const [rx, ry] of ring) put(cx + rx, cy + ry, ringColor);
      put(cx, cy, coreColor);
      if (cx >= 0 && cy >= 0 && cx < cols && cy < rows) glows.push({ x: cx, y: cy, c: ringColor, at: cmds.length / 3 });
      // Spawn 2 gently drifting alien spore motes past the ring
      for (let m = 0; m < 2; m++) {
        const ma = angle + (m === 0 ? -0.55 : 0.55) + (r() - 0.5) * 0.4;
        const dist = 4.5 + r() * 3.5;
        motes.push({
          x: cx + Math.cos(ma) * dist,
          y: cy + Math.sin(ma) * dist,
          colorIdx: m === 0 ? coreColor : ringColor,
          phase: r() * Math.PI * 2,
          speed: 0.75 + r() * 0.9,
          ampX: 1.6,
          ampY: 1.6,
        });
      }
    } else {
      // Delicate Y-forked twin spore antenna
      for (const side of [-1, 1]) {
        const fa = angle + side * 0.62;
        put(x + Math.cos(fa) * 1.5, y + Math.sin(fa) * 1.5, 2);
        put(x + Math.cos(fa) * 2.8, y + Math.sin(fa) * 2.8, 3);
        put(x + Math.cos(fa) * 4.0, y + Math.sin(fa) * 4.0, ringColor);
      }
      put(x, y, coreColor);
    }
  };

  interface Tip {
    x: number;
    y: number;
    a: number;
    home: number;
    pull: number;
    via: [number, number][] | null;
    life: number;
    maxLife: number;
    depth: number; // 0 = main branch (can bifurcate!), 1 = secondary tendril, 2 = fine filament
    splitsLeft: number;
    splitCooldown: number;
    side: number;
    next: number;
    lane: number;
  }

  const span = Math.max(cols, rows);
  const tips: Tip[] = plan.starts.map((s, i) => {
    const life = Math.round(s.reach * span);
    return {
      x: s.x * (cols - 1),
      y: s.y * (rows - 1),
      a: s.a,
      home: s.a,
      pull: s.pull ?? 0.18,
      via: s.via ? s.via.map(([vx, vy]) => [vx * (cols - 1), vy * (rows - 1)] as [number, number]) : null,
      life,
      maxLife: life,
      depth: 0,
      splitsLeft: s.splits ?? 1,
      splitCooldown: Math.max(18, Math.round(life * 0.24)),
      side: i % 2 ? 1 : -1,
      next: 7 + Math.floor(r() * 8),
      lane: i * 13.7,
    };
  });

  while (tips.length && cmds.length < 220000) {
    for (let i = tips.length - 1; i >= 0; i--) {
      const tip = tips[i]!;
      const steep = Math.abs(Math.sin(tip.a)) > Math.abs(Math.cos(tip.a));
      put(tip.x, tip.y, tip.depth === 0 ? 1 : 2);
      if (tip.depth === 0) {
        put(tip.x + (steep ? 1 : 0), tip.y + (steep ? 0 : 1), 0);
      }

      // Dichotomous main-branch bifurcation (main stem splits cleanly into 2 main branches!)
      if (tip.depth === 0 && tip.splitsLeft > 0) {
        tip.splitCooldown--;
        if (tip.splitCooldown <= 0 && tip.life > 28 && r() < 0.065) {
          tip.splitsLeft--;
          tip.splitCooldown = Math.max(22, Math.round(tip.maxLife * 0.26));
          const forkSide = tip.side;
          tip.side = -tip.side;
          const diverge = 0.44 + r() * 0.24;
          const childAngle = tip.a + forkSide * diverge;
          // Nudge parent slightly the opposite way for a true organic Y-fork
          tip.a -= forkSide * (diverge * 0.36);
          if (!tip.via?.length) {
            tip.home = tip.a;
          }
          // Glowing symbiotic node bead at the fork junction
          put(tip.x, tip.y, r() < 0.5 ? 5 : 9);
          const childLife = Math.round(tip.life * (0.58 + r() * 0.24));
          tips.push({
            x: tip.x,
            y: tip.y,
            a: childAngle,
            home: childAngle,
            pull: 0.08,
            via: null,
            life: childLife,
            maxLife: childLife,
            depth: 0,
            splitsLeft: tip.splitsLeft > 0 && r() < 0.45 ? 1 : 0,
            splitCooldown: Math.max(20, Math.round(childLife * 0.35)),
            side: -forkSide,
            next: 7 + Math.floor(r() * 7),
            lane: tip.lane + 7.3 + r(),
          });
        }
      }

      if (tip.life < 10 && tip.depth > 0) {
        // Gentle curl at tendril tips
        tip.a += 0.24 * tip.side;
      } else {
        if (tip.via?.length) {
          const target = tip.via[0]!;
          const dx = target[0] - tip.x;
          const dy = target[1] - tip.y;
          const behind = dx * Math.cos(tip.a) + dy * Math.sin(tip.a) < 0;
          if (Math.hypot(dx, dy) < 10 || (behind && Math.hypot(dx, dy) < 28)) tip.via.shift();
          else tip.home = Math.atan2(dy, dx);
        }
        const wander = tip.via ? 0.38 : 0.44;
        tip.a += (n(tip.x * 0.035 + tip.lane, tip.y * 0.035) - 0.5) * wander;
        tip.a += Math.atan2(Math.sin(tip.home - tip.a), Math.cos(tip.home - tip.a)) * tip.pull;

        // Soft interior steering near non-rooted boundaries so stems turn organically instead of clipping
        const soft = 10;
        if (tip.y < minY + soft) tip.a += 0.14 * (Math.cos(tip.a) >= 0 ? 1 : -1);
        if (tip.y > maxY - soft) tip.a -= 0.14 * (Math.cos(tip.a) >= 0 ? 1 : -1);
        if (rootEdge === 'left' && tip.x > maxX - soft) {
          const away = tip.y > (minY + maxY) * 0.5 ? -Math.PI * 0.65 : Math.PI * 0.65;
          tip.a += Math.atan2(Math.sin(away - tip.a), Math.cos(away - tip.a)) * 0.14;
        }
        if (rootEdge === 'right' && tip.x < minX + soft) {
          const away = tip.y > (minY + maxY) * 0.5 ? -Math.PI * 0.35 : Math.PI * 0.35;
          tip.a += Math.atan2(Math.sin(away - tip.a), Math.cos(away - tip.a)) * 0.14;
        }
      }

      tip.x += Math.cos(tip.a);
      tip.y += Math.sin(tip.a);
      tip.life--;

      if (--tip.next <= 0) {
        tip.next = 8 + Math.floor(r() * 10);
        tip.side = -tip.side;
        const out = tip.a + tip.side * (0.85 + r() * 0.45);
        const roll = r();
        const subChance = tip.depth === 0 ? 0.28 : 0.18;
        if (tip.depth < 2 && roll < subChance) {
          const subLife = Math.round(Math.min(tip.life, 36) * (0.42 + r() * 0.45)) + 7;
          tips.push({
            x: tip.x,
            y: tip.y,
            a: out,
            home: out,
            pull: 0.04,
            via: null,
            life: subLife,
            maxLife: subLife,
            depth: tip.depth + 1,
            splitsLeft: 0,
            splitCooldown: 999,
            side: -tip.side,
            next: 7 + Math.floor(r() * 6),
            lane: tip.lane + 5.1 + r(),
          });
        } else if (tip.depth === 0 && roll < 0.46) {
          lanternPod(tip.x, tip.y);
        } else {
          gillPad(tip.x, tip.y, out, 3 + Math.floor(r() * 3));
        }
      }

      // Terminate cleanly BEFORE any non-rooted boundary with a complete alien bloom (zero clipping!)
      const hitSafeWall =
        (rootEdge === 'left' && tip.x > maxX) ||
        (rootEdge === 'right' && tip.x < minX) ||
        tip.y < minY ||
        tip.y > maxY;
      const offRoot =
        (rootEdge === 'left' && tip.x < -3) ||
        (rootEdge === 'right' && tip.x > cols + 3);

      if (tip.life <= 0 || hitSafeWall || offRoot) {
        if (!offRoot) {
          haloBloom(tip.x, tip.y, tip.a, tip.depth === 0);
        }
        tips.splice(i, 1);
      }
    }
  }

  const buffer = document.createElement('canvas');
  buffer.width = cols;
  buffer.height = rows;
  const bctx = buffer.getContext('2d');
  if (!bctx) return undefined;

  const total = cmds.length / 3;
  let shown = 0;
  const glowAlpha = dark ? 0.72 : 0.5;
  const bloomHalos = glows.map((g) => haloSprite(PALETTE[g.c]!, 6, dark ? 0.6 : 0.42));
  const moteHalos = motes.map((m) => haloSprite(PALETTE[m.colorIdx]!, 2, dark ? 0.7 : 0.5));
  const blit = (t: number) => {
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    // Halos sit under the plant so stems and petals stay crisp on top.
    for (let i = 0; i < glows.length; i++) {
      const g = glows[i]!;
      if (g.at > shown) continue;
      ctx.globalAlpha = glowAlpha * (0.78 + 0.22 * Math.sin(t * 0.9 + i * 1.7));
      drawHalo(ctx, bloomHalos[i]!, g.x, g.y, px);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(buffer, 0, 0, cols * px, rows * px);

    // Draw gently drifting bioluminescent spore motes around finished blooms
    if (shown >= total * 0.92 && motes.length > 0) {
      for (let i = 0; i < motes.length; i++) {
        const mote = motes[i]!;
        const mx = Math.round(mote.x + Math.sin(t * mote.speed + mote.phase) * mote.ampX);
        const my = Math.round(mote.y + Math.cos(t * mote.speed * 0.8 + mote.phase) * mote.ampY);
        if (mx < 1 || my < 1 || mx >= cols - 1 || my >= rows - 1) continue;
        ctx.globalAlpha = glowAlpha * 0.6;
        drawHalo(ctx, moteHalos[i]!, mx, my, px);
        ctx.globalAlpha = 1;
        ctx.fillStyle = PALETTE[mote.colorIdx]!;
        ctx.fillRect(mx * px, my * px, px, px);
      }
    }
  };

  const lightPts: number[] = [];
  const lights = () => {
    lightPts.length = 0;
    for (const g of glows) {
      if (g.at <= shown) lightPts.push((g.x + 0.5) * px, (g.y + 0.5) * px, packHex(PALETTE[g.c]!));
    }
    return lightPts;
  };

  const paint = (target: number, t: number) => {
    const until = Math.min(total, Math.floor(target));
    if (until > shown) {
      for (; shown < until; shown++) {
        bctx.fillStyle = PALETTE[cmds[shown * 3 + 2]!]!;
        bctx.fillRect(cmds[shown * 3]!, cmds[shown * 3 + 1]!, 1, 1);
      }
    }
    blit(t);
  };

  let last: number | null = null;
  let grown = 0;
  paint(total * 0.84, 0);
  return {
    lights,
    frame(t) {
      grown += Math.min(0.5, t - (last ?? t));
      last = t;
      paint(total * (0.84 + (grown / 18) * 0.16), t);
    },
  };
}

// ---- 2b. Diverse Alien Xenobiology (Scavengers Reign–inspired: Epiphyte, Coral-Polyps, Anastomosing Mycelia) ----

interface PathPulse {
  pts: [number, number][];
  colorIdx: number;
  speed: number;
  phase: number;
  reverse?: boolean;
}

function mountXeno({ ctx, w, h, seed }: Env, species: string): LiveInstance | undefined {
  const px = 3;
  const cols = Math.ceil(w / px);
  const rows = Math.ceil(h / px);
  const r = rng(`xeno:${species}:${seed}`);
  const n = noise(`xeno:${species}:${seed}`);
  const cobalt = resolveLiveCobalt();

  const dark = isDarkTheme();
  const PALETTE = [
    dark ? '#1f544c' : '#0f2e2b', // 0 deep teal (lifted on dark charcoal)
    dark ? '#2d7568' : '#194b44', // 1 stem teal
    dark ? '#419683' : '#2a7263', // 2 verdigris
    dark ? '#68c2a2' : '#4ea88b', // 3 sea-sage
    dark ? '#a2e6c6' : '#8cd6b2', // 4 pale celadon
    '#c9f03a', // 5 acid lime glow
    '#f0a01e', // 6 amber
    '#ffd97a', // 7 bright gold nucleus
    '#f2621d', // 8 coral polyp
    cobalt,    // 9 symbiotic cobalt
  ] as const;

  const buffer = document.createElement('canvas');
  buffer.width = cols;
  buffer.height = rows;
  const bctx = buffer.getContext('2d');
  if (!bctx) return undefined;

  const put = (x: number, y: number, c: number) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 1 || ix >= cols || iy >= rows - 1) return;
    bctx.fillStyle = PALETTE[c]!;
    bctx.fillRect(ix, iy, 1, 1);
  };

  const motes: SporeMote[] = [];
  const pulses: PathPulse[] = [];
  // Light-emitting organs: radiolarian nuclei, crown spores, cupule pearls.
  const glows: { x: number; y: number; c: number }[] = [];

  if (species === 'epiphyte') {
    // Symbiotic calcified bryozoan / radiolarian epiphyte emerging out of the right cobalt lichen:
    // noise-steered jointed stolons, logarithmic coiled sensory cirri, and perforated spined radiolarian spore-cages.
    const drawSpiralCirrus = (
      sx: number,
      sy: number,
      startAngle: number,
      turnDir: number,
      steps: number,
      tipCol: number,
    ) => {
      let x = sx;
      let y = sy;
      let a = startAngle;
      for (let s = 0; s < steps; s++) {
        const u = s / steps;
        // Tightening logarithmic spiral like unfurling crinoid / bryozoan sensory cirri
        a += turnDir * (0.14 + u * u * 0.42);
        x += Math.cos(a) * 0.92;
        y += Math.sin(a) * 0.92;
        put(x, y, s % 4 === 0 ? 4 : u > 0.72 ? 3 : 1);
      }
      // Glowing chemoreceptor tip bead
      put(x, y, tipCol);
      put(x + Math.cos(a), y + Math.sin(a), 7);
    };

    const drawRadiolaria = (cx: number, cy: number, baseAngle: number, radius: number, coreCol: number, spineCol: number) => {
      // Perforated hollow diamond/octagonal skeletal test (lattice with open pores showing background through)
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const manh = Math.abs(dx) + Math.abs(dy);
          const eucl = Math.hypot(dx, dy);
          if (Math.abs(eucl - radius) <= 0.65 && (dx + dy) % 2 === 0) {
            // Outer calcified ring struts with pores
            put(cx + dx, cy + dy, dy < 0 ? 4 : 2);
          } else if (manh === radius && (dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))) {
            put(cx + dx, cy + dy, 0);
          } else if (Math.abs(eucl - radius * 0.55) <= 0.55 && Math.abs(dx) === Math.abs(dy)) {
            // Inner radial bridge struts
            put(cx + dx, cy + dy, 3);
          }
        }
      }
      // Fine radiating mineral spicules (6 asymmetric spines)
      for (let k = 0; k < 6; k++) {
        const sa = baseAngle + (k * Math.PI * 2) / 6 + (r() - 0.5) * 0.16;
        const len = radius + 2 + (k % 2 === 0 ? 3 : 1);
        for (let s = radius; s <= len; s++) {
          const sx = cx + Math.cos(sa) * s;
          const sy = cy + Math.sin(sa) * s;
          put(sx, sy, s === len ? spineCol : s === radius ? 1 : 4);
        }
      }
      // Suspended bioluminescent nucleus inside the perforated cage
      glows.push({ x: cx, y: cy, c: coreCol });
      put(cx, cy, 7);
      put(cx - 1, cy, coreCol);
      put(cx + 1, cy, coreCol);
      put(cx, cy - 1, spineCol);
      put(cx, cy + 1, coreCol);

      motes.push({
        x: cx + Math.cos(baseAngle) * (radius + 6),
        y: cy + Math.sin(baseAngle) * (radius + 6),
        colorIdx: spineCol,
        phase: r() * Math.PI * 2,
        speed: 0.72 + r() * 0.6,
        ampX: 1.5,
        ampY: 1.7,
      });
    };

    const growStolon = (
      x0: number,
      y0: number,
      a0: number,
      steps: number,
      coreCol: number,
      spineCol: number,
      forkAt?: number,
    ) => {
      const pts: [number, number][] = [];
      let x = x0;
      let y = y0;
      let a = a0;
      const minX = Math.round(cols * 0.72);
      const minY = Math.round(rows * 0.08);
      const maxY = Math.round(rows * 0.56);
      let cirrusSide = r() < 0.5 ? 1 : -1;

      for (let s = 0; s < steps; s++) {
        pts.push([x, y]);
        const isJoint = s > 2 && s % 6 === 0;
        // Shadowed dark-teal underside so pale celadon reads crisply on BOTH cobalt lichen and cream paper
        put(x, y + 1, 0);
        put(x, y, isJoint ? 4 : 1);
        if (isJoint) {
          const nx = -Math.sin(a);
          const ny = Math.cos(a);
          put(x + nx, y + ny, 4);
          put(x - nx, y - ny, 0);
        }

        // Periodic logarithmic spiral sensory cirri along the stolon
        if (s > 10 && s < steps - 8 && s % 15 === 0) {
          cirrusSide = -cirrusSide;
          const ca = a + cirrusSide * (0.72 + r() * 0.28);
          drawSpiralCirrus(x, y, ca, cirrusSide, 14 + Math.floor(r() * 7), cirrusSide > 0 ? 5 : 6);
        }

        // Dichotomous fork into a secondary epiphyte arm
        if (forkAt !== undefined && s === forkAt) {
          put(x, y, 5);
          const forkAngle = a + (y < rows * 0.3 ? 0.52 : -0.52);
          growStolon(x, y, forkAngle, Math.round((steps - s) * 0.78), 6, 5);
        }

        // Organic noise steering + soft boundary containment
        a += (n(x * 0.045, y * 0.045) - 0.5) * 0.22;
        if (y < minY + 10) a += 0.09;
        if (y > maxY - 10) a -= 0.09;
        x += Math.cos(a);
        y += Math.sin(a);
        if (x < minX || y < minY || y > maxY) break;
      }

      const end = pts[pts.length - 1];
      if (end) {
        drawRadiolaria(end[0], end[1], a, forkAt !== undefined ? 4 : 3, coreCol, spineCol);
      }
      if (pts.length > 10) {
        pulses.push({
          pts,
          colorIdx: spineCol,
          speed: 0.14 + r() * 0.06,
          phase: r(),
        });
      }
    };

    // Main symbiotic epiphyte emerging from the upper-right cobalt lichen mass with one organic fork
    growStolon(
      cols - 1,
      rows * 0.25,
      Math.PI + 0.12,
      Math.round(cols * 0.22),
      8,
      5,
      Math.round(cols * 0.095),
    );
  } else if (species === 'polyp') {
    // Sparse, architectural segmented bamboo-coral stalks with fanned cilia-crowns (Writing right margin)
    const drawCrown = (cx: number, cy: number, baseAngle: number, accent: number) => {
      // Cup calyx
      put(cx, cy, 1);
      put(cx - Math.sin(baseAngle), cy + Math.cos(baseAngle), 2);
      put(cx + Math.sin(baseAngle), cy - Math.cos(baseAngle), 2);
      // 5 fanned translucent cilia rays tipped with glowing coral/amber/lime spores
      for (let ray = -2; ray <= 2; ray++) {
        const ra = baseAngle + ray * 0.34;
        const len = ray === 0 ? 7 : Math.abs(ray) === 1 ? 6 : 4;
        for (let s = 1; s <= len; s++) {
          const rx = cx + Math.cos(ra) * s;
          const ry = cy + Math.sin(ra) * s;
          const col = s === len ? accent : s === len - 1 ? 7 : s > 2 ? 4 : 3;
          put(rx, ry, col);
        }
      }
      glows.push({ x: cx + Math.cos(baseAngle) * 6, y: cy + Math.sin(baseAngle) * 6, c: accent });
      motes.push({
        x: cx + Math.cos(baseAngle) * 10,
        y: cy + Math.sin(baseAngle) * 10,
        colorIdx: accent,
        phase: r() * Math.PI * 2,
        speed: 0.75 + r() * 0.7,
        ampX: 1.5,
        ampY: 1.5,
      });
    };

    const drawSegmentedCurve = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      accent: number,
      forkAt?: { u: number; dx: number; dy: number; accent: number },
    ) => {
      const steps = Math.max(28, Math.round(Math.hypot(x2 - x0, y2 - y0) * 1.45));
      let endAngle = Math.PI;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const mu = 1 - u;
        const x = mu * mu * x0 + 2 * mu * u * x1 + u * u * x2;
        const y = mu * mu * y0 + 2 * mu * u * y1 + u * u * y2;
        const tx = 2 * mu * (x1 - x0) + 2 * u * (x2 - x1);
        const ty = 2 * mu * (y1 - y0) + 2 * u * (y2 - y1);
        endAngle = Math.atan2(ty, tx);

        // Distinctive segmented node rings every 6 steps (alien bamboo-coral feel)
        const isRing = s > 3 && s % 6 === 0;
        put(x, y, isRing ? 4 : 1);
        if (isRing) {
          const nx = -Math.sin(endAngle);
          const ny = Math.cos(endAngle);
          put(x + nx, y + ny, 3);
          put(x - nx, y - ny, 2);
        } else if (u < 0.55) {
          put(x, y + 1, 0);
        }

        if (forkAt && Math.abs(u - forkAt.u) < 0.5 / steps) {
          put(x, y, 5);
          const fx2 = x + forkAt.dx;
          const fy2 = y + forkAt.dy;
          drawSegmentedCurve(x, y, (x + fx2) * 0.5, y + forkAt.dy * 0.25, fx2, fy2, forkAt.accent);
        }
      }
      drawCrown(x2, y2, endAngle, accent);
    };

    // Main upper right segmented stalk with one graceful fork
    drawSegmentedCurve(
      cols - 1,
      rows * 0.28,
      cols * 0.92,
      rows * 0.24,
      cols * 0.85,
      rows * 0.44,
      8,
      { u: 0.45, dx: -cols * 0.055, dy: -rows * 0.14, accent: 5 },
    );

    // Smaller lower segmented polyp stalk
    drawSegmentedCurve(
      cols - 1,
      rows * 0.68,
      cols * 0.94,
      rows * 0.72,
      cols * 0.88,
      rows * 0.64,
      6,
    );
  } else {
    // 'mycelia': Anastomosing neural-mycelial stolon web (Bio right margin)
    // Dichotomous hyphae with fused cross-synapse loops, flared goblet fruiting cupules,
    // twin micro-sporangia stalks, and live cytoplasmic signal packets streaming along the paths.
    const minX = Math.round(cols * 0.72);
    const minY = Math.round(rows * 0.1);
    const maxY = Math.round(rows * 0.8);

    // Flared alien goblet fruiting cupule at major hyphal terminations
    const drawCupule = (cx: number, cy: number, angle: number, pearlCol: number, rimCol: number) => {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const nx = -sin;
      const ny = cos;
      // Stem neck -> flaring fluted goblet walls
      for (let step = 0; step <= 4; step++) {
        const halfW = step === 0 ? 0 : step === 1 ? 1 : step === 2 ? 2 : 3;
        const bx = cx + cos * step;
        const by = cy + sin * step;
        if (step <= 2) {
          // Solid calyx base
          for (let w = -halfW; w <= halfW; w++) {
            put(bx + nx * w, by + ny * w, Math.abs(w) === halfW ? 1 : 2);
          }
        } else {
          // Hollow open goblet walls + glowing serrated rim cilia
          put(bx + nx * halfW, by + ny * halfW, step === 4 ? rimCol : 3);
          put(bx - nx * halfW, by - ny * halfW, step === 4 ? rimCol : 3);
          if (step === 3) {
            put(bx + nx * (halfW - 1), by + ny * (halfW - 1), 4);
            put(bx - nx * (halfW - 1), by - ny * (halfW - 1), 4);
          }
        }
      }
      // Nestled luminous spore pearls resting inside the goblet mouth
      const px0 = cx + cos * 3.1;
      const py0 = cy + sin * 3.1;
      glows.push({ x: px0, y: py0, c: pearlCol });
      put(px0, py0, 7);
      put(px0 + nx, py0 + ny, pearlCol);
      put(px0 - nx, py0 - ny, pearlCol);

      motes.push({
        x: cx + cos * 7.5,
        y: cy + sin * 7.5,
        colorIdx: pearlCol,
        phase: r() * Math.PI * 2,
        speed: 0.7 + r() * 0.65,
        ampX: 1.4,
        ampY: 1.6,
      });
    };

    // Twin micro-sporangia (slime-mold pinhead fruiting forks) on minor capillary tips
    const drawSporangia = (cx: number, cy: number, angle: number, headCol: number) => {
      for (const side of [-1, 1]) {
        const fa = angle + side * 0.48;
        const len = side < 0 ? 4 : 3;
        for (let s = 1; s < len; s++) {
          put(cx + Math.cos(fa) * s, cy + Math.sin(fa) * s, 2);
        }
        const hx = cx + Math.cos(fa) * len;
        const hy = cy + Math.sin(fa) * len;
        put(hx, hy, headCol);
        put(hx + Math.cos(fa), hy + Math.sin(fa), 7);
      }
    };

    interface HyphaBranch {
      id: number;
      pts: [number, number][];
      depth: number;
    }

    const branches: HyphaBranch[] = [];
    let branchSeq = 0;

    const growHypha = (
      x0: number,
      y0: number,
      a0: number,
      steps: number,
      depth: number,
      splitsLeft: number,
      lane: number,
    ) => {
      const id = branchSeq++;
      const pts: [number, number][] = [];
      let x = x0;
      let y = y0;
      let a = a0;
      let cooldown = Math.max(12, Math.round(steps * 0.28));
      let forkSide = id % 2 === 0 ? 1 : -1;

      for (let s = 0; s < steps; s++) {
        pts.push([x, y]);
        const isNode = s > 3 && s % 9 === 0;
        put(x, y, isNode ? 4 : depth === 0 ? 1 : depth === 1 ? 2 : 3);
        if (depth === 0 && s < steps * 0.55) {
          put(x, y + 1, 0);
        }

        // Dichotomous hyphal branching
        if (splitsLeft > 0 && --cooldown <= 0 && steps - s > 14 && r() < 0.11) {
          splitsLeft--;
          cooldown = Math.max(14, Math.round(steps * 0.34));
          const diverge = 0.42 + r() * 0.28;
          const childA = a + forkSide * diverge;
          a -= forkSide * diverge * 0.3;
          forkSide = -forkSide;
          put(x, y, 5);
          growHypha(
            x,
            y,
            childA,
            Math.round((steps - s) * (0.65 + r() * 0.25)),
            depth + 1,
            depth === 0 && r() < 0.65 ? 1 : 0,
            lane + 9.4 + r() * 3,
          );
        }

        a += (n(x * 0.04 + lane, y * 0.04) - 0.5) * 0.28;
        if (y < minY + 10) a += 0.1;
        if (y > maxY - 10) a -= 0.1;
        if (x < minX + 10) {
          const away = y > (minY + maxY) * 0.5 ? -Math.PI * 0.42 : Math.PI * 0.42;
          a += Math.atan2(Math.sin(away - a), Math.cos(away - a)) * 0.14;
        }
        x += Math.cos(a);
        y += Math.sin(a);
        if (x < minX || y < minY || y > maxY) break;
      }

      branches.push({ id, pts, depth });
      const end = pts[pts.length - 1];
      if (end) {
        if (depth <= 1 && pts.length > 14) {
          const pearl = id % 3 === 0 ? 9 : id % 3 === 1 ? 8 : 6;
          const rim = pearl === 9 ? 5 : 4;
          drawCupule(end[0], end[1], a, pearl, rim);
        } else {
          drawSporangia(end[0], end[1], a, id % 2 === 0 ? 5 : 6);
        }
      }
      if (pts.length > 12 && (depth === 0 || pulses.length < 5)) {
        pulses.push({
          pts,
          colorIdx: depth === 0 ? 7 : id % 2 === 0 ? 5 : 9,
          speed: 0.16 + r() * 0.08,
          phase: r(),
          reverse: depth > 0 && id % 2 === 1,
        });
      }
    };

    // Two calm root stolons entering the right margin beside Bio (accounting for the 48px edge-bleed buffer)
    growHypha(cols - 1, rows * 0.28, Math.PI + 0.1, Math.round(cols * 0.25), 0, 2, 1.3);
    growHypha(cols - 1, rows * 0.54, Math.PI - 0.16, Math.round(cols * 0.22), 0, 2, 14.7);

    // True biological anastomosis: weave delicate curved cross-fusion filaments between nearby distinct hyphae
    const fusedPairs = new Set<string>();
    let bridgeCount = 0;
    for (let i = 0; i < branches.length && bridgeCount < 7; i++) {
      const b1 = branches[i]!;
      for (let j = i + 1; j < branches.length && bridgeCount < 7; j++) {
        const b2 = branches[j]!;
        const pairKey = `${b1.id}:${b2.id}`;
        if (fusedPairs.has(pairKey)) continue;

        let best: { p1: [number, number]; p2: [number, number]; d: number } | null = null;
        for (let a = 6; a < b1.pts.length - 4; a += 5) {
          const p1 = b1.pts[a]!;
          for (let b = 6; b < b2.pts.length - 4; b += 5) {
            const p2 = b2.pts[b]!;
            const d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
            if (d >= 8 && d <= 20 && (!best || d < best.d)) {
              best = { p1, p2, d };
            }
          }
        }

        if (best) {
          fusedPairs.add(pairKey);
          bridgeCount++;
          const [x0, y0] = best.p1;
          const [x2, y2] = best.p2;
          const mx = (x0 + x2) * 0.5;
          const my = (y0 + y2) * 0.5;
          const sag = (bridgeCount % 2 === 0 ? 1 : -1) * Math.min(4, best.d * 0.22);
          const nx = -(y2 - y0) / (best.d || 1);
          const ny = (x2 - x0) / (best.d || 1);
          const x1 = mx + nx * sag;
          const y1 = my + ny * sag;
          const bridgePts: [number, number][] = [];
          const steps = Math.max(8, Math.round(best.d * 1.3));
          for (let s = 0; s <= steps; s++) {
            const u = s / steps;
            const mu = 1 - u;
            const bx = mu * mu * x0 + 2 * mu * u * x1 + u * u * x2;
            const by = mu * mu * y0 + 2 * mu * u * y1 + u * u * y2;
            bridgePts.push([bx, by]);
            if (s === 0 || s === steps) {
              // Synaptic fusion node bead
              put(bx, by, 4);
            } else if (s % 2 === 0 || best.d < 14) {
              put(bx, by, 3);
            }
          }
          if (bridgeCount <= 2) {
            pulses.push({
              pts: bridgePts,
              colorIdx: 5,
              speed: 0.28 + r() * 0.1,
              phase: r(),
            });
          }
        }
      }
    }
  }

  const glowAlpha = dark ? 0.72 : 0.5;
  const organHalos = glows.map((g) => haloSprite(PALETTE[g.c]!, 6, dark ? 0.6 : 0.42));
  const moteHalos = motes.map((m) => haloSprite(PALETTE[m.colorIdx]!, 2, dark ? 0.7 : 0.5));
  const lightPts = glows.flatMap((g) => [
    (Math.round(g.x) + 0.5) * px,
    (Math.round(g.y) + 0.5) * px,
    packHex(PALETTE[g.c]!),
  ]);

  const blit = (t: number) => {
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < glows.length; i++) {
      const g = glows[i]!;
      ctx.globalAlpha = glowAlpha * (0.78 + 0.22 * Math.sin(t * 0.9 + i * 1.7));
      drawHalo(ctx, organHalos[i]!, g.x, g.y, px);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(buffer, 0, 0, cols * px, rows * px);

    // Live cytoplasmic / neural signal packets streaming along grown stolon/hyphal paths
    for (const pulse of pulses) {
      const len = pulse.pts.length;
      if (len < 2) continue;
      let u = (t * pulse.speed + pulse.phase) % 1;
      if (pulse.reverse) u = 1 - u;
      const idx = Math.min(len - 1, Math.floor(u * len));
      const [gx, gy] = pulse.pts[idx]!;
      const ix = Math.round(gx);
      const iy = Math.round(gy);
      if (ix >= 0 && iy >= 1 && ix < cols && iy < rows - 1) {
        ctx.fillStyle = PALETTE[pulse.colorIdx]!;
        ctx.fillRect(ix * px, iy * px, px, px);
      }
    }

    for (let i = 0; i < motes.length; i++) {
      const mote = motes[i]!;
      const mx = Math.round(mote.x + Math.sin(t * mote.speed + mote.phase) * mote.ampX);
      const my = Math.round(mote.y + Math.cos(t * mote.speed * 0.85 + mote.phase) * mote.ampY);
      if (mx < 1 || my < 1 || mx >= cols - 1 || my >= rows - 1) continue;
      ctx.globalAlpha = glowAlpha * 0.6;
      drawHalo(ctx, moteHalos[i]!, mx, my, px);
      ctx.globalAlpha = 1;
      ctx.fillStyle = PALETTE[mote.colorIdx]!;
      ctx.fillRect(mx * px, my * px, px, px);
    }
  };

  blit(0);
  return {
    lights: () => lightPts,
    frame(t) {
      blit(t);
    },
  };
}

// ---- 3. Vermilion Architectural Relief Print (for SPECial piece) ----

function mountSpecial({ ctx, w, h, seed }: Env): LiveInstance | undefined {
  const r = rng(`special:${seed}`);
  const RED = '#df3524';
  const RED_DEEP = '#a71f13';
  const CREAM = '#eee9dc';

  // Monumental vermilion-red Swiss geometric relief: layered registration plates,
  // Bayer-dithered tonal contours, and a subtle drifting vernier alignment hairline.
  const bg = document.createElement('canvas');
  bg.width = Math.ceil(w);
  bg.height = Math.ceil(h);
  const g = bg.getContext('2d');
  if (!g) return undefined;

  // 1. Bold vermilion field
  g.fillStyle = RED;
  g.fillRect(0, 0, w, h);

  // 2. Bayer-dithered geometric relief & nested SPECial concentric frame architecture
  const px = 3;
  const cols = Math.ceil(w / px);
  const rows = Math.ceil(h / px);
  const bayer = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];

  // Rasterise the canonical SPECial 3x3 mark at high scale into the center-left relief
  const mark = markByName('special') ?? markByName('theor')!;
  const GRID = 21;
  const markBits = rasteriseGlyph(mark, GRID);
  const markSpan = Math.min(cols, rows) * 0.62;
  const markOffX = cols * 0.48 - markSpan * 0.5;
  const markOffY = rows * 0.52 - markSpan * 0.5;

  const cx = cols * 0.52;
  const cy = rows * 0.5;
  const maxR = Math.hypot(cols * 0.6, rows * 0.6);

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const thresh = (bayer[row & 3]![col & 3]! + 0.5) / 16;

      // Concentric architectural wave contours + diagonal engraving gradient
      const dx = (col - cx) * 0.85;
      const dy = (row - cy) * 1.1;
      const dist = Math.hypot(dx, dy);
      const ring = Math.sin(dist * 0.42) * 0.5 + 0.5;
      const vignette = clamp(dist / maxR, 0, 1);

      // Deep ink halftone shading along outer sweep & rhythmic interference bands
      const inkDensity = clamp(vignette * 0.68 + ring * 0.28 - 0.34, 0, 1);
      if (inkDensity > thresh) {
        g.fillStyle = inkDensity > 0.62 ? INK : RED_DEEP;
        g.fillRect(col * px, row * px, px, px);
      }

      // Check monumental offset SPECial mark silhouette (deep-ink shadow + crisp cream relief)
      const mx = Math.floor(((col - markOffX) / markSpan) * GRID);
      const my = Math.floor(((row - markOffY) / markSpan) * GRID);
      const sx = Math.floor(((col - markOffX - 2) / markSpan) * GRID);
      const sy = Math.floor(((row - markOffY - 2) / markSpan) * GRID);
      const inShadow = sx >= 0 && sy >= 0 && sx < GRID && sy < GRID && markBits[sy * GRID + sx] === 1;
      const inMark = mx >= 0 && my >= 0 && mx < GRID && my < GRID && markBits[my * GRID + mx] === 1;

      if (inShadow && !inMark) {
        g.fillStyle = INK;
        g.fillRect(col * px, row * px, px, px);
      }
      if (inMark) {
        // Subtle fine scanline striping inside the cream relief mark so it harmonizes with Cue
        const stripe = row % 2 === 0;
        g.fillStyle = stripe ? CREAM : '#f5f1e6';
        g.fillRect(col * px, row * px, px, px);
      }
    }
  }

  // 3. Crisp architectural registration frame, corner crosshairs & vernier ticks
  const pad = 16;
  g.strokeStyle = INK;
  g.lineWidth = 1.5;
  g.strokeRect(pad + 0.5, pad + 0.5, w - pad * 2 - 1, h - pad * 2 - 1);

  // Inner cream offset registration echo (subtle print-plate misregistration feel)
  g.strokeStyle = 'rgba(238, 233, 220, 0.55)';
  g.lineWidth = 1;
  g.strokeRect(pad + 4.5, pad + 4.5, w - pad * 2 - 9, h - pad * 2 - 9);

  // Top & bottom vernier scale ticks
  g.fillStyle = INK;
  for (let x = pad + 14; x < w - pad - 12; x += 10) {
    const major = (x - pad) % 50 === 4;
    g.fillRect(x, pad + 1, 1.5, major ? 9 : 4);
    g.fillRect(x, h - pad - (major ? 10 : 5), 1.5, major ? 9 : 4);
  }

  // Corner registration circles + crosshairs
  const crossLen = 7;
  const corners: [number, number][] = [
    [pad, pad],
    [w - pad, pad],
    [pad, h - pad],
    [w - pad, h - pad],
  ];
  for (const [rx, ry] of corners) {
    g.strokeStyle = CREAM;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(rx - crossLen, ry);
    g.lineTo(rx + crossLen, ry);
    g.moveTo(rx, ry - crossLen);
    g.lineTo(rx, ry + crossLen);
    g.stroke();
  }

  // Subtle tactile print grain
  g.fillStyle = 'rgba(20, 20, 20, 0.08)';
  for (let k = 0; k < 180; k++) {
    g.fillRect(Math.floor(r() * w), Math.floor(r() * h), 2, 2);
  }

  // Subtle living alignment scanline + registration echo breathing calmly over the plate
  const draw = (t: number) => {
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(bg, 0, 0, w, h);

    // Slow horizontal registration reticle gliding across the vernier band
    const span = w - pad * 2 - 24;
    const scanX = pad + 12 + ((Math.sin(t * 0.55) * 0.5 + 0.5) * span);
    ctx.fillStyle = LIME;
    ctx.fillRect(Math.round(scanX), pad + 1, 3, 10);
    ctx.fillRect(Math.round(scanX), h - pad - 11, 3, 10);
    ctx.fillStyle = 'rgba(201, 240, 58, 0.22)';
    ctx.fillRect(Math.round(scanX) + 1, pad + 11, 1, h - pad * 2 - 22);
  };

  draw(0);
  let tick = 0;
  return {
    frame(t) {
      if (tick++ % 2 === 0) draw(t);
    },
  };
}

// ---- 4. Recessed Living ASCII Wind-Grass Rift (for Schedule piece — low-CPU, clean edge) ----

function mountGrass({ ctx, w, h, seed, canvas }: Env): LiveInstance | undefined {
  // Render at crisp 1x logical pixels onto an offscreen canvas (4x less pixel fill on Retina!)
  const bw = Math.ceil(w);
  const bh = Math.ceil(h);
  const off = document.createElement('canvas');
  off.width = bw;
  off.height = bh;
  const octx = off.getContext('2d');
  if (!octx) return undefined;

  const maskCell = 6;
  const cell = 8;
  const fontPx = 12;
  const margin = 4;
  const visCols = Math.ceil(bw / cell) + 1;
  const visRows = Math.ceil(bh / cell) + 1;
  const cols = visCols + margin * 2;
  const rows = visRows + margin * 2;
  const hill = noise(`b:${seed}:hill`);
  const wind = noise(`b:${seed}:wind`);

  const maskCols = Math.ceil(bw / maskCell);
  const maskRows = Math.ceil(bh / maskCell);
  const maskNoise = noise(`patch:${seed}`);
  const hole = new Uint8Array(maskCols * maskRows);

  const mask = document.createElement('canvas');
  mask.width = maskCols;
  mask.height = maskRows;
  const mctx = mask.getContext('2d');
  if (!mctx) return undefined;

  for (let y = 0; y < maskRows; y++) {
    for (let x = 0; x < maskCols; x++) {
      const nx = (x / maskCols - 0.5) / 0.5;
      const ny = (y / maskRows - 0.5) / 0.5;
      const edge = fbm(maskNoise, x * 0.07, y * 0.07, 3);
      if (Math.hypot(nx, ny) + (0.5 - edge) * 1.1 < 0.86) {
        hole[y * maskCols + x] = 1;
        mctx.fillRect(x, y, 1, 1);
      }
    }
  }

  const isHole = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < maskCols && y < maskRows && hole[y * maskCols + x] === 1;

  // Clean recessed cavity shadow ONLY (dark forest overhang shadow — zero gray/light border pixels!)
  const shadow = document.createElement('canvas');
  shadow.width = maskCols;
  shadow.height = maskRows;
  const sctx = shadow.getContext('2d');
  if (!sctx) return undefined;

  for (let y = 0; y < maskRows; y++) {
    for (let x = 0; x < maskCols; x++) {
      if (!isHole(x, y)) continue;
      let alpha = 0;
      if (!isHole(x - 1, y) || !isHole(x, y - 1) || !isHole(x - 1, y - 1)) {
        alpha = 0.62;
      } else if (!isHole(x - 2, y - 1) || !isHole(x - 1, y - 2) || !isHole(x - 2, y - 2)) {
        alpha = 0.38;
      } else if (!isHole(x - 3, y - 2) || !isHole(x - 2, y - 3) || !isHole(x - 3, y - 3)) {
        alpha = 0.18;
      } else if (!isHole(x - 4, y - 3) || !isHole(x - 3, y - 4)) {
        alpha = 0.08;
      }
      if (alpha > 0) {
        sctx.fillStyle = `rgba(3, 10, 5, ${alpha})`;
        sctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Pre-bake dark recessed floor backdrop once (no per-frame gradient allocations)
  const floor = document.createElement('canvas');
  floor.width = bw;
  floor.height = bh;
  const fctx = floor.getContext('2d');
  if (!fctx) return undefined;
  const rad = fctx.createRadialGradient(bw * 0.52, bh * 0.52, 16, bw * 0.5, bh * 0.5, Math.max(bw, bh) * 0.56);
  rad.addColorStop(0, '#16361e');
  rad.addColorStop(0.62, DEEP);
  rad.addColorStop(1, '#08170c');
  fctx.fillStyle = rad;
  fctx.fillRect(0, 0, bw, bh);

  // Dilated mask check so we ONLY simulate & draw blades that can ever enter the visible hole
  const height = (x: number, y: number) => fbm(hill, x * 0.0042, y * 0.0085, 4);
  const padMask = Math.ceil((margin * cell) / maskCell) + 1;
  const nearHole = (wx: number, wy: number): boolean => {
    const mx = Math.round(wx / maskCell);
    const my = Math.round(wy / maskCell);
    for (let dy = -padMask; dy <= padMask; dy += 2) {
      for (let dx = -padMask; dx <= padMask; dx += 2) {
        if (isHole(mx + dx, my + dy)) return true;
      }
    }
    return false;
  };

  interface BladeCell {
    wx: number;
    wy: number;
    jx: number;
    jy: number;
    base: number;
    depthMul: number;
  }
  const blades: BladeCell[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const wx = (col - margin) * cell;
      const wy = (row - margin) * cell;
      if (!nearHole(wx, wy)) continue;
      const here = height(wx, wy);
      const slope = here - height(wx - 16, wy - 20);
      const fine = fbm(hill, wx * 0.05 + 40, wy * 0.05, 2) - 0.5;
      const b = clamp(0.47 + slope * 4.4 + (here - 0.5) * 0.9 + fine * 0.24);
      blades.push({
        wx,
        wy,
        jx: (hill(wx * 1.7, wy * 1.3) - 0.5) * cell * 1.4,
        jy: (hill(wx * 1.1 + 9, wy * 1.9) - 0.5) * cell * 1.4,
        base: b,
        // Two depth planes inside the hole: deeper undergrowth (1.0) vs closer sunlit tips (0.62)
        depthMul: b > 0.53 ? 0.62 : 1.0,
      });
    }
  }

  // 1x sprite atlas (much lighter than 2x Retina atlas)
  const sprite = Math.ceil(fontPx * 1.55);
  const halfSprite = sprite * 0.5;
  const atlas = document.createElement('canvas');
  atlas.width = sprite * GRASS_CHARS.length;
  atlas.height = sprite * GRASS_RAMP.length;
  const actx = atlas.getContext('2d');
  if (!actx) return undefined;
  actx.font = `${fontPx}px "Departure Mono", monospace`;
  actx.textAlign = 'center';
  actx.textBaseline = 'middle';
  GRASS_RAMP.forEach((color, ci) => {
    actx.fillStyle = color;
    GRASS_CHARS.forEach((ch, chi) => {
      actx.fillText(ch, (chi + 0.5) * sprite, (ci + 0.5) * sprite);
    });
  });

  let camX = 0;
  let camY = 0;
  const maxShift = (margin - 1) * cell;

  const draw = (t: number, pointer: Pointer | null) => {
    const rect = canvas.getBoundingClientRect();
    const vh = Math.max(1, window.innerHeight);
    const vw = Math.max(1, window.innerWidth);
    const scrollNorm = clamp((rect.top + rect.height * 0.5 - vh * 0.5) / vh, -1, 1);
    const ptrValid = pointer && pointer.x > -5000;
    const ptrNormX = ptrValid ? clamp((rect.left + pointer.x) / vw - 0.5, -0.5, 0.5) : 0;
    const ptrNormY = ptrValid ? clamp((rect.top + pointer.y) / vh - 0.5, -0.5, 0.5) : 0;

    const targetX = clamp(-ptrNormX * 28, -maxShift, maxShift);
    const targetY = clamp(scrollNorm * 26 - ptrNormY * 22, -maxShift, maxShift);
    camX += (targetX - camX) * 0.24;
    camY += (targetY - camY) * 0.24;

    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.drawImage(floor, 0, 0);

    const reach = 105;
    const reach2 = reach * reach;
    const stretch = 1.48;
    const charLen = GRASS_CHARS.length;
    const rampLen = GRASS_RAMP.length;

    for (let idx = 0; idx < blades.length; idx++) {
      const b = blades[idx]!;
      const sx = b.wx + camX * b.depthMul + b.jx;
      const sy = b.wy + camY * b.depthMul + b.jy;
      if (sx < -cell || sy < -cell || sx > bw + cell || sy > bh + cell) continue;

      const gust = wind(b.wx * 0.0038 + t * 0.22, b.wy * 0.007 - t * 0.04);
      let angle = 0.38 + (gust - 0.5) * 1.45;
      let light = b.base + (gust - 0.5) * 0.24;

      if (ptrValid) {
        const dx = sx - pointer.x;
        const dy = sy - pointer.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < reach2) {
          const f = 1 - Math.sqrt(d2) / reach;
          angle += f * 1.25 * (dx >= 0 ? 1 : -1);
          light += f * 0.24;
        }
      }

      light = light < 0 ? 0 : light > 0.999 ? 0.999 : light;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      octx.setTransform(cos, sin, -sin * stretch, cos * stretch, sx, sy);
      octx.drawImage(
        atlas,
        ((light * charLen) | 0) * sprite,
        ((light * rampLen) | 0) * sprite,
        sprite,
        sprite,
        -halfSprite,
        -halfSprite,
        sprite,
        sprite,
      );
    }

    // Cast subtle top-left inner shadow over moving grass + clip cleanly to raw jagged aperture
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.imageSmoothingEnabled = false;
    octx.drawImage(shadow, 0, 0, bw, bh);
    octx.globalCompositeOperation = 'destination-in';
    octx.drawImage(mask, 0, 0, bw, bh);
    octx.globalCompositeOperation = 'source-over';

    // Single fast blit onto display canvas
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, w, h);
  };

  draw(0, null);
  let tick = 0;
  return {
    frame(t, pointer) {
      if (tick++ % 2 === 0) draw(t, pointer);
    },
  };
}

// ---- 5. Ribbed seed-pod line engraving (for Cue piece) ----

function mountEngrave({ ctx, w, h }: Env, ink = INK, field = ORANGE): LiveInstance | undefined {
  const [ir, ig, ib] = rgb(ink);
  const [fr, fg, fb] = rgb(field);
  const W = Math.ceil(w);
  const H = Math.ceil(h);
  const buffer = document.createElement('canvas');
  buffer.width = W;
  buffer.height = H;
  const bctx = buffer.getContext('2d');
  if (!bctx) return undefined;
  const image = bctx.createImageData(W, H);
  const R = Math.min(W * 0.4, H * 0.34);
  const cx = W * 0.52;
  const cy = H * 0.44;
  const spacing = 4;
  const light = [-0.55, -0.62, 0.56] as const;
  let tick = 0;

  const draw = (t: number) => {
    const d = image.data;
    const spin = t * 0.22;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const ex = (x - cx) / R;
        const ey = (y - cy) / (R * 1.22);
        const d2 = ex * ex + ey * ey;
        let dark: number;
        let v = y;
        if (d2 < 1) {
          const z = Math.sqrt(1 - d2);
          const lon = Math.atan2(ex, z) + spin;
          const rib = Math.sin(lon * 9);
          const k = 0.55 * rib * Math.sqrt(1 - ey * ey);
          const nx = ex + Math.cos(lon) * k;
          const nz = z - Math.sin(lon) * k;
          const len = Math.hypot(nx, ey, nz);
          const lit = (nx * light[0] + ey * light[1] + nz * light[2]) / len;
          dark = clamp(1 - (lit * 0.9 + 0.25)) * (0.55 + 0.45 * z) + (1 - z) * 0.35;
          v = y + z * R * 0.34;
        } else {
          const sx = (x - cx) / (R * 1.15);
          const sy = (y - (cy + R * 1.3)) / (R * 0.2);
          dark = sx * sx + sy * sy < 1 ? 0.62 * (1 - sx * sx - sy * sy) + 0.12 : 0.06;
        }
        const along = Math.abs(((v / spacing) % 1) - 0.5) * spacing;
        const on = along < (clamp(dark) * spacing * 0.92 + 0.3) / 2;
        const i = (y * W + x) * 4;
        d[i] = on ? ir : fr;
        d[i + 1] = on ? ig : fg;
        d[i + 2] = on ? ib : fb;
        d[i + 3] = 255;
      }
    }
    bctx.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buffer, 0, 0, w, h);
  };

  draw(0);
  return {
    frame(t) {
      if (tick++ % 3 === 0) draw(t);
    },
  };
}

// ---- 6. Three-ink Bayer-dithered specimen photograph with instrument reticle (for Graph piece) ----

function mountSpecimen({ ctx, w, h, canvas }: Env): LiveInstance | undefined {
  const data = canvas.dataset;
  const inks = [rgb(data.color || INK), rgb(data.mid || COBALT), rgb(data.field || PAPER)];
  const accent = rgb(data.accent || LIME);
  const px = 2;
  const cols = Math.ceil(w / px);
  const rows = Math.ceil(h / px);
  const [fx = 0.55, fy = 0.3] = (data.focus || '').split(',').filter(Boolean).map(Number);

  const base = document.createElement('canvas');
  const lit = document.createElement('canvas');
  base.width = lit.width = cols;
  base.height = lit.height = rows;
  const baseCtx = base.getContext('2d');
  const litCtx = lit.getContext('2d');
  if (!baseCtx || !litCtx) return undefined;

  let ready = false;
  let scan = rows * 0.32;

  const annotate = () => {
    const tx = w * Number(data.tx || 0.5);
    const ty = h * Number(data.ty || 0.24);
    ctx.save();
    ctx.strokeStyle = PAPER;
    ctx.fillStyle = PAPER;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(tx, ty, 20, 0, Math.PI * 2);
    ctx.moveTo(tx - 30, ty);
    ctx.lineTo(tx - 10, ty);
    ctx.moveTo(tx + 10, ty);
    ctx.lineTo(tx + 30, ty);
    ctx.moveTo(tx, ty - 30);
    ctx.lineTo(tx, ty - 10);
    ctx.moveTo(tx, ty + 10);
    ctx.lineTo(tx, ty + 30);
    ctx.moveTo(tx + 14, ty + 14);
    ctx.lineTo(tx + 40, ty + 40);
    ctx.lineTo(tx + 56, ty + 40);
    ctx.stroke();

    ctx.font = '11px "Departure Mono", monospace';
    const text = (data.label || 'FIG. 2 · FIDDLEHEAD, UNFURLING').toUpperCase();
    const lw = ctx.measureText(text).width + 14;
    const lx = Math.max(8, Math.min(w - lw - 14, tx + 56));
    const ly = Math.min(h - 46, ty + 30);
    ctx.fillStyle = INK;
    ctx.fillRect(lx + 3, ly + 3, lw, 21);
    ctx.fillStyle = PAPER;
    ctx.fillRect(lx, ly, lw, 21);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(lx, ly, lw, 21);
    ctx.fillStyle = INK;
    ctx.fillText(text, lx + 7, ly + 14.5);

    ctx.fillStyle = PAPER;
    ctx.fillRect(14, h - 20, 56, 3);
    ctx.fillRect(14, h - 26, 2, 9);
    ctx.fillRect(68, h - 26, 2, 9);
    ctx.fillText((data.scale || '20 MM').toUpperCase(), 78, h - 15);
    for (const [x, y, sx, sy] of [
      [8, 8, 1, 1],
      [w - 8, 8, -1, 1],
      [8, h - 8, 1, -1],
      [w - 8, h - 8, -1, -1],
    ] as const) {
      ctx.fillRect(x, y, 14 * sx, 2 * sy);
      ctx.fillRect(x, y, 2 * sx, 14 * sy);
    }
    ctx.restore();
  };

  const draw = () => {
    if (!ready) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(base, 0, 0, cols * px, rows * px);
    const band = Math.max(6, Math.floor(rows * 0.07));
    const top = Math.floor(scan % (rows + band)) - band;
    if (top + band > 0) {
      const y0 = Math.max(0, top);
      ctx.drawImage(
        lit,
        0,
        y0,
        cols,
        top + band - y0,
        0,
        y0 * px,
        cols * px,
        (top + band - y0) * px,
      );
    }
    annotate();
  };

  const img = new Image();
  img.onload = () => {
    const probe = document.createElement('canvas');
    probe.width = cols;
    probe.height = rows;
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    if (!pctx) return;
    const scale = Math.max(cols / img.width, rows / img.height);
    pctx.drawImage(
      img,
      (cols - img.width * scale) * fx,
      (rows - img.height * scale) * fy,
      img.width * scale,
      img.height * scale,
    );
    const src = pctx.getImageData(0, 0, cols, rows).data;
    const outBase = baseCtx.createImageData(cols, rows);
    const outLit = litCtx.createImageData(cols, rows);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4;
        const lum = (0.3 * src[i]! + 0.59 * src[i + 1]! + 0.11 * src[i + 2]!) / 255;
        const v = clamp((lum - 0.5) * 1.5 + 0.55) * 2;
        const level = Math.floor(v);
        const pick = Math.min(
          2,
          v - level > (BAYER[(y & 7) * 8 + (x & 7)]! + 0.5) / 64 ? level + 1 : level,
        );
        const plain = inks[pick]!;
        const marked = pick === 2 ? inks[2]! : pick === 1 ? accent : inks[0]!;
        outBase.data[i] = plain[0];
        outBase.data[i + 1] = plain[1];
        outBase.data[i + 2] = plain[2];
        outBase.data[i + 3] = 255;
        outLit.data[i] = marked[0];
        outLit.data[i + 1] = marked[1];
        outLit.data[i + 2] = marked[2];
        outLit.data[i + 3] = 255;
      }
    }
    baseCtx.putImageData(outBase, 0, 0);
    litCtx.putImageData(outLit, 0, 0);
    ready = true;
    draw();
  };
  // The photo is only sampled down to cols x rows, so a small greyscale AVIF
  // (WebP fallback) is plenty. Fetch it only when the piece nears the viewport.
  const srcBase = (data.src || '/images/fern-specimen').replace(/\.(jpe?g|png|webp|avif)$/, '');
  const load = () => {
    img.onerror = () => {
      img.onerror = null;
      img.src = `${srcBase}.webp`;
    };
    img.src = `${srcBase}.avif`;
  };
  const near = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      near.disconnect();
      load();
    },
    { rootMargin: '600px 0px' },
  );
  near.observe(canvas);

  return {
    frame() {
      scan += 1.1;
      draw();
    },
  };
}

// ---- 7. Recomputing lattice glyph mosaic (for Posthaste piece) ----

function rasteriseGlyph(glyph: Glyph, grid = 15): Uint8Array {
  const scale = 6;
  const size = grid * scale;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const out = new Uint8Array(grid * grid);
  if (!ctx) return out;
  const pad = 0.18;
  const at = (p: readonly [number, number]): [number, number] => [
    size * (pad + (p[0] / 2) * (1 - 2 * pad)),
    size * (pad + (p[1] / 2) * (1 - 2 * pad)),
  ];
  const K = 0.5523;
  ctx.strokeStyle = '#000';
  ctx.fillStyle = '#000';
  ctx.lineWidth = size * 0.13;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  glyph.segs.forEach((seg) => {
    const a = at(seg.a);
    const b = at(seg.b);
    ctx.moveTo(a[0], a[1]);
    if (seg.arc) {
      const corner: [number, number] = seg.flip ? [b[0], a[1]] : [a[0], b[1]];
      ctx.bezierCurveTo(
        a[0] + (corner[0] - a[0]) * K,
        a[1] + (corner[1] - a[1]) * K,
        b[0] + (corner[0] - b[0]) * K,
        b[1] + (corner[1] - b[1]) * K,
        b[0],
        b[1],
      );
    } else {
      ctx.lineTo(b[0], b[1]);
    }
  });
  ctx.stroke();
  if (glyph.dot) {
    const [dx, dy] = at(glyph.dot);
    ctx.fillRect(dx - ctx.lineWidth / 2, dy - ctx.lineWidth / 2, ctx.lineWidth, ctx.lineWidth);
  }
  const pixels = ctx.getImageData(0, 0, size, size).data;
  for (let gy = 0; gy < grid; gy++) {
    for (let gx = 0; gx < grid; gx++) {
      let sum = 0;
      for (let py = 0; py < scale; py++) {
        for (let px = 0; px < scale; px++) {
          sum += pixels[((gy * scale + py) * size + gx * scale + px) * 4 + 3]!;
        }
      }
      out[gy * grid + gx] = sum / (255 * scale * scale) > 0.25 ? 1 : 0;
    }
  }
  return out;
}

function drawMiniLatticeGlyph(
  ctx: CanvasRenderingContext2D,
  seed: string,
  size: number,
  color: string,
) {
  const r = rng(seed);
  const pad = size * 0.18;
  const step = (size - pad * 2) / 2;
  const pt = (x: number, y: number): [number, number] => [pad + x * step, pad + y * step];
  let cx = Math.floor(r() * 3);
  let cy = Math.floor(r() * 3);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.2, size * 0.13);
  ctx.lineCap = 'square';
  ctx.beginPath();
  const [sx, sy] = pt(cx, cy);
  ctx.moveTo(sx, sy);
  const segs = 3 + Math.floor(r() * 2);
  for (let i = 0; i < segs; i++) {
    const nx = Math.floor(r() * 3);
    const ny = Math.floor(r() * 3);
    if (nx === cx && ny === cy) continue;
    const [ex, ey] = pt(nx, ny);
    ctx.lineTo(ex, ey);
    cx = nx;
    cy = ny;
  }
  ctx.stroke();
  if (r() < 0.55) {
    const [dx, dy] = pt(Math.floor(r() * 3), Math.floor(r() * 3));
    const s = Math.max(1.4, size * 0.16);
    ctx.fillRect(dx - s / 2, dy - s / 2, s, s);
  }
}

function mountMosaic({ ctx, w, h, seed, dpr, canvas }: Env): LiveInstance | undefined {
  const tile = 15;
  const cols = Math.ceil(w / tile);
  const rows = Math.ceil(h / tile);
  const ink = PAPER;
  const faint = '#4057ff';
  const field = COBALT;
  const r = rng(`mosaic:${seed}`);

  const letters = 36;
  const size = Math.round(13 * dpr);
  const sprites = [ink, faint].map((color) =>
    Array.from({ length: letters }, (_, i) => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const sctx = c.getContext('2d');
      if (sctx) drawMiniLatticeGlyph(sctx, `mosaic-${seed}-${i}`, size, color);
      return c;
    }),
  );

  const glyphName = canvas.dataset.mark || 'posthaste';
  const glyph = markByName(glyphName) ?? markByName('theor')!;
  const GRID = 15;
  const big = rasteriseGlyph(glyph, GRID);

  const mask = new Uint8Array(cols * rows);
  const letter = new Uint8Array(cols * rows);
  const span = Math.min(cols, rows) * 0.88;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const gx = Math.floor(((col - (cols - span) / 2) / span) * GRID);
      const gy = Math.floor(((row - (rows - span) / 2) / span) * GRID);
      mask[row * cols + col] =
        gx >= 0 && gy >= 0 && gx < GRID && gy < GRID && big[gy * GRID + gx] === 1 ? 1 : 0;
      letter[row * cols + col] = Math.floor(r() * letters);
    }
  }

  const draw = () => {
    ctx.fillStyle = field;
    ctx.fillRect(0, 0, w, h);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const i = row * cols + col;
        const sprite = sprites[mask[i] ? 0 : 1]![letter[i]!]!;
        ctx.drawImage(sprite, col * tile + 1, row * tile + 1, 13, 13);
      }
    }
  };
  draw();

  let tick = 0;
  return {
    frame(t) {
      if (tick++ % 2) return;
      const front = (t * 6) % (cols + rows);
      for (let row = 0; row < rows; row++) {
        const col = Math.floor(front - row);
        if (col < 0 || col >= cols) continue;
        const i = row * cols + col;
        letter[i] = hash(`${i}:${Math.floor(t)}`) % letters;
      }
      draw();
    },
  };
}

// ---- 8. Signal Orbit multi-agent coordination plate (for Relay piece & /relay page) ----

function mountRelay({ ctx, w, h, seed }: Env): LiveInstance | undefined {
  const r = rng(`relay:${seed}`);
  const MAGENTA = '#c41e68';
  const PLUM = '#700f3c';
  const OBSIDIAN = '#141114';
  const CREAM = '#eee9dc';

  const bg = document.createElement('canvas');
  bg.width = Math.ceil(w);
  bg.height = Math.ceil(h);
  const g = bg.getContext('2d');
  if (!g) return undefined;

  // 1. Deep obsidian-ink + Bayer-dithered Signal Magenta orbital field
  g.fillStyle = OBSIDIAN;
  g.fillRect(0, 0, w, h);

  const px = 3;
  const cols = Math.ceil(w / px);
  const rows = Math.ceil(h / px);
  const bayer = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];

  const cx = w * 0.5;
  const cy = h * 0.5;
  const rx = Math.min(w * 0.36, 175);
  const ry = Math.min(h * 0.35, 110);

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * px + 1.5;
      const y = row * px + 1.5;
      const dist = Math.hypot((x - cx) / (rx * 1.3), (y - cy) / (ry * 1.35));
      const wave = Math.sin(dist * 7.5) * 0.5 + 0.5;
      const glow = clamp(0.95 - dist * 0.62, 0, 1);
      const density = clamp(glow * 0.72 + wave * 0.22 - 0.16, 0, 1);
      const thresh = (bayer[row & 3]![col & 3]! + 0.5) / 16;
      if (density > thresh) {
        g.fillStyle = density > 0.54 ? MAGENTA : PLUM;
        g.fillRect(col * px, row * px, px, px);
      }
    }
  }

  // 2. Subtle coordinate crosshairs & orbital rings
  g.strokeStyle = 'rgba(238, 233, 220, 0.2)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(14, cy + 0.5);
  g.lineTo(w - 14, cy + 0.5);
  g.moveTo(cx + 0.5, 14);
  g.lineTo(cx + 0.5, h - 14);
  g.stroke();

  g.strokeStyle = 'rgba(238, 233, 220, 0.38)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  g.stroke();

  g.strokeStyle = 'rgba(201, 240, 58, 0.32)';
  g.setLineDash([4, 6]);
  g.beginPath();
  g.ellipse(cx, cy, rx * 0.62, ry * 0.62, 0, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);

  // 3. Six peer harnesses around the orbit connected to the central Signal Orbit hub
  const peerAngles = [-2.55, -1.57, -0.58, 0.42, 1.57, 2.52];
  const peerNames = ['CLAUDE', 'PASEO', 'CODEX', 'T3 CODE', 'PI', 'AGY'];
  const peers = peerAngles.map((a, i) => ({
    x: cx + Math.cos(a) * rx,
    y: cy + Math.sin(a) * ry,
    a,
    name: peerNames[i]!,
    speed: 0.34 + (i % 3) * 0.1,
    phase: i * 0.19 + r() * 0.08,
    inbound: i % 2 === 0,
  }));

  // Draw clean radial bus lines from each peer to the central hub
  for (const p of peers) {
    g.strokeStyle = 'rgba(238, 233, 220, 0.48)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(p.x, p.y);
    g.stroke();
  }

  // Central hub monument (Signal Orbit disc + crisp cream center)
  g.fillStyle = OBSIDIAN;
  g.beginPath();
  g.arc(cx, cy, 24, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = CREAM;
  g.lineWidth = 2;
  g.stroke();

  // Draw Signal Orbit arcs inside hub
  g.strokeStyle = MAGENTA;
  g.lineWidth = 3;
  g.beginPath();
  g.arc(cx, cy, 13, -Math.PI * 0.72, Math.PI * 0.08);
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, 13, Math.PI * 0.28, Math.PI * 1.08);
  g.stroke();
  g.fillStyle = LIME;
  g.fillRect(cx - 3, cy - 3, 6, 6);

  // Peer node plates + pixel labels (only show labels when canvas is wide enough)
  const showLabels = w >= 340;
  g.font = '9px "Departure Mono", monospace';
  g.textBaseline = 'middle';
  for (const p of peers) {
    g.fillStyle = OBSIDIAN;
    g.fillRect(Math.round(p.x) - 6, Math.round(p.y) - 6, 12, 12);
    g.strokeStyle = CREAM;
    g.lineWidth = 1.5;
    g.strokeRect(Math.round(p.x) - 5.5, Math.round(p.y) - 5.5, 11, 11);
    g.fillStyle = MAGENTA;
    g.fillRect(Math.round(p.x) - 2, Math.round(p.y) - 2, 4, 4);

    if (showLabels) {
      const nearVertical = Math.abs(p.x - cx) < 18;
      if (nearVertical) {
        g.textAlign = 'center';
        g.fillStyle = CREAM;
        g.fillText(p.name, p.x, p.y + (p.y < cy ? -14 : 15));
      } else {
        const rightSide = p.x > cx;
        g.textAlign = rightSide ? 'left' : 'right';
        const lx = p.x + (rightSide ? 11 : -11);
        g.fillStyle = CREAM;
        g.fillText(p.name, lx, p.y);
      }
    }
  }
  g.textAlign = 'left';

  // Live animated signal packets + subtle wake rings
  const draw = (t: number) => {
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(bg, 0, 0, w, h);

    // Subtle expanding hub wake pulse
    const ringU = (t * 0.45) % 1;
    const ringR = 24 + ringU * 26;
    ctx.strokeStyle = `rgba(201, 240, 58, ${(1 - ringU) * 0.55})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.stroke();

    // Signal packets traveling between peers and hub
    for (const p of peers) {
      let u = (t * p.speed + p.phase) % 1;
      if (p.inbound) u = 1 - u;
      const sx = cx + (p.x - cx) * u;
      const sy = cy + (p.y - cy) * u;
      ctx.fillStyle = p.inbound ? LIME : CREAM;
      ctx.fillRect(Math.round(sx) - 2.5, Math.round(sy) - 2.5, 5, 5);
    }

    // One orbital packet circling the outer perimeter
    const oa = t * 0.65;
    const ox = cx + Math.cos(oa) * rx;
    const oy = cy + Math.sin(oa) * ry;
    ctx.fillStyle = LIME;
    ctx.fillRect(Math.round(ox) - 3, Math.round(oy) - 3, 6, 6);
  };

  draw(0);
  let tick = 0;
  return {
    frame(t) {
      if (tick++ % 2 === 0) draw(t);
    },
  };
}

// ---- 8b. Live Multi-Agent Workflow Plate ("I'm sorry, Dave — let me ask Nora.") ----

function mountRelayWorkflow({ ctx, w, h }: Env): LiveInstance | undefined {
  const MAGENTA = '#c41e68';
  const CRIMSON = '#df3524';
  const PLUM = '#5d0d33';
  const OBSIDIAN = '#141114';
  const CREAM = '#eee9dc';
  const AMBER = '#f0a01e';

  const bg = document.createElement('canvas');
  bg.width = Math.ceil(w);
  bg.height = Math.ceil(h);
  const g = bg.getContext('2d');
  if (!g) return undefined;

  g.fillStyle = OBSIDIAN;
  g.fillRect(0, 0, w, h);

  // Subtle Bayer-dithered crimson/magenta glow around the left HAL optical eye
  const px = 3;
  const cols = Math.ceil(w / px);
  const rows = Math.ceil(h / px);
  const bayer = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];

  const compact = w < 440;
  const eyeX = compact ? w * 0.22 : Math.min(w * 0.22, 128);
  const eyeY = h * 0.45;
  const eyeR = compact ? 36 : Math.min(48, h * 0.2);

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * px + 1.5;
      const y = row * px + 1.5;
      const d = Math.hypot(x - eyeX, y - eyeY) / (eyeR * 2.5);
      const density = clamp(0.88 - d * 0.92, 0, 1);
      if (density > 0.04) {
        const thresh = (bayer[row & 3]![col & 3]! + 0.5) / 16;
        if (density > thresh) {
          g.fillStyle = density > 0.56 ? CRIMSON : density > 0.3 ? MAGENTA : PLUM;
          g.fillRect(col * px, row * px, px, px);
        }
      }
    }
  }

  // Outer HAL bezel housing + concentric glass rings
  g.fillStyle = '#0d0b0d';
  g.beginPath();
  g.arc(eyeX, eyeY, eyeR + 6, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(238, 233, 220, 0.55)';
  g.lineWidth = 2;
  g.stroke();

  g.strokeStyle = CRIMSON;
  g.lineWidth = 2;
  g.beginPath();
  g.arc(eyeX, eyeY, eyeR * 0.72, 0, Math.PI * 2);
  g.stroke();

  g.strokeStyle = 'rgba(238, 233, 220, 0.28)';
  g.lineWidth = 1;
  g.beginPath();
  g.arc(eyeX, eyeY, eyeR * 0.42, 0, Math.PI * 2);
  g.stroke();

  // Top & bottom subtle quote frame
  g.font = '10px "Departure Mono", monospace';
  g.textBaseline = 'middle';
  g.fillStyle = CREAM;
  g.fillText('"I\'M SORRY, DAVE — LET ME ASK NORA."', 16, 20);

  // Right-side 4 horizontal orchestration lanes
  const laneX0 = compact ? w * 0.44 : Math.max(eyeX + eyeR + 36, w * 0.41);
  const laneX1 = w - 22;
  const laneSpan = Math.max(120, laneX1 - laneX0);
  const laneTop = 58;
  const laneGap = Math.min(54, (h - 110) / 3);
  const lanes = [
    { name: 'MILO', role: 'COORD', y: laneTop, col: LIME },
    { name: 'NORA', role: 'PEER', y: laneTop + laneGap, col: MAGENTA },
    { name: 'SOREN', role: 'HANDS', y: laneTop + laneGap * 2, col: '#5c73ff' },
    { name: 'JOB', role: 'BUILD', y: laneTop + laneGap * 3, col: AMBER },
  ];

  // Connect HAL optical eye straight into MILO's lane
  g.strokeStyle = 'rgba(223, 53, 36, 0.65)';
  g.setLineDash([3, 4]);
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(eyeX + eyeR + 6, eyeY);
  g.lineTo(laneX0 - 16, eyeY);
  g.lineTo(laneX0 - 16, lanes[0]!.y);
  g.lineTo(laneX0, lanes[0]!.y);
  g.stroke();
  g.setLineDash([]);

  for (const lane of lanes) {
    // Lane label pill
    g.fillStyle = '#1b161b';
    g.fillRect(laneX0, lane.y - 10, 48, 20);
    g.strokeStyle = lane.col;
    g.lineWidth = 1.5;
    g.strokeRect(laneX0 + 0.5, lane.y - 9.5, 47, 19);
    g.fillStyle = CREAM;
    g.font = '9px "Departure Mono", monospace';
    g.fillText(lane.name, laneX0 + 7, lane.y + 0.5);

    // Track rail
    g.strokeStyle = 'rgba(238, 233, 220, 0.22)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(laneX0 + 54, lane.y + 0.5);
    g.lineTo(laneX1, lane.y + 0.5);
    g.stroke();
  }

  const trackX0 = laneX0 + 58;
  const trackW = Math.max(60, laneX1 - trackX0 - 4);
  const steps = ['01 BUILD', '02 ASK NORA', '03 GROUP CHAT', '04 WAKE'];

  const draw = (t: number) => {
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(bg, 0, 0, w, h);

    // 10-second loop across 4 crisp orchestration beats
    const cycle = (t * 0.1) % 1;
    const beat = Math.min(3, Math.floor(cycle * 4));
    const local = (cycle * 4) % 1;

    // Breathing HAL optical core — flares bright during beat 1 ("ASK NORA")
    const pulse = 0.55 + 0.45 * Math.sin(t * 3.1) + (beat === 1 ? 0.45 : 0);
    const coreR = clamp(7 + pulse * 5, 6, 15);
    ctx.fillStyle = beat === 1 ? '#ff4d2e' : CRIMSON;
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, coreR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd97a';
    ctx.fillRect(Math.round(eyeX) - 2, Math.round(eyeY) - 2, 4, 4);

    // Background JOB build bar grows steadily across beats 0..2 and completes in beat 3!
    const buildProgress = beat < 3 ? clamp(cycle / 0.76, 0.04, 1) : 1;
    const jobY = lanes[3]!.y;
    ctx.fillStyle = beat === 3 ? LIME : AMBER;
    ctx.fillRect(trackX0, jobY - 4, Math.round(trackW * buildProgress), 8);
    ctx.font = '9px "Departure Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = beat === 3 ? LIME : 'rgba(238, 233, 220, 0.75)';
    ctx.fillText(beat === 3 ? 'EXIT 0 ✓' : 'CARGO TEST...', trackX0, jobY + 15);

    const xBuild = trackX0 + trackW * 0.14;
    const xAsk = trackX0 + trackW * 0.42;
    const xGroup = trackX0 + trackW * 0.68;
    const xWake = trackX0 + trackW * 0.92;

    const miloY = lanes[0]!.y;
    const noraY = lanes[1]!.y;
    const sorenY = lanes[2]!.y;

    // Beat 0: MILO kicks off non-blocking job_act -> drops down to JOB track
    const p0 = beat === 0 ? local : 1;
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(xBuild, miloY);
    ctx.lineTo(xBuild, miloY + (jobY - miloY) * p0);
    ctx.stroke();
    ctx.fillStyle = AMBER;
    ctx.fillRect(Math.round(xBuild) - 3, Math.round(miloY + (jobY - miloY) * p0) - 3, 6, 6);

    // Beat 1: Mid-build DM — MILO asks NORA, NORA replies while build keeps running!
    if (beat >= 1) {
      const p1 = beat === 1 ? local : 1;
      const askOut = clamp(p1 * 2, 0, 1);
      const askBack = clamp((p1 - 0.5) * 2, 0, 1);
      ctx.strokeStyle = CRIMSON;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(xAsk - 6, miloY);
      ctx.lineTo(xAsk - 6, miloY + (noraY - miloY) * askOut);
      ctx.stroke();
      ctx.fillStyle = CRIMSON;
      ctx.fillRect(Math.round(xAsk - 6) - 3, Math.round(miloY + (noraY - miloY) * askOut) - 3, 6, 6);

      if (askBack > 0) {
        ctx.strokeStyle = LIME;
        ctx.beginPath();
        ctx.moveTo(xAsk + 6, noraY);
        ctx.lineTo(xAsk + 6, noraY + (miloY - noraY) * askBack);
        ctx.stroke();
        ctx.fillStyle = LIME;
        ctx.fillRect(Math.round(xAsk + 6) - 3, Math.round(noraY + (miloY - noraY) * askBack) - 3, 6, 6);
      }
    }

    // Beat 2: 3-way group thread (to: "nora,soren") fans across all three named peers!
    if (beat >= 2) {
      const p2 = beat === 2 ? local : 1;
      ctx.strokeStyle = MAGENTA;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(xGroup, miloY);
      ctx.lineTo(xGroup, miloY + (sorenY - miloY) * p2);
      ctx.stroke();
      for (const py of [miloY, noraY, sorenY]) {
        if (miloY + (sorenY - miloY) * p2 >= py - 2) {
          ctx.fillStyle = MAGENTA;
          ctx.fillRect(Math.round(xGroup) - 3.5, Math.round(py) - 3.5, 7, 7);
          ctx.fillStyle = CREAM;
          ctx.fillRect(Math.round(xGroup) - 1.5, Math.round(py) - 1.5, 3, 3);
        }
      }
    }

    // Beat 3: Build exits -> bright lime wake signal shoots up to MILO!
    if (beat === 3) {
      const wy = jobY + (miloY - jobY) * local;
      ctx.strokeStyle = LIME;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(xWake, jobY);
      ctx.lineTo(xWake, wy);
      ctx.stroke();
      ctx.fillStyle = LIME;
      ctx.fillRect(Math.round(xWake) - 3.5, Math.round(wy) - 3.5, 7, 7);
    }

    // Bottom step status strip
    const footY = h - 18;
    const stepW = (w - 32) / steps.length;
    ctx.font = '9px "Departure Mono", monospace';
    for (let i = 0; i < steps.length; i++) {
      const sx = 16 + i * stepW;
      const active = i === beat;
      ctx.fillStyle = active ? LIME : 'rgba(238, 233, 220, 0.36)';
      ctx.fillText(steps[i]!, sx, footY);
    }
  };

  draw(0);
  let tick = 0;
  return {
    frame(t) {
      if (tick++ % 2 === 0) draw(t);
    },
  };
}

// ---- 8c. Brain + Hands Cross-Repo Mesh Plate ("Ground control to Major Tom.") ----

function mountRelayMesh({ ctx, w, h }: Env): LiveInstance | undefined {
  const MAGENTA = '#c41e68';
  const PLUM = '#560d30';
  const OBSIDIAN = '#141114';
  const CREAM = '#eee9dc';
  const BLUE = '#5c73ff';

  const bg = document.createElement('canvas');
  bg.width = Math.ceil(w);
  bg.height = Math.ceil(h);
  const g = bg.getContext('2d');
  if (!g) return undefined;

  g.fillStyle = OBSIDIAN;
  g.fillRect(0, 0, w, h);

  // Subtle Bayer-dithered orbital telemetry band across the top-right & lower-left
  const px = 3;
  const cols = Math.ceil(w / px);
  const rows = Math.ceil(h / px);
  const bayer = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];

  const hubX = w * 0.44;
  const hubY = h * 0.53;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * px + 1.5;
      const y = row * px + 1.5;
      const d = Math.hypot((x - hubX) * 0.75, y - hubY) / Math.max(w, h);
      const density = clamp(0.45 - d * 0.85, 0, 1);
      if (density > 0.04) {
        const thresh = (bayer[row & 3]![col & 3]! + 0.5) / 16;
        if (density > thresh) {
          g.fillStyle = density > 0.25 ? MAGENTA : PLUM;
          g.fillRect(col * px, row * px, px, px);
        }
      }
    }
  }

  // Header callout
  g.font = '10px "Departure Mono", monospace';
  g.textBaseline = 'middle';
  g.fillStyle = CREAM;
  g.fillText('"GROUND CONTROL TO MAJOR TOM."', 16, 20);
  g.fillStyle = LIME;
  g.textAlign = 'right';
  g.fillText('TAILNET · MULTI-HOST', w - 16, 20);
  g.textAlign = 'left';

  // Left: DEV-A · MACBOOK (Ground Control)
  const brainX = 16;
  const brainW = Math.min(134, w * 0.25);
  const brainH = 74;
  const brainY = Math.round(hubY - brainH / 2);

  g.fillStyle = '#1b161b';
  g.fillRect(brainX, brainY, brainW, brainH);
  g.strokeStyle = LIME;
  g.lineWidth = 2;
  g.strokeRect(brainX + 1, brainY + 1, brainW - 2, brainH - 2);
  g.fillStyle = LIME;
  g.font = '9px "Departure Mono", monospace';
  g.fillText('DEV-A · MACBOOK', brainX + 9, brainY + 18);
  g.fillStyle = CREAM;
  g.font = '10px "Departure Mono", monospace';
  g.fillText('GROUND-CTRL', brainX + 9, brainY + 37);
  g.fillStyle = 'rgba(238, 233, 220, 0.62)';
  g.font = '9px "Departure Mono", monospace';
  g.fillText('WEB · FRONTEND', brainX + 9, brainY + 56);

  // Center: Shared Tailnet Relay Hub
  const midW = Math.min(98, w * 0.19);
  const midH = 56;
  const midX = Math.round(hubX - midW / 2);
  const midY = Math.round(hubY - midH / 2);

  g.fillStyle = '#1d1018';
  g.fillRect(midX, midY, midW, midH);
  g.strokeStyle = MAGENTA;
  g.lineWidth = 2;
  g.strokeRect(midX + 1, midY + 1, midW - 2, midH - 2);
  g.fillStyle = CREAM;
  g.font = '9px "Departure Mono", monospace';
  g.fillText('RELAY HUB', midX + 9, midY + 20);
  g.fillStyle = MAGENTA;
  g.fillText('TAILNET', midX + 9, midY + 38);

  // Right: Multi-machine & teammate nodes across hosts
  const rightW = Math.min(182, w * 0.35);
  const rightX = w - rightW - 16;
  const cardH = 56;
  const gap = 16;
  const totalH = cardH * 3 + gap * 2;
  const startY = Math.round(hubY - totalH / 2 + 8);

  const workers = [
    { name: 'MAJOR-TOM', sub: 'DEV-B · LINUX · API', col: LIME, y: startY },
    { name: 'WEB-REVIEW', sub: 'TEAMMATE · MACBOOK', col: MAGENTA, y: startY + cardH + gap },
    { name: 'INFRA', sub: 'DEV-C · BUILD · DEPLOY', col: BLUE, y: startY + (cardH + gap) * 2 },
  ];

  // Orthogonal bus: Brain -> Hub
  g.strokeStyle = 'rgba(238, 233, 220, 0.55)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(brainX + brainW, hubY + 0.5);
  g.lineTo(midX, hubY + 0.5);
  g.stroke();

  interface BusPath {
    pts: [number, number][];
    col: string;
    phase: number;
    speed: number;
    reverse?: boolean;
  }
  const paths: BusPath[] = [
    {
      pts: [
        [brainX + brainW, hubY],
        [midX, hubY],
      ],
      col: LIME,
      phase: 0,
      speed: 0.55,
    },
  ];

  for (let i = 0; i < workers.length; i++) {
    const wk = workers[i]!;
    const wy = wk.y + Math.round(cardH / 2);
    const elbowX = Math.round(midX + midW + (rightX - (midX + midW)) * 0.45);

    // Bus: Hub -> Worker
    g.strokeStyle = 'rgba(238, 233, 220, 0.42)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(midX + midW, hubY + 0.5);
    g.lineTo(elbowX + 0.5, hubY + 0.5);
    g.lineTo(elbowX + 0.5, wy + 0.5);
    g.lineTo(rightX, wy + 0.5);
    g.stroke();

    // Isolated worktree card
    g.fillStyle = '#1b161b';
    g.fillRect(rightX, wk.y, rightW, cardH);
    g.strokeStyle = 'rgba(238, 233, 220, 0.48)';
    g.lineWidth = 1.5;
    g.strokeRect(rightX + 0.5, wk.y + 0.5, rightW - 1, cardH - 1);
    g.fillStyle = wk.col;
    g.fillRect(rightX, wk.y, 4, cardH);

    g.fillStyle = CREAM;
    g.font = '10px "Departure Mono", monospace';
    g.fillText(wk.name, rightX + 12, wk.y + 20);
    g.fillStyle = 'rgba(238, 233, 220, 0.62)';
    g.font = '9px "Departure Mono", monospace';
    g.fillText(wk.sub, rightX + 12, wk.y + 38);

    const pts: [number, number][] = [
      [midX + midW, hubY],
      [elbowX, hubY],
      [elbowX, wy],
      [rightX, wy],
    ];
    paths.push({ pts, col: wk.col, phase: i * 0.31, speed: 0.38 + i * 0.05 });
    paths.push({ pts, col: CREAM, phase: i * 0.31 + 0.52, speed: 0.34, reverse: true });
  }

  const samplePath = (pts: [number, number][], u: number): [number, number] => {
    const segs: number[] = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const len = Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]);
      segs.push(len);
      total += len;
    }
    let dist = clamp(u, 0, 1) * total;
    for (let i = 0; i < segs.length; i++) {
      const len = segs[i]!;
      if (dist <= len || i === segs.length - 1) {
        const f = len > 0 ? dist / len : 0;
        return [
          pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * f,
          pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * f,
        ];
      }
      dist -= len;
    }
    return pts[pts.length - 1]!;
  };

  const draw = (t: number) => {
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(bg, 0, 0, w, h);

    // Live tasks & results flowing along the mesh
    for (const p of paths) {
      let u = (t * p.speed + p.phase) % 1;
      if (p.reverse) u = 1 - u;
      const [px0, py0] = samplePath(p.pts, u);
      ctx.fillStyle = p.col;
      ctx.fillRect(Math.round(px0) - 2.5, Math.round(py0) - 2.5, 5, 5);
    }

    // Isolated worktree health LEDs + occasional WORKSPACE_BUSY guard pulse on CLIO
    for (let i = 0; i < workers.length; i++) {
      const wk = workers[i]!;
      const blink = Math.sin(t * 2.6 + i * 1.7) > -0.2;
      ctx.fillStyle = blink ? wk.col : 'rgba(238, 233, 220, 0.25)';
      ctx.fillRect(rightX + rightW - 14, wk.y + 12, 6, 6);
    }
  };

  draw(0);
  let tick = 0;
  return {
    frame(t) {
      if (tick++ % 2 === 0) draw(t);
    },
  };
}

// ---- 11. Alien relay machinery (Relay hero) ----
//
// A real integrate-and-fire network, drawn as etched hardware rather than plants.
// Charge nodes are capacitors fed by a slow trickle current; at threshold they
// discharge and launch sparks down every connected trace. A spark that arrives
// adds charge to the far node and can cascade. Some traces are gated by relays:
// an electromechanical switch whose armature toggles every time its control node
// fires, so the gated path is only live half the time. Coils are inductors wound
// on long traces. Charged nodes and sparks glow; nodes are the light sources
// (fixed positions), sparks are too fast to steer shadows without flicker.

interface MachineNode {
  x: number;
  y: number;
  rad: number;
  q: number;
  rate: number;
  refractory: number;
  flash: number;
  edges: number[];
}

interface MachineEdge {
  a: number;
  b: number;
  pts: [number, number][];
  relay: { x: number; y: number; dir: number; closed: boolean; node: number } | null;
}

interface Spark {
  edge: number;
  forward: boolean;
  pos: number;
  speed: number;
}

/**
 * Machinery silhouettes. `hero` leans right behind the relay headline; `margin`
 * is a calm, upright patch for page gutters: fewer, slower nodes, lighter
 * etching, and nodes kept off the edge that faces the content column.
 */
const MACHINE_FORMS = {
  hero: { cx: 0.7, cy: 0.5, rx: 0.6, ry: 0.44, x0: 0.12, x1: 0.98, maxNodes: 16, rate: 1, speed: 1, etch: 1 },
  margin: { cx: 0.48, cy: 0.5, rx: 0.62, ry: 0.5, x0: 0.18, x1: 0.72, maxNodes: 9, rate: 0.45, speed: 0.6, etch: 0.7 },
} as const;

function mountMachine({ ctx, w, h, seed, canvas }: Env): LiveInstance | undefined {
  const form = MACHINE_FORMS[canvas.dataset.form === 'margin' ? 'margin' : 'hero'];
  const px = 3;
  const cols = Math.ceil(w / px);
  const rows = Math.ceil(h / px);
  const r = rng(`machine:${seed}`);
  const n = noise(`machine:${seed}`);
  const dark = isDarkTheme();

  const MAG = '#c41e68';
  const C = {
    substrate: MAG,
    under: dark ? '#2b0a1a' : '#7a1142',
    trace: MAG,
    bright: dark ? '#ef5c9c' : '#9e1452',
    hot: dark ? '#ff7db5' : '#e2337f',
    core: dark ? '#ffe0ee' : '#fff4f8',
    metal: dark ? '#eee9dc' : '#141414',
  };

  const buffer = document.createElement('canvas');
  buffer.width = cols;
  buffer.height = rows;
  const g = buffer.getContext('2d');
  if (!g) return undefined;
  const dot = (x: number, y: number, color: string) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= cols || iy >= rows) return;
    g.fillStyle = color;
    g.fillRect(ix, iy, 1, 1);
  };

  // Envelope: the same organic silhouette the lichen used, so the hero composition holds.
  const aspect = w / Math.max(1, h);
  const inside = (x: number, y: number) => {
    const nx = (x / cols - form.cx) / form.rx;
    const ny = (y / rows - form.cy) / form.ry;
    const edge = fbm(n, (x / cols) * 3.1 * aspect + 31, (y / rows) * 3.1 + 7, 3);
    return clamp((1 - Math.hypot(nx, ny) - (0.5 - edge) * 1.3) * 2.6);
  };

  // 1. Etched substrate: sparse ordered-dither plate, denser along noise ridges.
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const k = inside(x, y);
      if (k <= 0) continue;
      const raw = fbm(n, x * 0.03, y * 0.03, 3);
      const ridge = 1 - Math.abs(2 * raw - 1);
      const density = k * (0.1 + ridge * ridge * 0.34) * form.etch;
      if (density > (BAYER[(y & 7) * 8 + (x & 7)]! + 0.5) / 64) dot(x, y, C.substrate);
    }
  }

  // 2. Charge nodes: Poisson-disc samples inside the envelope.
  const nodes: MachineNode[] = [];
  const minGap = Math.max(18, Math.min(cols, rows) * 0.17);
  for (let attempt = 0; attempt < 900 && nodes.length < form.maxNodes; attempt++) {
    const x = Math.round(cols * (form.x0 + r() * (form.x1 - form.x0)));
    const y = Math.round(rows * (0.08 + r() * 0.84));
    if (inside(x, y) < 0.55) continue;
    if (nodes.some((o) => Math.hypot(o.x - x, o.y - y) < minGap)) continue;
    nodes.push({
      x,
      y,
      rad: r() < 0.3 ? 4 : 3,
      q: r() * 0.9,
      rate: (0.05 + r() * 0.07) * form.rate,
      refractory: 0,
      flash: 0,
      edges: [],
    });
  }
  if (nodes.length < 3) return undefined;

  // 3. Traces: each node wires to its two nearest neighbours, routed octilinear
  // through a noise-displaced waypoint so the wiring looks grown, not gridded.
  const edges: MachineEdge[] = [];
  const linked = new Set<string>();
  const route = (x0: number, y0: number, x1: number, y1: number, diagFirst: boolean) => {
    const pts: [number, number][] = [];
    let x = x0;
    let y = y0;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    const diag = Math.min(Math.abs(dx), Math.abs(dy));
    const straight = Math.max(Math.abs(dx), Math.abs(dy)) - diag;
    const horiz = Math.abs(dx) > Math.abs(dy);
    const runDiag = () => {
      for (let i = 0; i < diag; i++) pts.push([(x += sx), (y += sy)]);
    };
    const runStraight = () => {
      for (let i = 0; i < straight; i++) pts.push(horiz ? [(x += sx), y] : [x, (y += sy)]);
    };
    if (diagFirst) {
      runDiag();
      runStraight();
    } else {
      runStraight();
      runDiag();
    }
    return pts;
  };

  nodes.forEach((a, ai) => {
    const near = nodes
      .map((b, bi) => ({ bi, d: Math.hypot(b.x - a.x, b.y - a.y) }))
      .filter((o) => o.bi !== ai)
      .sort((p, q) => p.d - q.d)
      .slice(0, 2);
    for (const { bi, d } of near) {
      const key = ai < bi ? `${ai}:${bi}` : `${bi}:${ai}`;
      if (linked.has(key) || d > minGap * 2.6) continue;
      linked.add(key);
      const b = nodes[bi]!;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const sway = (n(mx * 0.05, my * 0.05) - 0.5) * d * 0.5;
      const wx = Math.round(mx - ((b.y - a.y) / d) * sway);
      const wy = Math.round(my + ((b.x - a.x) / d) * sway);
      const pts = [
        [a.x, a.y] as [number, number],
        ...route(a.x, a.y, wx, wy, r() < 0.5),
        ...route(wx, wy, b.x, b.y, r() < 0.5),
      ];
      edges.push({ a: ai, b: bi, pts, relay: null });
      a.edges.push(edges.length - 1);
      b.edges.push(edges.length - 1);
    }
  });

  // Draw traces with a dark underside so they read on cream and charcoal alike.
  for (const e of edges) {
    for (const [x, y] of e.pts) dot(x + 1, y + 1, C.under);
  }
  for (const e of edges) {
    for (const [x, y] of e.pts) dot(x, y, C.trace);
  }

  // 4. Coils: inductors wound on the straightest long run of some traces.
  for (const e of edges) {
    if (e.pts.length < 34 || r() < 0.45) continue;
    let best = -1;
    let bestLen = 0;
    for (let i = 1, run = 0; i < e.pts.length; i++) {
      const [ax, ay] = e.pts[i - 1]!;
      const [bx, by] = e.pts[i]!;
      run = ax === bx || ay === by ? run + 1 : 0;
      if (run > bestLen) {
        bestLen = run;
        best = i;
      }
    }
    if (bestLen < 14) continue;
    const turns = Math.min(7, Math.floor((bestLen - 4) / 2));
    const start = best - bestLen + Math.floor((bestLen - turns * 2) / 2);
    const horiz = e.pts[start]![1] === e.pts[start + 1]![1];
    const span = 3;
    for (let k = 0; k < turns * 2; k++) {
      const [cx, cy] = e.pts[start + k]!;
      for (let s = -span; s <= span; s++) {
        // Front windings bright, back windings dark: a helix seen side-on.
        const front = k % 2 === 0;
        const lean = front ? (s > 0 ? 1 : 0) : 0;
        const x = horiz ? cx + lean : cx + s;
        const y = horiz ? cy + s : cy + lean;
        dot(x, y, front ? C.bright : C.under);
      }
    }
  }

  // 5. Relays on a few edges: housing + a two-position armature, driven by the
  // nearer endpoint (its control coil). Only closed relays pass sparks.
  const relayEdges = edges.filter((e) => e.pts.length > 24).sort(() => r() - 0.5).slice(0, 3);
  for (const e of relayEdges) {
    const mid = e.pts[Math.floor(e.pts.length / 2)]!;
    const [ax, ay] = e.pts[Math.floor(e.pts.length / 2) - 2]!;
    e.relay = {
      x: mid[0],
      y: mid[1],
      dir: Math.atan2(mid[1] - ay, mid[0] - ax),
      closed: r() < 0.5,
      node: e.a,
    };
    // Housing: a 9x7 frame straddling the trace, with a cleared gap for the contacts.
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const edge = Math.abs(dx) === 4 || Math.abs(dy) === 3;
        const ix = mid[0] + dx;
        const iy = mid[1] + dy;
        if (ix < 0 || iy < 0 || ix >= cols || iy >= rows) continue;
        g.clearRect(ix, iy, 1, 1);
        if (edge) dot(ix, iy, (dx + dy) % 2 === 0 ? C.bright : C.trace);
      }
    }
  }

  // 6. Node bodies: hollow etched rings (filled live with charge each frame).
  for (const node of nodes) {
    const R = node.rad;
    for (let dy = -R - 1; dy <= R + 1; dy++) {
      for (let dx = -R - 1; dx <= R + 1; dx++) {
        const d = Math.hypot(dx, dy);
        if (d <= R + 0.5) {
          const ix = node.x + dx;
          const iy = node.y + dy;
          if (ix >= 0 && iy >= 0 && ix < cols && iy < rows) g.clearRect(ix, iy, 1, 1);
        }
        if (Math.abs(d - (R + 0.6)) < 0.55) dot(node.x + dx + 1, node.y + dy + 1, C.under);
        if (Math.abs(d - R) < 0.55) dot(node.x + dx, node.y + dy, dy < 0 ? C.bright : C.trace);
      }
    }
  }

  const sparks: Spark[] = [];
  const fire = (ni: number) => {
    const node = nodes[ni]!;
    node.q = 0;
    node.refractory = 0.7;
    node.flash = 0.35;
    for (const ei of node.edges) {
      const e = edges[ei]!;
      if (e.relay && e.relay.node === ni) e.relay.closed = !e.relay.closed;
      if (e.relay && !e.relay.closed) continue;
      sparks.push({ edge: ei, forward: e.a === ni, pos: 0, speed: (34 + r() * 16) * form.speed });
    }
  };

  const nodeHalo = haloSprite(C.hot, 7, dark ? 0.62 : 0.4);
  const sparkHalo = haloSprite(C.hot, 3, dark ? 0.75 : 0.5);
  const glowAlpha = dark ? 0.8 : 0.55;

  const draw = () => {
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    // Halos under the hardware, scaled by stored charge.
    for (const node of nodes) {
      const level = node.flash > 0 ? 1 : node.q;
      if (level < 0.25) continue;
      ctx.globalAlpha = glowAlpha * level;
      drawHalo(ctx, nodeHalo, node.x, node.y, px);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(buffer, 0, 0, cols * px, rows * px);

    // Charge fill: ordered-dither density = q, white-hot core on discharge.
    for (const node of nodes) {
      const R = node.rad - 1;
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          if (dx * dx + dy * dy > R * R + 0.5) continue;
          const x = node.x + dx;
          const y = node.y + dy;
          if (node.flash > 0) {
            ctx.fillStyle = dx * dx + dy * dy <= 2 ? C.core : C.hot;
          } else if (node.q > (BAYER[(y & 7) * 8 + (x & 7)]! + 0.5) / 64) {
            ctx.fillStyle = node.q > 0.8 && dx === 0 && dy === 0 ? C.core : C.hot;
          } else {
            continue;
          }
          ctx.fillRect(x * px, y * px, px, px);
        }
      }
    }

    // Relay armatures: closed = contact bar along the trace, open = lifted 45°.
    for (const e of edges) {
      const relay = e.relay;
      if (!relay) continue;
      const a = relay.closed ? relay.dir : relay.dir - Math.PI / 4;
      ctx.fillStyle = C.metal;
      for (let s = -3; s <= 2; s++) {
        const x = Math.round(relay.x + Math.cos(a) * s);
        const y = Math.round(relay.y + Math.sin(a) * s);
        ctx.fillRect(x * px, y * px, px, px);
      }
      ctx.fillStyle = relay.closed ? C.hot : C.under;
      ctx.fillRect(Math.round(relay.x + Math.cos(relay.dir) * 3) * px, Math.round(relay.y + Math.sin(relay.dir) * 3) * px, px, px);
    }

    // Sparks: hot head with a short cooling tail.
    for (const s of sparks) {
      const pts = edges[s.edge]!.pts;
      const head = Math.floor(s.pos);
      for (let k = 0; k < 5; k++) {
        const i = head - k;
        if (i < 0 || i >= pts.length) continue;
        const [x, y] = pts[s.forward ? i : pts.length - 1 - i]!;
        if (k === 0) {
          ctx.globalAlpha = glowAlpha * 0.7;
          drawHalo(ctx, sparkHalo, x, y, px);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = k === 0 ? C.core : k < 3 ? C.hot : C.bright;
        ctx.fillRect(x * px, y * px, px, px);
      }
    }
  };

  let last: number | null = null;
  const step = (t: number, pointer: Pointer) => {
    const dt = Math.min(0.2, t - (last ?? t));
    last = t;
    const pcx = pointer.x / px;
    const pcy = pointer.y / px;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      node.flash = Math.max(0, node.flash - dt);
      node.refractory = Math.max(0, node.refractory - dt);
      // Pointer proximity acts like an extra charging current.
      const near = Math.hypot(node.x - pcx, node.y - pcy) < 26 ? 0.45 : 0;
      node.q += (node.rate + near) * dt;
      if (node.q >= 1) fire(i);
    }
    for (let k = sparks.length - 1; k >= 0; k--) {
      const s = sparks[k]!;
      s.pos += s.speed * dt;
      const e = edges[s.edge]!;
      if (s.pos >= e.pts.length + 4) {
        sparks.splice(k, 1);
        const target = nodes[s.forward ? e.b : e.a]!;
        if (target.refractory <= 0) target.q += 0.34;
      }
    }
    if (sparks.length > 40) sparks.splice(0, sparks.length - 40);
  };

  const nodeLight = packHex(C.hot);
  const lightPts = nodes.flatMap((node) => [(node.x + 0.5) * px, (node.y + 0.5) * px, nodeLight]);

  draw();
  return {
    lights: () => lightPts,
    frame(t, pointer) {
      step(t, pointer);
      draw();
    },
  };
}

// ---- Bootstrapping, Parallax, Regrow & SIM Switch ----

/**
 * Cell size (CSS px) for sims that are pure cell grids. Their backing store is
 * a couple of pixels per cell and CSS upscales it with `image-rendering:
 * pixelated`, so the picture is identical at a fraction of the memory.
 * 0 = not a cell sim.
 */
const ACCEL_MIN_SIDE = 256;
const CELL_BACKING_PX = 2;

function cellPxFor(canvas: HTMLCanvasElement): number {
  const data = canvas.dataset;
  switch (data.life) {
    case 'blob':
      return (BLOB_FORMS[data.form || 'mass'] ?? BLOB_FORMS.mass!).px;
    case 'vine':
      return (VINE_PLANS[data.plan || 'stage'] ?? VINE_PLANS.stage!).px;
    case 'xeno':
    case 'machine':
      return 3;
    default:
      return 0;
  }
}

function fitCanvas(canvas: HTMLCanvasElement): {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  dpr: number;
} | null {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return null;
  const cell = cellPxFor(canvas);
  // Cell sims: k backing pixels per cell. Everything else: 1x DPR at most;
  // the pixel aesthetic survives the CSS upscale and memory drops 4x on Retina.
  // Measured: with 1 px per cell, home-page sim CPU roughly doubled (Chrome
  // appears to drop small or short 2D canvases off the GPU path). 2 px per
  // cell, raised toward 1x until both sides reach ACCEL_MIN_SIDE, restores it
  // while keeping backing memory ~10x below the old 2x-DPR canvases.
  let k = Math.min(cell, CELL_BACKING_PX);
  if (cell > 0) {
    const cols = Math.ceil(w / cell);
    const rows = Math.ceil(h / cell);
    while (k < cell && Math.min(cols, rows) * k < ACCEL_MIN_SIDE) k++;
  }
  const scale = cell > 0 ? k / cell : 1;
  canvas.width = cell > 0 ? Math.ceil(w / cell) * k : Math.round(w);
  canvas.height = cell > 0 ? Math.ceil(h / cell) * k : Math.round(h);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled = false;
  return { ctx, w, h, dpr: 1 };
}

function resolveLiveCobalt(): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--cobalt').trim();
  return value.startsWith('#') && value.length === 7 ? value : COBALT;
}

function createInstance(env: Env): LiveInstance | undefined {
  const data = env.canvas.dataset;
  switch (env.kind) {
    case 'blob':
      return mountBlob(
        env,
        BLOB_FORMS[data.form || 'mass'] ?? BLOB_FORMS.mass!,
        data.color || COBALT,
        data.color ? undefined : NOCTURNAL_AMBER,
      );
    case 'vine':
      return mountVine(env, data.plan || 'stage');
    case 'xeno':
      return mountXeno(env, data.species || 'bells');
    case 'riso':
    case 'special':
      return mountSpecial(env);
    case 'grass':
      return mountGrass(env);
    case 'engrave':
      return mountEngrave(env, data.color || INK, data.field || ORANGE);
    case 'specimen':
      return mountSpecimen(env);
    case 'mosaic':
      return mountMosaic(env);
    case 'relay':
      return mountRelay(env);
    case 'relay-workflow':
      return mountRelayWorkflow(env);
    case 'relay-mesh':
      return mountRelayMesh(env);
    case 'machine':
      return mountMachine(env);
    default:
      return undefined;
  }
}

let homeLifeBooted = false;

export function initHomeLife() {
  if (homeLifeBooted) return;
  homeLifeBooted = true;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let paused = reduced;

  const simButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-sim]'));
  if (simButtons.length > 0) {
    const syncSimButtons = () => {
      for (const btn of simButtons) {
        btn.setAttribute('aria-pressed', String(!paused));
      }
    };
    syncSimButtons();
    for (const btn of simButtons) {
      btn.addEventListener('click', () => {
        paused = !paused;
        syncSimButtons();
      });
    }
  }

  // Parallax layers driven by scroll and pointer.
  // Root --sy drives the hero stage; .d-collage gets a section-centered --sy
  // so scroll parallax stays gentle and never drags pieces into the section header.
  const root = document.documentElement;
  const collage = document.querySelector<HTMLElement>('.d-collage');
  let queued = false;
  let mx = 0;
  let my = 0;
  const applyParallax = () => {
    queued = false;
    root.style.setProperty('--sy', String(window.scrollY));
    root.style.setProperty('--mx', mx.toFixed(3));
    root.style.setProperty('--my', my.toFixed(3));
    if (collage) {
      const rect = collage.getBoundingClientRect();
      const localSy = clamp(120 - rect.top, -220, 220);
      collage.style.setProperty('--sy', localSy.toFixed(1));
    }
  };
  const queueParallax = () => {
    if (queued || paused) return;
    queued = true;
    requestAnimationFrame(applyParallax);
  };
  if (!reduced) {
    window.addEventListener('scroll', queueParallax, { passive: true });
    window.addEventListener(
      'pointermove',
      (e) => {
        mx = e.clientX / Math.max(1, window.innerWidth) - 0.5;
        my = e.clientY / Math.max(1, window.innerHeight) - 0.5;
        queueParallax();
      },
      { passive: true },
    );
  }

  // Living canvases
  const live = new Map<HTMLCanvasElement, { instance: LiveInstance; visible: boolean }>();
  const pointer: Pointer = { x: -1e4, y: -1e4 };

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const state = live.get(entry.target as HTMLCanvasElement);
      if (state) state.visible = entry.isIntersecting;
    }
  });

  const mountOne = (canvas: HTMLCanvasElement) => {
    const fitted = fitCanvas(canvas);
    if (!fitted) return;
    const env: Env = {
      ...fitted,
      canvas,
      kind: canvas.dataset.life || '',
      seed: canvas.dataset.seed || 'home',
    };
    const instance = createInstance(env) ?? {};
    live.set(canvas, { instance, visible: live.get(canvas)?.visible ?? true });
    observer.observe(canvas);
  };

  const mountAll = () => {
    document.querySelectorAll<HTMLCanvasElement>('canvas[data-life]').forEach((canvas) => {
      try {
        mountOne(canvas);
      } catch (err) {
        console.error('home-life: mount failed', canvas, err);
      }
    });
  };

  // Frame budget: ~14 fps on desktop, half that on touch devices or a low,
  // discharging battery. The loop sleeps entirely while the SIM switch is off.
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  let lowPower = false;
  const nav = navigator as Navigator & {
    getBattery?: () => Promise<EventTarget & { charging: boolean; level: number }>;
  };
  nav.getBattery?.()
    .then((battery) => {
      const update = () => {
        lowPower = !battery.charging && battery.level <= 0.2;
      };
      update();
      battery.addEventListener('levelchange', update);
      battery.addEventListener('chargingchange', update);
    })
    .catch(() => {});
  const baseInterval = () => (coarse || lowPower ? 140 : 70);

  let looping = false;
  let last = 0;
  let interval = baseInterval();
  const loop = (now: number) => {
    if (paused) {
      looping = false;
      return;
    }
    if (now - last > interval) {
      last = now;
      const started = performance.now();
      // Opt-in profiling for perf harnesses: set window.__simProfile = {} first.
      const profile = (window as Window & { __simProfile?: Record<string, number> }).__simProfile;
      for (const [canvas, state] of live) {
        if (!state.visible || !state.instance.frame) continue;
        const t0 = profile ? performance.now() : 0;
        const rect = canvas.getBoundingClientRect();
        state.instance.frame(now / 1000, {
          x: pointer.x - rect.left,
          y: pointer.y - rect.top,
        });
        if (profile) {
          const key = canvas.dataset.life || '?';
          profile[key] = (profile[key] ?? 0) + performance.now() - t0;
          profile[`${key}#n`] = (profile[`${key}#n`] ?? 0) + 1;
        }
      }
      interval = Math.max(baseInterval(), (performance.now() - started) * 3);
    }
    requestAnimationFrame(loop);
  };
  const wake = () => {
    if (looping || paused) return;
    looping = true;
    requestAnimationFrame(loop);
  };
  for (const btn of simButtons) btn.addEventListener('click', wake);

  const startLoop = () => {
    mountAll();
    startLighting(() => {
      const pts: number[] = [];
      for (const [canvas, state] of live) {
        const own = state.instance.lights?.();
        if (!own || own.length === 0) continue;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width) continue;
        const ox = rect.left + window.scrollX;
        const oy = rect.top + window.scrollY;
        // Canvas-local CSS px to page px (canvases may be CSS-scaled by layout).
        const sx = rect.width / canvas.clientWidth;
        const sy = rect.height / canvas.clientHeight;
        for (let i = 0; i < own.length; i += 3) pts.push(ox + own[i]! * sx, oy + own[i + 1]! * sy, own[i + 2]!);
      }
      return pts;
    });
    wake();
  };

  document.fonts.ready.then(startLoop);

  window.addEventListener(
    'pointermove',
    (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    },
    { passive: true },
  );

  let resizeTimer: number | undefined;
  let lastWidth = window.innerWidth;
  let lastDpr = window.devicePixelRatio;
  window.addEventListener('resize', () => {
    if (window.innerWidth === lastWidth && window.devicePixelRatio === lastDpr) return;
    lastWidth = window.innerWidth;
    lastDpr = window.devicePixelRatio;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(mountAll, 160);
  });

  window.addEventListener('theor:theme-change', () => {
    document
      .querySelectorAll<HTMLCanvasElement>('canvas[data-life="blob"], canvas[data-life="vine"], canvas[data-life="xeno"], canvas[data-life="grass"], canvas[data-life="machine"]')
      .forEach((canvas) => {
      try {
        mountOne(canvas);
      } catch (err) {
        console.error('home-life: theme remount failed', canvas, err);
      }
    });
  });

  // Click-to-regrow interactive lichen
  document.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    const regrowBtn = target?.closest<HTMLElement>('[data-regrow-trigger]');
    const canvas =
      target?.closest<HTMLCanvasElement>('canvas[data-regrow]') ??
      (regrowBtn ? document.querySelector<HTMLCanvasElement>('canvas[data-regrow]') : null);
    if (!canvas) return;
    const nextSeed = Math.random().toString(36).slice(2, 7);
    canvas.dataset.seed = nextSeed;
    mountOne(canvas);
    const seedReadout = document.querySelector<HTMLElement>('[data-lichen-seed]');
    if (seedReadout) {
      seedReadout.textContent = `· ${nextSeed}`;
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initHomeLife);
} else {
  initHomeLife();
}
