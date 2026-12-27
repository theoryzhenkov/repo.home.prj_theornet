// The pictures on /projects/relay. Each is drawn on a coarse grid and scaled up,
// and loops through one moment. They carry no words but the agents' names.

import { COLORS } from '@theornet/brand';

const NIGHT = '#141114';
const SHELL = '#1f1a1f';
const CREAM = '#eee9dc';
const DIM = '#5b5458';
const MAGENTA = '#c41e68';
const PLUM = '#560d30';
const RED = '#df3524';
const LEFT = '#f0a01e';
const RIGHT = COLORS.lime;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;

interface Plate {
  ctx: CanvasRenderingContext2D;
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
}

type Point = [number, number];

const clamp = (value: number) => Math.min(1, Math.max(0, value));
/** How far `t` is through the stretch from `start` to `end`, eased. */
const during = (t: number, start: number, end: number) => {
  const u = clamp((t - start) / (end - start));
  return u * u * (3 - 2 * u);
};
/** Rises over `fade` from `start` and falls again before `end`. */
const between = (t: number, start: number, end: number, fade = 0.4) =>
  Math.min(during(t, start, start + fade), 1 - during(t, end - fade, end));

/** The coarse grid. All coordinates are cells. */
class Grid {
  readonly cols: number;
  readonly rows: number;
  private readonly sheet = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;

  constructor(
    private readonly plate: Plate,
    private readonly cell: number,
  ) {
    this.cols = this.sheet.width = Math.ceil(plate.w / cell);
    this.rows = this.sheet.height = Math.ceil(plate.h / cell);
    this.g = this.sheet.getContext('2d')!;
  }

  show(backdrop?: Grid) {
    const { ctx } = this.plate;
    ctx.imageSmoothingEnabled = false;
    const size = [this.cols * this.cell, this.rows * this.cell] as const;
    if (backdrop) ctx.drawImage(backdrop.sheet, 0, 0, ...size);
    ctx.drawImage(this.sheet, 0, 0, ...size);
  }

  clear() {
    this.g.clearRect(0, 0, this.cols, this.rows);
  }

