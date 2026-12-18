import { COLORS, markByName, type Glyph } from '@theornet/brand';

const INK = COLORS.ink;
const PAPER = COLORS.paper;
const COBALT = COLORS.cobalt;
const LIME = COLORS.lime;
const DEEP = COLORS.deep;
const ORANGE = COLORS.orange;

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

function mountBlob({ ctx, w, h, seed }: Env, form: BlobForm, color: string): LiveInstance | undefined {
  const { px, cx, cy, rx, ry, grain, veins, wobble, contrast = 3.2 } = form;
  const [red, green, blue] = rgb(color);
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

  let tick = 0;
  const draw = (t: number) => {
    const d = image.data;
    const drift = t * 0.03;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4;
        const inside = shape[y * cols + x]!;
        if (inside <= 0) {
          d[i + 3] = 0;
          continue;
        }
        const u = x * scale;
        const v = y * scale;
        const warp = fbm(n, u + drift, v, 3);
        const raw = fbm(n, u + warp * 2.4, v + warp * 2.4 - drift, 4);
        const ridge = 1 - Math.abs(2 * raw - 1);
        const light = clamp((raw + (ridge - raw) * veins - 0.5) * contrast + 0.5) * inside;
        d[i] = red;
        d[i + 1] = green;
        d[i + 2] = blue;
        d[i + 3] = light > (BAYER[(y & 7) * 8 + (x & 7)]! + 0.5) / 64 ? 255 : 0;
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
      if (tick++ % 4 === 0) draw(t);
    },
  };
}

// ---- 2. Growing pixel vine ----

interface VineStart {
  x: number;
  y: number;
  a: number;
  reach: number;
  pull?: number;
  via?: [number, number][];
}

const VINE_PLANS: Record<string, { px: number; starts: VineStart[] }> = {
  stage: {
    px: 3,
    starts: [
      {
        x: 0.0,
        y: 0.92,
        a: -0.22,
        reach: 1.44,
        via: [
          [0.05, 0.9],
          [0.19, 0.83],
          [0.36, 0.85],
          [0.52, 0.79],
          [0.6, 0.64],
          [0.64, 0.45],
          [0.71, 0.28],
        ],
      },
      {
        x: 0.0,
        y: 0.82,
        a: -0.95,
        reach: 0.24,
        via: [
          [0.045, 0.72],
          [0.065, 0.6],
          [0.078, 0.48],
        ],
      },
      {
        x: 0.0,
        y: 0.88,
        a: -0.1,
        reach: 0.4,
        via: [
          [0.08, 0.86],
          [0.18, 0.82],
          [0.27, 0.84],
        ],
      },
    ],
  },
  sprig: {
    px: 3,
    starts: [
      {
        x: 0.0,
        y: 0.56,
        a: -0.35,
        reach: 1.24,
        via: [
          [0.06, 0.48],
          [0.24, 0.3],
          [0.44, 0.22],
          [0.63, 0.5],
          [0.78, 0.78],
        ],
      },
    ],
  },
  article: {
    px: 3,
    starts: [
      {
        x: 0.0,
        y: 0.68,
        a: -0.45,
        reach: 0.58,
        pull: 0.2,
        via: [
          [0.26, 0.58],
          [0.48, 0.44],
          [0.64, 0.28],
        ],
      },
    ],
  },
};

