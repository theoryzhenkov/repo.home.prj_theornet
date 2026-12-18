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
  const PALETTE = [
    '#0f2e2b', // 0 abyssal teal shadow
    '#194b44', // 1 oxidized teal stem
    '#2a7263', // 2 verdigris gill / calyx
    '#4ea88b', // 3 sea-sage frond
    '#8cd6b2', // 4 pale celadon highlight
    '#c9f03a', // 5 bioluminescent acid lime
    '#f0a01e', // 6 warm amber spore sac
    '#ffd97a', // 7 bright spore nucleus
    '#f2621d', // 8 alien coral-orange bulb
    cobalt,    // 9 symbiotic cobalt spore bead
  ] as const;

  const cmds: number[] = [];
  const motes: SporeMote[] = [];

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
  const blit = (t: number) => {
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buffer, 0, 0, cols * px, rows * px);

    // Draw gently drifting bioluminescent spore motes around finished blooms
    if (shown >= total * 0.92 && motes.length > 0) {
      for (const mote of motes) {
        const mx = Math.round(mote.x + Math.sin(t * mote.speed + mote.phase) * mote.ampX);
        const my = Math.round(mote.y + Math.cos(t * mote.speed * 0.8 + mote.phase) * mote.ampY);
        if (mx < 1 || my < 1 || mx >= cols - 1 || my >= rows - 1) continue;
        ctx.fillStyle = PALETTE[mote.colorIdx]!;
        ctx.fillRect(mx * px, my * px, px, px);
      }
    }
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

  const PALETTE = [
    '#0f2e2b', // 0 deep teal
    '#194b44', // 1 stem teal
    '#2a7263', // 2 verdigris
    '#4ea88b', // 3 sea-sage
    '#8cd6b2', // 4 pale celadon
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

  const blit = (t: number) => {
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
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

    for (const mote of motes) {
      const mx = Math.round(mote.x + Math.sin(t * mote.speed + mote.phase) * mote.ampX);
      const my = Math.round(mote.y + Math.cos(t * mote.speed * 0.85 + mote.phase) * mote.ampY);
      if (mx < 1 || my < 1 || mx >= cols - 1 || my >= rows - 1) continue;
      ctx.fillStyle = PALETTE[mote.colorIdx]!;
      ctx.fillRect(mx * px, my * px, px, px);
    }
  };

  blit(0);
  return {
    frame(t) {
      blit(t);
    },
  };
}

// ---- 3. Architectural Spec-Verification Plate (for SPECial piece) ----