  rect(x: number, y: number, w: number, h: number, color: string) {
    this.g.fillStyle = color;
    this.g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  frame(x: number, y: number, w: number, h: number, color: string, fill = SHELL) {
    this.rect(x, y, w, h, color);
    this.rect(x + 1, y + 1, w - 2, h - 2, fill);
  }

  /** Paints the cells of a box whose density beats the dither pattern. */
  shade(x0: number, y0: number, x1: number, y1: number, color: string, density: (x: number, y: number) => number) {
    this.g.fillStyle = color;
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(this.rows, y1); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(this.cols, x1); x++) {
        if (density(x, y) > (BAYER[(y & 3) * 4 + (x & 3)]! + 0.5) / 16) this.g.fillRect(x, y, 1, 1);
      }
    }
  }

  disc(cx: number, cy: number, r: number, color: string, strength = 1) {
    this.shade(cx - r, cy - r, cx + r + 1, cy + r + 1, color, (x, y) =>
      Math.hypot(x - cx, y - cy) <= r ? strength : 0,
    );
  }

  glow(cx: number, cy: number, r: number, color: string, strength = 1) {
    this.shade(cx - r, cy - r, cx + r + 1, cy + r + 1, color, (x, y) =>
      (1 - Math.hypot(x - cx, y - cy) / r) * strength,
    );
  }

  /** A beam that has reached `reach` of the way from `a` to `b`. */
  beam(a: Point, b: Point, reach: number, width: number, color: string, strength: number, t: number) {
    if (reach <= 0) return;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.hypot(dx, dy);
    const pad = width + 1;
    this.shade(Math.min(a[0], b[0]) - pad, Math.min(a[1], b[1]) - pad, Math.max(a[0], b[0]) + pad, Math.max(a[1], b[1]) + pad, color, (x, y) => {
      const along = ((x - a[0]) * dx + (y - a[1]) * dy) / length;
      const off = Math.abs((x - a[0]) * dy - (y - a[1]) * dx) / length;
      if (along < 0 || along > length * reach || off > width) return 0;
      const ripple = 0.8 + 0.2 * Math.sin(along * 0.5 - t * 9);
      return (1 - (off / width) * 0.7) * strength * ripple;
    });
  }

  path(points: Point[], color: string) {
    points.slice(1).forEach(([x, y], index) => {
      const [px, py] = points[index]!;
      this.rect(Math.min(x, px), Math.min(y, py), Math.abs(x - px) + 1, Math.abs(y - py) + 1, color);
    });
  }

  /** A bright square on the path, with a short tail behind it. */
  packet(points: Point[], u: number, color: string) {
    if (u <= 0 || u >= 1) return;
    for (const [lag, size] of [[0.06, 1], [0.03, 2], [0, 3]] as const) {
      const [x, y] = pointOn(points, Math.max(0, u - lag));
      this.rect(x - (size - 1) / 2, y - (size - 1) / 2, size, size, color);
    }
  }

  /** An agent's eye. `open` goes from 0, asleep, to 1; `look` turns the pupil. */
  eye(cx: number, cy: number, r: number, color: string, open: number, look: Point = [0, 0]) {
    this.disc(cx, cy, r, CREAM);
    this.disc(cx, cy, r - 1, NIGHT);
    const lid = Math.max(0.6, (r - 2) * open);
    this.shade(cx - r, cy - lid, cx + r, cy + lid + 1, color, (x, y) =>
      Math.hypot(x - cx, y - cy) <= r - 2.5 ? 1 : 0,
    );
    if (open > 0.45) {
      const pupil = Math.max(1.5, r * 0.3);
      this.disc(cx + look[0] * r * 0.3, cy + look[1] * r * 0.3, pupil, NIGHT);
      this.rect(cx + look[0] * r * 0.3, cy + look[1] * r * 0.3 - 1, 1, 1, CREAM);
    }
  }

  /** A computer with an agent in it, centred on its screen. */
  computer(cx: number, cy: number, size: number, laptop: boolean, color: string, open: number, look?: Point) {
    const [w, h] = [Math.round(size * 1.5), size];
    const [x, y] = [Math.round(cx - w / 2), Math.round(cy - h / 2)];
    this.frame(x, y, w, h, CREAM);
    if (laptop) {
      this.rect(x - 3, y + h, w + 6, 2, CREAM);
      this.rect(x - 3, y + h + 2, w + 6, 1, DIM);
    } else {
      this.rect(cx - 2, y + h, 4, 3, CREAM);
      this.rect(cx - w * 0.25, y + h + 3, w * 0.5, 1, CREAM);
    }
    const lit = (px: number, py: number) => (1 - Math.hypot(px - cx, py - cy) / size) * 0.6 * open;
    this.shade(x + 1, y + 1, x + w - 1, y + h - 1, color, lit);
    this.eye(Math.round(cx), Math.round(cy), Math.round(size * 0.34), color, open, look);
  }

  hub(cx: number, cy: number, r: number, pulse: number) {
    this.disc(cx, cy, r, CREAM);
    this.disc(cx, cy, r - 1, NIGHT);
    this.disc(cx, cy, r - 2.5, MAGENTA);
    this.rect(cx - 1, cy - 1, 3, 3, pulse > 0 ? CREAM : NIGHT);
  }
}

function pointOn(points: Point[], u: number): Point {
  const lengths = points.slice(1).map(([x, y], index) => Math.hypot(x - points[index]![0], y - points[index]![1]));
  let left = clamp(u) * lengths.reduce((sum, length) => sum + length, 0);
  for (const [index, length] of lengths.entries()) {
    const [from, to] = [points[index]!, points[index + 1]!];
    if (left <= length) return [from[0] + ((to[0] - from[0]) * left) / length, from[1] + ((to[1] - from[1]) * left) / length];
    left -= length;
  }
  return points.at(-1)!;
}

function animate(plate: Plate, cell: number, seconds: number, setup: (grid: Grid, back: Grid) => (t: number, clock: number) => void) {
  const grid = new Grid(plate, cell);
  const back = new Grid(plate, cell);
  back.rect(0, 0, back.cols, back.rows, NIGHT);
  const paint = setup(grid, back);
  const draw = (clock: number) => {
    grid.clear();
    // Without motion, the picture rests on a moment that tells the story.
    paint(clock % seconds, clock);
  };
  draw(seconds * 0.3);
  return { frame: draw };
}