function mountVine({ ctx, w, h, seed }: Env, planName: string): LiveInstance | undefined {
  const plan = VINE_PLANS[planName] ?? VINE_PLANS.stage!;
  const { px } = plan;
  const cols = Math.ceil(w / px);
  const rows = Math.ceil(h / px);
  const r = rng(`vine:${seed}`);
  const n = noise(`vine:${seed}`);
  const cmds: number[] = [];

  const put = (x: number, y: number, c: number) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= cols || iy >= rows) return;
    cmds.push(ix, iy, c);
  };

  const leaf = (x: number, y: number, angle: number, length: number) => {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const mx = x + cos * (length * 0.5 + 1);
    const my = y + sin * (length * 0.5 + 1);
    for (let dy = -length; dy <= length; dy++) {
      for (let dx = -length; dx <= length; dx++) {
        const along = (dx * cos + dy * sin) / (length * 0.5);
        const across = Math.abs(-dx * sin + dy * cos);
        if (Math.abs(along) > 1) continue;
        if (across > length * 0.3 * (1 - Math.abs(along)) ** 0.75 + 0.25) continue;
        put(mx + dx, my + dy, across < 0.5 ? 3 : 2);
      }
    }
  };

  const bud = (x: number, y: number, big: boolean) => {
    const reach = big ? 2 : 1;
    for (let k = -reach; k <= reach; k++) {
      put(x + k, y, 4);
      put(x, y + k, 4);
    }
    if (big) {
      for (const dx of [-1, 1]) {
        for (const dy of [-1, 1]) put(x + dx, y + dy, 4);
      }
    }
    put(x, y, 5);
  };

  const span = Math.max(cols, rows);
  const tips = plan.starts.map((s, i) => ({
    x: s.x * (cols - 1),
    y: s.y * (rows - 1),
    a: s.a,
    home: s.a,
    pull: s.pull ?? 0.24,
    via: s.via ? s.via.map(([vx, vy]) => [vx * (cols - 1), vy * (rows - 1)] as [number, number]) : null,
    life: Math.round(s.reach * span),
    depth: 0,
    side: i % 2 ? 1 : -1,
    next: 6 + Math.floor(r() * 8),
    lane: i * 13.7,
  }));

  while (tips.length && cmds.length < 240000) {
    for (let i = tips.length - 1; i >= 0; i--) {
      const tip = tips[i]!;
      const steep = Math.abs(Math.sin(tip.a)) > Math.abs(Math.cos(tip.a));
      put(tip.x, tip.y, 1);
      if (tip.depth === 0) put(tip.x + (steep ? 1 : 0), tip.y + (steep ? 0 : 1), 0);

      if (tip.life < 12 && tip.depth > 0) {
        tip.a += 0.3 * tip.side;
      } else {
        if (tip.via?.length) {
          const target = tip.via[0]!;
          const dx = target[0] - tip.x;
          const dy = target[1] - tip.y;
          const behind = dx * Math.cos(tip.a) + dy * Math.sin(tip.a) < 0;
          if (Math.hypot(dx, dy) < 10 || (behind && Math.hypot(dx, dy) < 30)) tip.via.shift();
          else tip.home = Math.atan2(dy, dx);
        }
        const wander = tip.via ? 0.5 : 0.55;
        tip.a += (n(tip.x * 0.035 + tip.lane, tip.y * 0.035) - 0.5) * wander;
        tip.a += Math.atan2(Math.sin(tip.home - tip.a), Math.cos(tip.home - tip.a)) * tip.pull;
      }
      tip.x += Math.cos(tip.a);
      tip.y += Math.sin(tip.a);
      tip.life--;

      if (--tip.next <= 0) {
        tip.next = 7 + Math.floor(r() * 9);
        tip.side = -tip.side;
        const out = tip.a + tip.side * (0.9 + r() * 0.5);
        if (tip.depth < 2 && r() < (tip.depth === 0 ? 0.34 : 0.2)) {
          tips.push({
            ...tip,
            a: out,
            home: out,
            pull: 0.03,
            via: null,
            life: Math.round(Math.min(tip.life, 44) * (0.45 + r() * 0.55)) + 8,
            depth: tip.depth + 1,
            next: 5 + Math.floor(r() * 6),
            lane: tip.lane + 5.1 + r(),
          });
        } else {
          leaf(tip.x, tip.y, out, 3 + Math.floor(r() * 4));
        }
      }

      const gone = tip.x < -2 || tip.y < -2 || tip.x > cols + 2 || tip.y > rows + 2;
      if (tip.life <= 0 || gone) {
        if (!gone && r() < 0.7) bud(tip.x, tip.y, tip.depth === 0);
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
  const paint = (target: number) => {
    const until = Math.min(total, Math.floor(target));
    if (until <= shown && shown > 0) return;
    for (; shown < until; shown++) {
      bctx.fillStyle = VINE_PALETTE[cmds[shown * 3 + 2]!]!;
      bctx.fillRect(cmds[shown * 3]!, cmds[shown * 3 + 1]!, 1, 1);
    }
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buffer, 0, 0, cols * px, rows * px);
  };

  let last: number | null = null;
  let grown = 0;
  paint(total * 0.74);
  return {
    frame(t) {
      grown += Math.min(0.5, t - (last ?? t));
      last = t;
      paint(total * (0.74 + (grown / 28) * 0.26));
    },
  };
}

// ---- 2b. Diverse Pixel Flora (Ferns, Moss & Clover Cushions, Broad-Leaf Ivy) ----

const FLORA_PALETTE = [
  '#14351b', // 0 deep moss shadow
  '#1f4d22', // 1 dark forest stem
  '#2f6b2a', // 2 mid foliage
  '#4f9a3a', // 3 lush leaf
  '#78bc42', // 4 sunlit blade
  '#9bd84e', // 5 bright shoot
  '#c9f03a', // 6 lime highlight
  '#f0a01e', // 7 amber bud
  '#ffd97a', // 8 pollen center
  '#e6683c', // 9 coral wildflower speck
] as const;

function mountFlora(
  { ctx, w, h, seed }: Env,
  species: string,
  edge: string,
): LiveInstance | undefined {
  const px = 3;
  const cols = Math.ceil(w / px);
  const rows = Math.ceil(h / px);
  const r = rng(`flora:${species}:${seed}`);
  const n = noise(`flora:${species}:${seed}`);
  const cmds: number[] = [];

  const put = (x: number, y: number, c: number) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= cols || iy >= rows) return;
    cmds.push(ix, iy, c);
  };

  const flower = (x: number, y: number, coral: boolean) => {
    const petal = coral ? 9 : 7;
    put(x - 1, y, petal);
    put(x + 1, y, petal);
    put(x, y - 1, petal);
    put(x, y + 1, petal);
    put(x, y, 8);
  };

  const clover = (x: number, y: number) => {
    put(x, y + 1, 1);
    put(x, y + 2, 1);
    put(x - 1, y, 4);
    put(x + 1, y, 3);
    put(x, y - 1, 5);
    put(x, y, 2);
  };

  if (species === 'fern') {
    const fromRight = edge === 'right';
    const frondCount = 5;
    for (let f = 0; f < frondCount; f++) {
      const frac = f / Math.max(1, frondCount - 1);
      const startX = fromRight ? cols - 1 : 0;
      const startY = rows * (0.44 + frac * 0.52);
      // Fan fronds from high arching to low sweeping
      const baseAngle = fromRight
        ? Math.PI + (0.58 - frac * 0.82)
        : -0.58 + frac * 0.82;
      const curve = (fromRight ? -1 : 1) * (0.011 + r() * 0.012) * (f % 2 === 0 ? 1 : 0.72);
      const length = Math.round(Math.min(cols, rows) * (0.62 + (1 - Math.abs(frac - 0.45)) * 0.36 + r() * 0.14));

      let x = startX;
      let y = startY;
      let a = baseAngle;
      for (let step = 0; step < length; step++) {
        const progress = step / Math.max(1, length - 1);
        put(x, y, progress < 0.35 ? 0 : 1);
        put(x, y + 1, 1);

        // Alternating feathered pinnae leaflets along the rachis
        if (step >= 5 && step % 3 === 0 && progress < 0.94) {
          const pinnaLen = Math.max(2, Math.round((1 - progress * 0.82) * (8 + r() * 3) * (0.65 + Math.sin(progress * Math.PI) * 0.45)));
          for (const side of [-1, 1]) {
            const pa = a + side * (1.05 - progress * 0.22);
            const dx = Math.cos(pa);
            const dy = Math.sin(pa);
            for (let p = 1; p <= pinnaLen; p++) {
              const pxPos = x + dx * p;
              const pyPos = y + dy * p;
              const tone = p === pinnaLen ? 5 : p > pinnaLen * 0.55 ? 4 : p > 2 ? 3 : 2;
              put(pxPos, pyPos, tone);
              if (p > 1 && p < pinnaLen - 1 && pinnaLen >= 5) {
                put(pxPos - dy * 0.7, pyPos + dx * 0.7, p > pinnaLen * 0.5 ? 3 : 2);
              }
            }
          }
        }

        // Curled fiddlehead tip
        if (step === length - 1) {
          put(x + Math.cos(a + 1.2), y + Math.sin(a + 1.2), 5);
          put(x + Math.cos(a + 2.3), y + Math.sin(a + 2.3), 6);
        }

        a += curve + (n(x * 0.06, y * 0.06 + f * 3.1) - 0.5) * 0.06;
        x += Math.cos(a);
        y += Math.sin(a);
        if (x < -2 || x > cols + 2 || y < -2 || y > rows + 2) break;
      }
    }
  } else if (species === 'moss') {
    // Tight, grounded pixel moss cushion clinging directly to a real horizontal ledge
    // (section rule line or rail border) — zero floating noise specks, zero hard edge cutoffs.
    const fromRight = edge === 'right';
    const centerBias = edge === 'center';
    const lobes = centerBias ? 4 : 5;
    const mounds: { cx: number; rx: number; ry: number }[] = [];
    for (let i = 0; i < lobes; i++) {
      const frac = i / Math.max(1, lobes - 1);
      const cx = centerBias
        ? cols * (0.22 + frac * 0.56)
        : fromRight
          ? cols * (0.98 - frac * 0.72)
          : cols * (0.04 + frac * 0.72);
      const taper = centerBias ? Math.sin((0.15 + frac * 0.7) * Math.PI) : 1 - frac * 0.62;
      mounds.push({
        cx,
        rx: cols * (0.14 + r() * 0.1) * Math.max(0.45, taper),
        ry: rows * (0.34 + r() * 0.18) * Math.max(0.38, taper),
      });
    }

    const surfaceY = new Int16Array(cols).fill(rows);
    // Paint bottom-up row-by-row so progressive growth rises organically with no vertical cliff!
    for (let y = rows - 1; y >= 0; y--) {
      for (let x = 0; x < cols; x++) {
        let density = -1;
        for (const m of mounds) {
          const nx = (x - m.cx) / Math.max(1, m.rx);
          const ny = (rows - 1 - y) / Math.max(1, m.ry);
          const d = 1 - Math.hypot(nx, ny);
          if (d > density) density = d;
        }
        // Soft edge fade near open sides so moss tapers naturally
        const marginFade = centerBias
          ? Math.min(x / 6, (cols - 1 - x) / 6, 1)
          : fromRight
            ? Math.min(x / 10, 1)
            : Math.min((cols - 1 - x) / 10, 1);
        if (density <= -0.06 || marginFade <= 0) continue;

        const wob = (fbm(n, x * 0.12 + 4, y * 0.14 + 2, 3) - 0.5) * 0.28;
        const v = (density + wob) * marginFade;
        if (v <= 0.04) continue;

        const bayer = BAYER[(y & 7) * 8 + (x & 7)]! / 64;
        if (v < 0.18 && v * 5.2 < bayer) continue;

        if (y < surfaceY[x]!) surfaceY[x] = y;
        const heightNorm = (rows - 1 - y) / Math.max(1, rows * 0.45);
        const shade = clamp(heightNorm + (n(x * 0.2, y * 0.2) - 0.45) * 0.45);
        const colIdx = shade > 0.78 ? 5 : shade > 0.58 ? 4 : shade > 0.36 ? 3 : shade > 0.18 ? 2 : 0;
        put(x, y, colIdx);
      }
    }

    // Sprout grass blades, clovers, and tiny wildflowers atop the moss cushions
    const sprouts: number[] = [];
    for (let x = 4; x < cols - 4; x += 3) {
      if (surfaceY[x]! < rows - 1) sprouts.push(x);
    }
    // Shuffle sprout order so growth pops up naturally across the whole cushion
    for (let i = sprouts.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [sprouts[i], sprouts[j]] = [sprouts[j]!, sprouts[i]!];
    }
    for (const x of sprouts) {
      const topY = surfaceY[x]!;
      const roll = r();
      if (roll < 0.42) {
        const bladeH = 3 + Math.floor(r() * 5);
        const lean = (r() - 0.5) * 0.4;
        let bx = x;
        let by = topY;
        for (let s = 0; s < bladeH; s++) {
          put(bx, by, s >= bladeH - 1 ? 5 : s > bladeH * 0.4 ? 4 : 2);
          bx += lean * (s / bladeH) * 1.4;
          by -= 1;
        }
        if (r() < 0.16) put(bx, by, 6);
      } else if (roll < 0.54) {
        clover(x, topY - 2);
      } else if (roll < 0.64) {
        const stemH = 3 + Math.floor(r() * 4);
        for (let s = 0; s < stemH; s++) put(x, topY - s, 2);
        flower(x, topY - stemH, r() < 0.32);
      }
    }
  } else if (species === 'tuft') {
    // Wall-rooted wildflower & grass-spray cluster emerging organically from the left/right viewport edge
    // (no flat bottom shelf — curves cleanly out of the side edge!).
    const fromRight = edge === 'right';
    const shoots = 11;
    for (let s = 0; s < shoots; s++) {
      const frac = s / Math.max(1, shoots - 1);
      let x = fromRight ? cols - 1 : 0;
      let y = rows * (0.28 + frac * 0.64);
      let a = fromRight
        ? Math.PI + (0.65 - frac * 1.05)
        : -0.65 + frac * 1.05;
      const steps = Math.round(cols * (0.28 + Math.sin((0.15 + frac * 0.7) * Math.PI) * 0.42 + r() * 0.16));
      const droop = (fromRight ? -1 : 1) * (0.012 + r() * 0.018);
      const isFlower = s % 3 === 1;

      for (let step = 0; step < steps; step++) {
        const p = step / Math.max(1, steps - 1);
        put(x, y, p < 0.3 ? 1 : p < 0.7 ? 3 : 4);
        if (step < steps * 0.45) put(x, y + 1, 0);
        if (!isFlower && step > 6 && step % 5 === 0) {
          const la = a + (step % 2 === 0 ? 1 : -1) * 0.7;
          put(x + Math.cos(la) * 2, y + Math.sin(la) * 2, 4);
          put(x + Math.cos(la) * 3, y + Math.sin(la) * 3, 5);
        }
        a += droop + (n(x * 0.08 + s * 2.1, y * 0.08) - 0.5) * 0.09;
        x += Math.cos(a);
        y += Math.sin(a);
        if (x < -2 || x > cols + 2 || y < -2 || y > rows + 2) break;
      }

      if (isFlower && x > 2 && x < cols - 2 && y > 2 && y < rows - 2) {
        flower(x, y, r() < 0.35);
      } else if (r() < 0.45 && x > 2 && x < cols - 2 && y > 2 && y < rows - 2) {
        clover(x, y);
      }
    }
  } else {
    // Broad-leaf cascading pixel ivy (distinct diamond/heart leaves + aerial tendrils)
    const fromRight = edge !== 'left';
    const stems = 4;
    const broadLeaf = (lx: number, ly: number, dir: number, size: number) => {
      const cos = Math.cos(dir);
      const sin = Math.sin(dir);
      for (let dy = -size; dy <= size; dy++) {
        for (let dx = -size; dx <= size; dx++) {
          const along = (dx * cos + dy * sin) / size;
          const across = Math.abs(-dx * sin + dy * cos) / size;
          if (along < -0.15 || along > 1.05) continue;
          const width = along < 0.35 ? 0.55 + along * 0.9 : Math.max(0, (1.05 - along) * 1.15);
          if (across > width) continue;
          const isEdge = across > width - 0.28 || along > 0.85;
          const isVein = across < 0.18 && along > 0.05 && along < 0.78;
          put(lx + dx, ly + dy, isVein ? 5 : isEdge ? 1 : across < width * 0.45 ? 4 : 3);
        }
      }
    };

    for (let s = 0; s < stems; s++) {
      let x = fromRight ? cols - 1 : 0;
      let y = rows * (0.06 + s * 0.19 + r() * 0.06);
      let a = fromRight ? Math.PI - (0.28 + s * 0.2) : 0.28 + s * 0.2;
      const steps = Math.round(Math.max(cols, rows) * (0.68 + (s < 2 ? 0.26 : 0.08)));
      let nextLeaf = 4 + Math.floor(r() * 4);
      let side = s % 2 === 0 ? 1 : -1;

      for (let step = 0; step < steps; step++) {
        put(x, y, 1);
        put(x + (fromRight ? 1 : -1), y, 0);

        if (--nextLeaf <= 0) {
          nextLeaf = 6 + Math.floor(r() * 5);
          side = -side;
          const leafAngle = a + side * (0.85 + r() * 0.45);
          const leafSize = step > steps * 0.72 ? 3 : 4 + Math.floor(r() * 2);
          broadLeaf(x + Math.cos(leafAngle) * 2, y + Math.sin(leafAngle) * 2, leafAngle, leafSize);
          if (r() < 0.22) {
            flower(x + Math.cos(leafAngle) * (leafSize + 2), y + Math.sin(leafAngle) * (leafSize + 2), r() < 0.35);
          }
        }

        const targetAngle = fromRight ? Math.PI * 0.62 : Math.PI * 0.38;
        a += (n(x * 0.045 + s * 7.3, y * 0.045) - 0.5) * 0.28;
        a += Math.atan2(Math.sin(targetAngle - a), Math.cos(targetAngle - a)) * 0.06;
        x += Math.cos(a);
        y += Math.sin(a);
        if (x < -2 || x > cols + 2 || y < -2 || y > rows + 2) break;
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
  const paint = (target: number) => {
    const until = Math.min(total, Math.floor(target));
    if (until <= shown && shown > 0) return;
    for (; shown < until; shown++) {
      bctx.fillStyle = FLORA_PALETTE[cmds[shown * 3 + 2]!]!;
      bctx.fillRect(cmds[shown * 3]!, cmds[shown * 3 + 1]!, 1, 1);
    }
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buffer, 0, 0, cols * px, rows * px);
  };

  let last: number | null = null;
  let grown = 0;
  paint(total * 0.78);
  return {
    frame(t) {
      grown += Math.min(0.5, t - (last ?? t));
      last = t;
      paint(total * (0.78 + (grown / 22) * 0.22));
    },
  };
}

// ---- 3. Riso print drawing with pixel leak (for SPECial piece) ----

function mountRiso({ ctx, canvas, w, h, dpr, seed }: Env): undefined {
  const r = rng(`a:${seed}`);
  const n = noise(`a:${seed}`);
  const s = clamp(h / 300, 0.16, 1.5);

  ctx.fillStyle = RISO_PAPER;
  ctx.fillRect(0, 0, w, h);

  const lineCount = clamp(Math.round(w / 200) + 2, 3, 7);
  const lines: [number, number][][] = [];
  for (let i = 0; i < lineCount; i++) {
    let x = -12;
    let y = h * (0.14 + 0.72 * r());
    let a = (r() - 0.5) * 0.8;
    const wander = 0.6 + r() * 0.9;
    const loops = r() < 0.4;
    const bend = (r() < 0.5 ? 1 : -1) * (0.02 + r() * 0.03);
    const loopStart = 40 + Math.floor(r() * (w / 5));
    const loopEnd = loopStart + (Math.PI * 2) / Math.abs(bend);
    const pts: [number, number][] = [];
    for (let step = 0; step < 2400 && x < w + 12 && x > -60; step++) {
      pts.push([x, y]);
      if (loops && step > loopStart && step < loopEnd) {
        a += bend;
      } else {
        a += (n(x * 0.006 + i * 7.1, y * 0.006) - 0.5) * 0.24 * wander;
        a *= 0.985;
        if (y < h * 0.1) a += 0.06;
        if (y > h * 0.9) a -= 0.06;
      }
      x += Math.cos(a) * 3;
      y += Math.sin(a) * 3;
    }
    lines.push(pts);
  }

  const pointOn = (lo = 0.1, hi = 0.9): [number, number] => {
    const pts = lines[Math.floor(r() * lines.length)]!;
    return pts[Math.floor(pts.length * (lo + r() * (hi - lo)))] ?? [w * 0.5, h * 0.5];
  };

  const discCount = 4 + Math.floor(r() * 3);
  ctx.globalCompositeOperation = 'multiply';
  const grain: [number, number, number][] = [];
  for (let i = 0; i < discCount; i++) {
    const pts = lines[Math.floor(r() * lines.length)]!;
    const along = ((i + 0.2 + r() * 0.6) / discCount) * 0.92;
    const [cx, cy] = pts[Math.floor(pts.length * along)] ?? [w * 0.5, h * 0.5];
    const radius = s * (i === 0 ? 40 + r() * 16 : 12 + r() * 30);
    ctx.fillStyle = RISO_INKS[Math.floor(r() * RISO_INKS.length)]!;
    ctx.beginPath();
    if (r() < 0.25) {
      const tilt = r() * Math.PI * 2;
      ctx.arc(cx, cy, radius, tilt, tilt + Math.PI);
    } else {
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    }
    ctx.fill();
    grain.push([cx, cy, radius]);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = RISO_PAPER;
  for (const [cx, cy, radius] of grain) {
    const specks = (radius * radius) / 7;
    for (let k = 0; k < specks; k++) {
      const ang = r() * Math.PI * 2;
      const dist = Math.sqrt(r()) * radius;
      ctx.globalAlpha = 0.25 + r() * 0.5;
      ctx.fillRect(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, 1, 1);
    }
  }
  ctx.globalAlpha = 1;

  ctx.strokeStyle = '#1e1b18';
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const pts of lines) {
    ctx.beginPath();
    pts.forEach(([px, py], idx) => {
      if (idx) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.stroke();
  }

  const markCount = 5 + Math.floor(r() * 4);
  ctx.fillStyle = '#1e1b18';
  for (let i = 0; i < markCount; i++) {
    const [cx, cy] = pointOn(0.05, 0.95);
    const size = s * (3.5 + r() * 4.5);
    const kind = r();
    ctx.beginPath();
    if (kind < 0.45) {
      ctx.arc(cx, cy, size, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind < 0.65) {
      ctx.arc(cx, cy, size * 1.7, 0, Math.PI * 2);
      ctx.stroke();
    } else if (kind < 0.85) {
      const tilt = r() * Math.PI;
      ctx.lineWidth = Math.max(2.5, s * 5);
      ctx.moveTo(cx - Math.cos(tilt) * size * 3, cy - Math.sin(tilt) * size * 3);
      ctx.lineTo(cx + Math.cos(tilt) * size * 3, cy + Math.sin(tilt) * size * 3);
      ctx.stroke();
      ctx.lineWidth = 1.5;
    } else {
      for (let k = 0; k < 3; k++) {
        const tilt = (k * Math.PI) / 3 + 0.3;
        ctx.moveTo(cx - Math.cos(tilt) * size * 2, cy - Math.sin(tilt) * size * 2);
        ctx.lineTo(cx + Math.cos(tilt) * size * 2, cy + Math.sin(tilt) * size * 2);
      }
      ctx.stroke();
    }
  }

  // Right-edge pixel leak dissolve
  const W = canvas.width;
  const H = canvas.height;
  const image = ctx.getImageData(0, 0, W, H);
  const d = image.data;
  const start = Math.round(w * 0.6 * dpr);
  const end = W;
  const sizes = [3, 4, 5, 7, 9, 12, 16];
  let x = start;
  while (x < end) {
    const t = (x - start) / Math.max(1, end - start);
    const b = Math.max(2, Math.round(sizes[Math.min(sizes.length - 1, Math.floor(t * sizes.length))]! * dpr));
    for (let y = 0; y < H; y += b) {
      let inked = 0;
      let total = 0;
      let R = 0;
      let G = 0;
      let B = 0;
      for (let py = y; py < Math.min(H, y + b); py++) {
        for (let px = x; px < Math.min(W, x + b); px++) {
          const i = (py * W + px) * 4;
          total++;
          if (
            Math.abs(d[i]! - RISO_PAPER_RGB[0]) +
              Math.abs(d[i + 1]! - RISO_PAPER_RGB[1]) +
              Math.abs(d[i + 2]! - RISO_PAPER_RGB[2]) >
            60
          ) {
            inked++;
            R += d[i]!;
            G += d[i + 1]!;
            B += d[i + 2]!;
          }
        }
      }
      const coverage = inked / Math.max(1, total);
      const keep = coverage > 0.08 + r() * 0.2 && r() > t * t * 0.8;
      const out = keep ? [R / inked, G / inked, B / inked] : RISO_PAPER_RGB;
      for (let py = y; py < Math.min(H, y + b); py++) {
        for (let px = x; px < Math.min(W, x + b); px++) {
          const i = (py * W + px) * 4;
          d[i] = out[0]!;
          d[i + 1] = out[1]!;
          d[i + 2] = out[2]!;
        }
      }
    }
    x += b;
  }
  ctx.putImageData(image, 0, 0);
  return undefined;
}

// ---- 4. Living ASCII wind-grass patch (for Schedule piece) ----

function mountGrass({ ctx, canvas, w, h, dpr, seed }: Env): LiveInstance | undefined {
  const cell = 6;
  const fontPx = 11;
  const cols = Math.ceil(w / cell) + 1;
  const rows = Math.ceil(h / cell) + 1;
  const hill = noise(`b:${seed}:hill`);
  const wind = noise(`b:${seed}:wind`);

  const maskCols = Math.ceil(w / cell);
  const maskRows = Math.ceil(h / cell);
  const maskNoise = noise(`patch:${seed}`);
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
      if (Math.hypot(nx, ny) + (0.5 - edge) * 1.1 < 0.86) mctx.fillRect(x, y, 1, 1);
    }
  }

  const height = (x: number, y: number) => fbm(hill, x * 0.0042, y * 0.0085, 4);
  const base = new Float32Array(cols * rows);
  const jitter = new Float32Array(cols * rows * 2);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cell;
      const y = row * cell;
      const here = height(x, y);
      const slope = here - height(x - 16, y - 20);
      const fine = fbm(hill, x * 0.05 + 40, y * 0.05, 2) - 0.5;
      const i = row * cols + col;
      base[i] = clamp(0.47 + slope * 4.4 + (here - 0.5) * 0.9 + fine * 0.24);
      jitter[i * 2] = (hill(x * 1.7, y * 1.3) - 0.5) * cell * 1.5;
      jitter[i * 2 + 1] = (hill(x * 1.1 + 9, y * 1.9) - 0.5) * cell * 1.5;
    }
  }

  const sprite = Math.ceil(fontPx * dpr * 1.6);
  const atlas = document.createElement('canvas');
  atlas.width = sprite * GRASS_CHARS.length;
  atlas.height = sprite * GRASS_RAMP.length;
  const actx = atlas.getContext('2d');
  if (!actx) return undefined;
  actx.font = `${fontPx * dpr}px "Departure Mono", monospace`;
  actx.textAlign = 'center';
  actx.textBaseline = 'middle';
  GRASS_RAMP.forEach((color, ci) => {
    actx.fillStyle = color;
    GRASS_CHARS.forEach((ch, chi) => {
      actx.fillText(ch, (chi + 0.5) * sprite, (ci + 0.5) * sprite);
    });
  });

  const draw = (t: number, pointer: Pointer | null) => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = DEEP;
    ctx.fillRect(0, 0, w, h);
    const reach = 110;
    const stretch = 1.45;

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const i = row * cols + col;
        const x = col * cell;
        const y = row * cell;
        const gust = wind(x * 0.0038 + t * 0.22, y * 0.007 - t * 0.04);
        let angle = 0.38 + (gust - 0.5) * 1.5;
        let light = base[i]! + (gust - 0.5) * 0.24;

        if (pointer) {
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < reach * reach) {
            const f = 1 - Math.sqrt(d2) / reach;
            angle += f * 1.3 * Math.sign(dx || 1);
            light += f * 0.25;
          }
        }
        light = clamp(light, 0, 0.999);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        ctx.setTransform(
          cos,
          sin,
          -sin * stretch,
          cos * stretch,
          (x + jitter[i * 2]!) * dpr,
          (y + jitter[i * 2 + 1]!) * dpr,
        );
        ctx.drawImage(
          atlas,
          Math.floor(light * GRASS_CHARS.length) * sprite,
          Math.floor(light * GRASS_RAMP.length) * sprite,
          sprite,
          sprite,
          -sprite / 2,
          -sprite / 2,
          sprite,
          sprite,
        );
      }
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mask, 0, 0, canvas.width, canvas.height);
    ctx.restore();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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
  img.src = data.src || '/images/fern-specimen.jpg';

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