function mountSpecial({ ctx, w, h, seed }: Env): LiveInstance | undefined {
  const r = rng(`special:${seed}`);
  const RED = '#df3524';
  const RED_DARK = '#9b1f14';
  const VELLUM = '#f5f1e4';
  const RULE = 'rgba(20, 20, 20, 0.085)';

  // Pre-render the static architectural blueprint / riso-dithered verification sheet once
  const bg = document.createElement('canvas');
  bg.width = Math.ceil(w);
  bg.height = Math.ceil(h);
  const g = bg.getContext('2d');
  if (!g) return undefined;

  // 1. Archival vellum paper ground
  g.fillStyle = VELLUM;
  g.fillRect(0, 0, w, h);

  // 2. Subtle architectural drafting grid
  g.strokeStyle = RULE;
  g.lineWidth = 1;
  const step = 18;
  for (let x = step; x < w; x += step) {
    g.beginPath();
    g.moveTo(x + 0.5, 0);
    g.lineTo(x + 0.5, h);
    g.stroke();
  }
  for (let y = step; y < h; y += step) {
    g.beginPath();
    g.moveTo(0, y + 0.5);
    g.lineTo(w, y + 0.5);
    g.stroke();
  }

  // 3. Bayer-dithered vermilion halftone field in the upper-right & lower-left corners
  const px = 3;
  const cols = Math.ceil(w / px);
  const rows = Math.ceil(h / px);
  const bayer = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const nx = col / cols;
      const ny = row / rows;
      // Diagonal vermilion print wash concentrated toward top-right corner
      const dTopRight = Math.hypot((nx - 0.96) * 1.15, (ny - 0.06) * 1.35);
      const density = clamp(0.68 - dTopRight * 1.15, 0, 1);
      if (density > 0.04) {
        const thresh = (bayer[row & 3]![col & 3]! + 0.5) / 16;
        if (density > thresh) {
          g.fillStyle = density > 0.45 ? RED : 'rgba(223, 53, 36, 0.52)';
          g.fillRect(col * px, row * px, px, px);
        }
      }
    }
  }

  // 4. Outer technical border & corner registration crosshairs
  const pad = 14;
  g.strokeStyle = INK;
  g.lineWidth = 1.5;
  g.strokeRect(pad + 0.5, pad + 0.5, w - pad * 2 - 1, h - pad * 2 - 1);

  const crossLen = 6;
  const corners: [number, number][] = [
    [pad, pad],
    [w - pad, pad],
    [pad, h - pad],
    [w - pad, h - pad],
  ];
  g.strokeStyle = RED;
  g.lineWidth = 1.5;
  for (const [cx, cy] of corners) {
    g.beginPath();
    g.moveTo(cx - crossLen, cy);
    g.lineTo(cx + crossLen, cy);
    g.moveTo(cx, cy - crossLen);
    g.lineTo(cx, cy + crossLen);
    g.stroke();
  }

  // 5. Top technical spec header strip
  const headY = pad + 22;
  g.fillStyle = INK;
  g.fillRect(pad, pad, w - pad * 2, 22);
  g.fillStyle = VELLUM;
  g.font = '10px "Departure Mono", monospace';
  g.textBaseline = 'middle';
  g.fillText('SPEC // V0.2', pad + 10, pad + 11.5);
  g.fillStyle = LIME;
  g.textAlign = 'right';
  g.fillText('@SEEN: VERIFIED', w - pad - 10, pad + 11.5);
  g.textAlign = 'left';

  // 6. Two-column Spec -> Implementation verification schematic
  const leftX = pad + 16;
  const leftW = Math.round((w - pad * 2 - 32) * 0.42);
  const rightW = Math.round((w - pad * 2 - 32) * 0.4);
  const rightX = w - pad - 16 - rightW;
  const bodyTop = headY + 18;
  const bodyH = h - pad - 16 - bodyTop;
  const rowCount = 3;
  const rowGap = 12;
  const blockH = Math.floor((bodyH - rowGap * (rowCount - 1)) / rowCount);

  const specLabels = ['L0.INTENT', 'L1.SCHEMA', 'ASSERT.03'];
  const specHashes = ['#9F4A', '#2C8E', '#7B1D'];
  const implLabels = ['CORE.TS', 'CHECK.RS', 'VERIFY.SH'];

  interface BusTrace {
    pts: [number, number][];
    ledX: number;
    ledY: number;
    phase: number;
  }
  const traces: BusTrace[] = [];

  for (let i = 0; i < rowCount; i++) {
    const y = bodyTop + i * (blockH + rowGap);
    const midY = y + Math.round(blockH / 2);

    // Left SPEC clause card (vermilion red accent spine + crisp ink frame)
    g.fillStyle = VELLUM;
    g.fillRect(leftX, y, leftW, blockH);
    g.fillStyle = RED;
    g.fillRect(leftX, y, 7, blockH);
    g.strokeStyle = INK;
    g.lineWidth = 1.5;
    g.strokeRect(leftX + 0.5, y + 0.5, leftW - 1, blockH - 1);

    // Spec title & hash stamp
    g.fillStyle = INK;
    g.font = '10px "Departure Mono", monospace';
    g.fillText(specLabels[i]!, leftX + 14, y + 14);
    g.fillStyle = RED_DARK;
    g.fillText(specHashes[i]!, leftX + 14, y + blockH - 11);

    // Compact red bar-code ticks inside spec card
    for (let b = 0; b < 5; b++) {
      const bw = 4 + ((i * 7 + b * 5) % 9);
      g.fillStyle = b === 0 ? RED : 'rgba(20, 20, 20, 0.25)';
      g.fillRect(leftX + leftW - 12 - b * 8, y + blockH - 14, Math.min(5, bw), 6);
    }

    // Right IMPL module card (dark ink header + dithered structural lines + live LED slot)
    g.fillStyle = INK;
    g.fillRect(rightX, y, rightW, blockH);
    g.fillStyle = VELLUM;
    g.font = '10px "Departure Mono", monospace';
    g.fillText(implLabels[i]!, rightX + 10, y + 14);

    // Code-bar rhythm inside dark module
    const barWidths = [0.58, 0.42, 0.68];
    for (let ln = 0; ln < 2; ln++) {
      const bw = Math.round((rightW - 28) * barWidths[(i + ln) % barWidths.length]!);
      g.fillStyle = ln === 0 ? 'rgba(238, 233, 220, 0.34)' : 'rgba(223, 53, 36, 0.72)';
      g.fillRect(rightX + 10, y + 25 + ln * 8, bw, 3);
    }

    // Orthogonal verification bus connecting SPEC -> IMPL with slight stepped elbow
    const startX = leftX + leftW;
    const endX = rightX;
    const elbowX = Math.round(startX + (endX - startX) * (i === 1 ? 0.5 : i === 0 ? 0.38 : 0.62));
    const endY = midY + (i === 0 ? 4 : i === 2 ? -4 : 0);
    g.strokeStyle = i === 1 ? RED : INK;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(startX, midY + 0.5);
    g.lineTo(elbowX + 0.5, midY + 0.5);
    g.lineTo(elbowX + 0.5, endY + 0.5);
    g.lineTo(endX, endY + 0.5);
    g.stroke();

    // Terminal connector pins
    g.fillStyle = RED;
    g.fillRect(startX - 2, midY - 2, 5, 5);
    g.fillStyle = LIME;
    g.fillRect(endX - 2, endY - 2, 5, 5);

    traces.push({
      pts: [
        [startX, midY],
        [elbowX, midY],
        [elbowX, endY],
        [endX, endY],
      ],
      ledX: rightX + rightW - 14,
      ledY: y + 10,
      phase: i * 0.31 + r() * 0.15,
    });
  }

  // Subtle printmaker grain speckle across vellum
  g.fillStyle = 'rgba(20, 20, 20, 0.055)';
  for (let k = 0; k < 240; k++) {
    g.fillRect(Math.floor(r() * w), Math.floor(r() * h), 1.5, 1.5);
  }

  const sampleTrace = (pts: [number, number][], u: number): [number, number] => {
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
        const t = len > 0 ? dist / len : 0;
        return [
          pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * t,
          pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * t,
        ];
      }
      dist -= len;
    }
    return pts[pts.length - 1]!;
  };

  const draw = (t: number) => {
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(bg, 0, 0, w, h);

    // Animated hash-verification pulses gliding across SPEC -> IMPL traces + live status LEDs
    for (let i = 0; i < traces.length; i++) {
      const tr = traces[i]!;
      const u = (t * 0.42 + tr.phase) % 1;
      const [px0, py0] = sampleTrace(tr.pts, u);
      ctx.fillStyle = u > 0.72 ? LIME : RED;
      ctx.fillRect(Math.round(px0) - 2, Math.round(py0) - 2, 5, 5);

      // Module verification LED lights bright lime as each check pulse lands
      const pulseGlow = u > 0.82 || u < 0.16;
      ctx.fillStyle = pulseGlow ? LIME : 'rgba(201, 240, 58, 0.35)';
      ctx.fillRect(tr.ledX, tr.ledY, 6, 6);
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

// ---- 4. Recessed Living ASCII Wind-Grass Rift (for Schedule piece) ----

function mountGrass({ ctx, canvas, w, h, dpr, seed }: Env): LiveInstance | undefined {
  const cell = 6;
  const fontPx = 11;
  // Overscan the living meadow beyond the aperture so deep window-parallax never clips an edge
  const margin = 8;
  const visCols = Math.ceil(w / cell) + 1;
  const visRows = Math.ceil(h / cell) + 1;
  const cols = visCols + margin * 2;
  const rows = visRows + margin * 2;
  const hill = noise(`b:${seed}:hill`);
  const wind = noise(`b:${seed}:wind`);

  const maskCols = Math.ceil(w / cell);
  const maskRows = Math.ceil(h / cell);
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

  // Precompute stationary cavity depth overlay: paper wall thickness + cast inner drop shadow
  const isHole = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < maskCols && y < maskRows && hole[y * maskCols + x] === 1;

  const rim = document.createElement('canvas');
  rim.width = maskCols;
  rim.height = maskRows;
  const rctx = rim.getContext('2d');
  if (!rctx) return undefined;

  const darkMode = document.documentElement.getAttribute('data-theme') === 'dark';
  const wallTopLeft = darkMode ? '#090908' : '#b7b09d';
  const wallBottomRight = darkMode ? 'rgba(238, 233, 220, 0.16)' : 'rgba(255, 252, 244, 0.42)';

  for (let y = 0; y < maskRows; y++) {
    for (let x = 0; x < maskCols; x++) {
      if (!isHole(x, y)) continue;

      // Immediate top-left cut-paper thickness lip
      const topLeftWall = !isHole(x - 1, y) || !isHole(x, y - 1);
      const bottomRightLip = !isHole(x + 1, y) || !isHole(x, y + 1);

      if (topLeftWall) {
        rctx.fillStyle = wallTopLeft;
        rctx.fillRect(x, y, 1, 1);
        rctx.fillStyle = 'rgba(4, 10, 6, 0.58)';
        rctx.fillRect(x, y, 1, 1);
        continue;
      }

      // Stepped inner drop-shadow cast by the overhanging paper page onto the deep grass floor below
      let shadowAlpha = 0;
      if (!isHole(x - 1, y - 1) || !isHole(x - 2, y - 1) || !isHole(x - 1, y - 2)) {
        shadowAlpha = 0.72;
      } else if (!isHole(x - 2, y - 2) || !isHole(x - 3, y - 2) || !isHole(x - 2, y - 3)) {
        shadowAlpha = 0.46;
      } else if (!isHole(x - 3, y - 3) || !isHole(x - 4, y - 3) || !isHole(x - 3, y - 4)) {
        shadowAlpha = 0.24;
      } else if (!isHole(x - 4, y - 4) || !isHole(x - 5, y - 4)) {
        shadowAlpha = 0.11;
      }

      // Subtle ambient occlusion right along every perimeter edge so the cavity recesses naturally
      const nearAnyEdge =
        !isHole(x + 1, y) || !isHole(x, y + 1) || !isHole(x + 2, y) || !isHole(x, y + 2);
      if (nearAnyEdge) {
        shadowAlpha = Math.max(shadowAlpha, 0.22);
      }

      if (shadowAlpha > 0) {
        rctx.fillStyle = `rgba(3, 10, 5, ${shadowAlpha})`;
        rctx.fillRect(x, y, 1, 1);
      }

      if (bottomRightLip) {
        rctx.fillStyle = wallBottomRight;
        rctx.fillRect(x, y, 1, 1);
      }
    }
  }

  const height = (x: number, y: number) => fbm(hill, x * 0.0042, y * 0.0085, 4);
  const base = new Float32Array(cols * rows);
  const jitter = new Float32Array(cols * rows * 2);
  const stratum = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = (col - margin) * cell;
      const y = (row - margin) * cell;
      const here = height(x, y);
      const slope = here - height(x - 16, y - 20);
      const fine = fbm(hill, x * 0.05 + 40, y * 0.05, 2) - 0.5;
      const i = row * cols + col;
      base[i] = clamp(0.45 + slope * 4.4 + (here - 0.5) * 0.9 + fine * 0.24);
      jitter[i * 2] = (hill(x * 1.7, y * 1.3) - 0.5) * cell * 1.5;
      jitter[i * 2 + 1] = (hill(x * 1.1 + 9, y * 1.9) - 0.5) * cell * 1.5;
      // Split blades into deep undergrowth (0) and sunlit upper tips (1) for real 2-plane parallax depth
      stratum[i] = base[i]! > 0.52 ? 1 : 0;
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

  // Smoothed window-parallax camera looking down through the torn aperture
  let camX = 0;
  let camY = 0;
  const maxShift = (margin - 1.5) * cell;

  const draw = (t: number, pointer: Pointer | null) => {
    // Compute optical parallax shift from viewport scroll + global pointer offset
    const rect = canvas.getBoundingClientRect();
    const vh = Math.max(1, window.innerHeight);
    const vw = Math.max(1, window.innerWidth);
    const scrollNorm = clamp((rect.top + rect.height * 0.5 - vh * 0.5) / vh, -1, 1);
    const ptrNormX = pointer && pointer.x > -5000 ? clamp((rect.left + pointer.x) / vw - 0.5, -0.5, 0.5) : 0;
    const ptrNormY = pointer && pointer.y > -5000 ? clamp((rect.top + pointer.y) / vh - 0.5, -0.5, 0.5) : 0;

    const targetX = clamp(-ptrNormX * 34, -maxShift, maxShift);
    const targetY = clamp(scrollNorm * 32 - ptrNormY * 26, -maxShift, maxShift);
    camX += (targetX - camX) * 0.22;
    camY += (targetY - camY) * 0.22;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Deep recessed meadow floor
    ctx.fillStyle = '#091a0e';
    ctx.fillRect(0, 0, w, h);

    // Subtle recessed sunlit valley radial depth gradient moving with the floor
    const rad = ctx.createRadialGradient(
      w * 0.52 + camX * 0.85,
      h * 0.52 + camY * 0.85,
      18,
      w * 0.5 + camX * 0.85,
      h * 0.5 + camY * 0.85,
      Math.max(w, h) * 0.55,
    );
    rad.addColorStop(0, '#16351d');
    rad.addColorStop(0.65, DEEP);
    rad.addColorStop(1, '#07140b');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);

    const reach = 110;
    const stretch = 1.45;

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const i = row * cols + col;
        const worldX = (col - margin) * cell;
        const worldY = (row - margin) * cell;
        // Deeper undergrowth shifts further (1.0x), upper sunlit tips sit closer to the page (0.64x)
        const depthMul = stratum[i] === 1 ? 0.64 : 1.0;
        const sx = worldX + camX * depthMul + jitter[i * 2]!;
        const sy = worldY + camY * depthMul + jitter[i * 2 + 1]!;
        if (sx < -cell * 2 || sy < -cell * 2 || sx > w + cell * 2 || sy > h + cell * 2) continue;

        const gust = wind(worldX * 0.0038 + t * 0.22, worldY * 0.007 - t * 0.04);
        let angle = 0.38 + (gust - 0.5) * 1.5;
        let light = base[i]! + (gust - 0.5) * 0.24 - (stratum[i] === 0 ? 0.06 : 0);

        if (pointer && pointer.x > -5000) {
          const dx = sx - pointer.x;
          const dy = sy - pointer.y;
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
          sx * dpr,
          sy * dpr,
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

    // Stamp the stationary paper-thickness lip & cast inner cavity shadow over the moving grass
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(rim, 0, 0, canvas.width, canvas.height);

    // Clip everything cleanly to the torn paper aperture
    ctx.globalCompositeOperation = 'destination-in';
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
    document
      .querySelectorAll<HTMLCanvasElement>('canvas[data-life="blob"], canvas[data-life="vine"], canvas[data-life="xeno"], canvas[data-life="grass"]')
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