/** The example: one database, wanted by two agents on two computers. */
function story(plate: Plate) {
  const { ctx, canvas, w } = plate;
  const cell = w < 700 ? 3 : 5;
  return animate(plate, cell, 17, (grid, back) => {
    const { cols, rows } = grid;
    const narrow = cols < 170;
    const [cx, dbY] = [Math.round(cols / 2), Math.round(rows * 0.36)];
    const size = Math.round(narrow ? cols * 0.17 : rows * 0.32);
    const spread = narrow ? cols * 0.34 : Math.min(cols * 0.36, 100);
    const [leftX, rightX, agentY] = [Math.round(cx - spread), Math.round(cx + spread), Math.round(rows * 0.42)];
    const hubY = Math.round(rows * 0.84);
    const [dbW, dbH] = [Math.round(size * 0.78), Math.round(size * 1.25)];
    const wireY = agentY + size / 2 + 4;
    const wire = (x: number): Point[] => [[x, wireY], [x, hubY], [cx, hubY]];
    const [leftWire, rightWire] = [wire(leftX), wire(rightX).reverse()];

    back.shade(0, 0, cols, rows, PLUM, (x, y) => 0.62 - Math.hypot((x - cx) / cols, (y - dbY) / rows / 1.3) * 1.25);
    back.shade(0, 0, cols, rows, MAGENTA, (x, y) => 0.5 - Math.hypot((x - cx) / cols, (y - dbY) / rows / 1.2) * 1.9);
    back.path(leftWire, DIM);
    back.path(rightWire, DIM);

    const database = (color: string | null, level: number) => {
      const [x, y] = [cx - dbW / 2, dbY - dbH / 2];
      const lid = Math.max(2, Math.round(dbW * 0.14));
      const inside = (px: number, top: number) => lid * Math.sqrt(Math.max(0, 1 - ((px - cx) / (dbW / 2)) ** 2)) + top;
      const solid = (inset: number, top: number, color: string, strength = 1) =>
        grid.shade(x - 1, y - lid, x + dbW + 1, y + dbH + lid + 1, color, (px, py) => {
          if (Math.abs(px - cx) > dbW / 2 - inset) return 0;
          return py >= 2 * top - inside(px, top) + inset && py <= inside(px, y + dbH) - inset ? strength : 0;
        });
      solid(0, y, CREAM);
      solid(1, y, NIGHT);
      if (color && level > 0) solid(2, y + dbH * (1 - level), color, 0.8);
      for (const share of [0, 1 / 3, 2 / 3]) {
        for (let px = Math.ceil(x); px <= x + dbW; px++) grid.rect(px, inside(px, y + dbH * share), 1, 1, CREAM);
      }
    };

    return (t, clock) => {
      const leftHolds = Math.min(during(t, 0.3, 1.8), 1 - during(t, 9, 10));
      const rightTries = Math.min(during(t, 2.4, 3.6) * 0.62, 1 - during(t, 5.2, 6));
      const rightHolds = Math.min(during(t, 11.8, 13), 1 - during(t, 16, 16.8));
      const told = between(t, 4.9, 6.2);
      const woken = during(t, 11.2, 11.6);
      const rightOpen = t < 5.8 ? 1 : Math.max(0.12, 1 - during(t, 5.8, 6.8), woken);

      const edge = dbW / 2 + 1;
      const [from, to] = [size * 0.75 + 1, edge];
      grid.beam([leftX + from, agentY], [cx - to, dbY], leftHolds, narrow ? 3 : 5, LEFT, 0.85, clock);
      grid.beam([rightX - from, agentY], [cx + to, dbY], Math.max(rightTries, rightHolds), narrow ? 3 : 5, RIGHT, rightHolds > 0 ? 0.85 : 0.5, clock);

      const holder = rightHolds > 0 ? RIGHT : LEFT;
      grid.glow(cx, dbY, dbH * 0.95, holder, Math.max(leftHolds, rightHolds) * 0.5);
      database(holder, Math.max(leftHolds, rightHolds));

      // relay tells the second agent who is there, and later that they have left.
      grid.packet(rightWire, (t - 3.9) / 1.1, LEFT);
      grid.packet(leftWire, (t - 9.3) / 0.9, CREAM);
      grid.packet(rightWire, (t - 10.2) / 1, CREAM);
      grid.hub(cx, hubY, narrow ? 5 : 6, between(t, 3.6, 4.4, 0.1) + between(t, 10, 10.6, 0.1));

      grid.computer(leftX, agentY, size, false, LEFT, 1, [leftHolds > 0.5 ? 1 : 0, 0]);
      grid.computer(rightX, agentY, size, true, RIGHT, rightOpen, [told > 0 ? 0 : -1, told]);
      grid.show(back);

      ctx.font = `${narrow ? 22 : 33}px "Departure Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const nameY = (agentY - size / 2 - 2) * cell;
      ctx.fillStyle = LEFT;
      ctx.fillText((canvas.dataset.left ?? '').toUpperCase(), leftX * cell, nameY);
      ctx.fillStyle = RIGHT;
      ctx.fillText((canvas.dataset.right ?? '').toUpperCase(), rightX * cell, nameY);
    };
  });
}

/** Two patterns drift over the same field of things, and meet. */
function holds(plate: Plate) {
  return animate(plate, 4, 10, (grid, back) => {
    const { cols, rows } = grid;
    const r = rows * 0.4;
    const step = 8;
    const items: Point[] = [];
    for (let y = (rows % step) / 2 + 1; y < rows - 4; y += step) {
      for (let x = (cols % step) / 2 + 1; x < cols - 4; x += step) items.push([Math.round(x), Math.round(y)]);
    }
    for (const [x, y] of items) back.frame(x, y, 5, 5, DIM, NIGHT);
    return (t, clock) => {
      const near = between(t, 0.5, 9.5, 2.4);
      const left: Point = [cols * (0.2 + 0.18 * near), rows * 0.46];
      const right: Point = [cols * (0.8 - 0.18 * near), rows * 0.56];
      grid.disc(...left, r, LEFT, 0.22);
      grid.disc(...right, r, RIGHT, 0.22);
      for (const [x, y] of items) {
        const covers = ([cx, cy]: Point) => Math.hypot(x + 2 - cx, y + 2 - cy) < r;
        const [a, b] = [covers(left), covers(right)];
        if (a && b) grid.rect(x, y, 5, 5, Math.sin(clock * 5) > 0 ? CREAM : MAGENTA);
        else if (a || b) grid.rect(x, y, 5, 5, a ? LEFT : RIGHT);
      }
      grid.show(back);
    };
  });
}

/** A question goes over, an answer comes back. */
function messages(plate: Plate) {
  return animate(plate, 4, 8, (grid, back) => {
    const { cols, rows } = grid;
    const r = Math.round(rows * 0.2);
    const [left, right]: [Point, Point] = [[Math.round(cols * 0.2), Math.round(rows * 0.5)], [Math.round(cols * 0.8), Math.round(rows * 0.5)]];
    back.glow(cols / 2, rows / 2, cols * 0.5, PLUM, 0.8);
    const letter = (u: number, up: boolean, color: string) => {
      if (u <= 0 || u >= 1) return;
      const span = right[0] - left[0] - r * 2 - 18;
      const x = left[0] + r + 9 + span * (up ? u : 1 - u);
      const y = rows / 2 + Math.sin(u * Math.PI) * rows * 0.26 * (up ? -1 : 1);
      grid.frame(x - 8, y - 5, 17, 11, color, NIGHT);
      for (let i = 0; i < 8; i++) {
        grid.rect(x - 8 + i, y - 5 + i * 0.75, 1, 1, color);
        grid.rect(x + 8 - i, y - 5 + i * 0.75, 1, 1, color);
      }
    };
    return (t) => {
      const [asked, answered] = [during(t, 0.6, 2.6), during(t, 4, 6)];
      grid.glow(...left, r * 2.4, LEFT, 0.5);
      grid.glow(...right, r * 2.4, RIGHT, asked > 0.9 ? 0.5 : 0.2);
      grid.eye(...left, r, LEFT, 1, [1, answered > 0 && answered < 1 ? 0.6 : 0]);
      grid.eye(...right, r, RIGHT, asked > 0.9 ? 1 : 0.35 + asked * 0.3, [-1, 0]);
      letter(asked, true, LEFT);
      letter(answered, false, RIGHT);
      grid.show(back);
    };
  });
}

/** Two agents write to one value: the first lands, the stale one bounces. */
function state(plate: Plate) {
  return animate(plate, 4, 9, (grid, back) => {
    const { cols, rows } = grid;
    const [cx, w, h] = [Math.round(cols / 2), Math.round(cols * 0.32), Math.round(rows * 0.13)];
    const x = cx - Math.round(w / 2);
    const slot = (index: number) => Math.round(rows * 0.74) - index * (h + 2);
    back.glow(cx, rows * 0.55, cols * 0.46, PLUM, 0.8);
    back.rect(x - 4, slot(0) + h + 1, w + 8, 2, CREAM);
    const block = (left: number, top: number, color: string) => {
      grid.frame(left, top, w, h, CREAM, NIGHT);
      grid.shade(left + 1, top + 1, left + w - 1, top + h - 1, color, () => 0.75);
    };
    return (t) => {
      block(x, slot(0), MAGENTA);
      block(x, slot(1), RIGHT);
      const away = cols * 0.5;
      const land = during(t, 0.6, 2.2);
      block(x - away * (1 - land), slot(2) - (h + 4) * (1 - during(t, 1.8, 2.4)), LEFT);
      const reach = during(t, 2.8, 4) - during(t, 4.1, 5.2);
      if (reach > 0) block(x + w + 1 + away * (1 - reach), slot(2), t > 4 ? RED : RIGHT);
      if (t > 4 && t < 4.4) grid.rect(x + w - 1, slot(2) - 3, 2, h + 6, RED);
      // It reads the new value first, and then its write lands on top.
      const again = during(t, 6, 7.4);
      if (again > 0) block(x + away * (1 - again), slot(3), RIGHT);
      grid.show(back);
    };
  });
}

/** An agent sleeps while work goes on, and wakes when its part is done. */
function watches(plate: Plate) {
  return animate(plate, 4, 9, (grid, back) => {
    const { cols, rows } = grid;
    const r = Math.round(rows * 0.24);
    const eye: Point = [Math.round(cols * 0.24), Math.round(rows / 2)];
    const [x, w, h] = [Math.round(cols * 0.52), Math.round(cols * 0.4), 9];
    const top = (index: number) => Math.round(rows * 0.5 + (index - 1.5) * 18 - h / 2);
    const watched = 2;
    const wire: Point[] = [[x - 2, top(watched) + 4], [cols * 0.45, top(watched) + 4], [cols * 0.45, eye[1]], [eye[0] + r + 2, eye[1]]];
    back.glow(...eye, cols * 0.4, PLUM, 0.8);
    back.path(wire.map(([px, py]): Point => [Math.round(px), Math.round(py)]), DIM);
    return (t, clock) => {
      const done = t > 5;
      [0.35, 0.8, 1, 0.55].forEach((share, index) => {
        const own = index === watched;
        const progress = own ? clamp(t / 5) : clamp(share * (0.6 + t * 0.045));
        grid.frame(x, top(index), w, h, own ? CREAM : DIM, NIGHT);
        const color = own ? (done ? RIGHT : LEFT) : DIM;
        grid.shade(x + 2, top(index) + 2, x + 2 + (w - 4) * progress, top(index) + h - 2, color, () => 0.9);
      });
      grid.packet(wire, (t - 5) / 0.8, RIGHT);
      const awake = Math.min(during(t, 5.8, 6.1), 1 - during(t, 8.4, 8.9));
      grid.glow(...eye, r * 2, RIGHT, awake * 0.5);
      grid.eye(...eye, r, RIGHT, Math.max(0.1 + 0.05 * Math.sin(clock * 2), awake), [1, 0]);
      grid.show(back);
    };
  });
}

/** Three computers around a hub. One loses its link, and catches up later. */
function machines(plate: Plate) {
  return animate(plate, 4, 11, (grid, back) => {
    const { cols, rows } = grid;
    const hub: Point = [Math.round(cols * 0.5), Math.round(rows * 0.5)];
    const size = Math.round(rows * 0.26);
    const seats: { at: Point; laptop: boolean; color: string }[] = [
      { at: [Math.round(cols * 0.17), Math.round(rows * 0.5)], laptop: false, color: LEFT },
      { at: [Math.round(cols * 0.82), Math.round(rows * 0.25)], laptop: true, color: RIGHT },
      { at: [Math.round(cols * 0.82), Math.round(rows * 0.74)], laptop: false, color: '#5c73ff' },
    ];
    const wires = seats.map(({ at }): Point[] => {
      const bend = Math.round((at[0] + hub[0]) / 2);
      return [at, [bend, at[1]], [bend, hub[1]], hub];
    });
    back.glow(...hub, cols * 0.5, PLUM, 0.9);
    back.glow(...hub, cols * 0.28, MAGENTA, 0.8);
    return (t, clock) => {
      const away = t > 3 && t < 7;
      wires.forEach((wire, index) => {
        const cut = index === 1 && away;
        grid.path(wire, cut ? PLUM : CREAM);
        if (cut) return;
        const rush = index === 1 && t >= 7 && t < 9 ? 3 : 1;
        const u = (clock * 0.45 * rush + index * 0.3) % 1;
        grid.packet(wire, u, seats[index]!.color);
        grid.packet(wire, 1 - ((u + 0.5) % 1), CREAM);
      });
      if (away) {
        const [, bend, corner] = wires[1]!;
        const [x, y] = [bend![0], Math.round((bend![1] + corner![1]) / 2) + 2];
        for (let i = -4; i <= 4; i++) {
          grid.rect(x + i, y + i, 2, 1, RED);
          grid.rect(x + i, y - i, 2, 1, RED);
        }
      }
      grid.hub(...hub, 8, Math.sin(clock * 4));
      seats.forEach(({ at, laptop, color }, index) => {
        grid.computer(...at, size, laptop, color, 1, index === 1 && away ? [0, 0.8] : [Math.sign(hub[0] - at[0]), 0]);
      });
      grid.show(back);
    };
  });
}

export const RELAY_PLATES = { story, holds, messages, state, watches, machines };