// ---- Bootstrapping, Parallax, Regrow & SIM Switch ----

function fitCanvas(canvas: HTMLCanvasElement): {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  dpr: number;
} | null {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h, dpr };
}

function resolveLiveCobalt(): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--cobalt').trim();
  return value.startsWith('#') && value.length === 7 ? value : COBALT;
}

function createInstance(env: Env): LiveInstance | undefined {
  const data = env.canvas.dataset;
  switch (env.kind) {
    case 'blob':
      return mountBlob(env, BLOB_FORMS[data.form || 'mass'] ?? BLOB_FORMS.mass!, data.color || resolveLiveCobalt());
    case 'vine':
      return mountVine(env, data.plan || 'stage');
    case 'flora':
      return mountFlora(env, data.species || 'fern', data.edge || 'left');
    case 'riso':
      return mountRiso(env);
    case 'grass':
      return mountGrass(env);
    case 'engrave':
      return mountEngrave(env, data.color || INK, data.field || ORANGE);
    case 'specimen':
      return mountSpecimen(env);
    case 'mosaic':
      return mountMosaic(env);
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

  const simButton = document.querySelector<HTMLButtonElement>('[data-sim]');
  if (simButton) {
    simButton.setAttribute('aria-pressed', String(!paused));
    simButton.addEventListener('click', () => {
      paused = !paused;
      simButton.setAttribute('aria-pressed', String(!paused));
    });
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

  const startLoop = () => {
    mountAll();
    let last = 0;
    let interval = 70;
    const loop = (now: number) => {
      if (!paused && now - last > interval) {
        last = now;
        const started = performance.now();
        for (const [canvas, state] of live) {
          if (!state.visible || !state.instance.frame) continue;
          const rect = canvas.getBoundingClientRect();
          state.instance.frame(now / 1000, {
            x: pointer.x - rect.left,
            y: pointer.y - rect.top,
          });
        }
        interval = Math.max(70, (performance.now() - started) * 3);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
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
    document.querySelectorAll<HTMLCanvasElement>('canvas[data-life="blob"]').forEach((canvas) => {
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
