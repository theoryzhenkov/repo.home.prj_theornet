// Plant light: the page's own life forms are its light sources.
//
// Every raised object (anything whose computed `--z` elevation is non-zero, see
// styles/elevation.css) casts its hard shadow toward one of the four diagonal
// corners: the one facing away from its nearest light within RANGE px. With no
// light nearby it falls back to the ambient bottom-right. The corner is written
// as `--lx` / `--ly` (±1) on a group root; custom properties inherit, so a
// collage piece and all of its tags always share one direction.
//
// Light points come from the sims themselves (LiveInstance.lights), never from
// reading canvas pixels. The lookup is a brute-force nearest point over a few
// dozen roots x a few dozen lights, every ~1.5 s, i.e. well under 1 ms.

const RANGE = 560;
/** Keep the current corner while its light stays within this range. */
const HOLD_RANGE = RANGE * 1.15;
/** Only flip when another corner's light is clearly nearer (≥30%). */
const SWITCH_RATIO = 0.7;
const INTERVAL_MS = 1500;
/** Lights this close to an axis count as "straight above/left"; keep ambient sign. */
const AXIS_DEADBAND = 8;
/** Only relight groups within this margin of the viewport. */
const VIEW_MARGIN = 400;

/** Corner index: bit 0 = shadow points left, bit 1 = shadow points up. 0 = bottom-right. */
type Corner = 0 | 1 | 2 | 3;
const GROUP_ROOTS = '.piece, .r-plate-wrap';
const FLOATING = '#search-modal, dialog, [role="dialog"], .d-mobile-nav';
const AMBIENT: Corner = 0;

interface LightStats {
  runs: number;
  ms: number;
  roots: number;
  lights: number;
  flips: number;
}

declare global {
  interface Window {
    __light?: LightStats;
  }
}

/** `gather` returns page-space lights as flat [x, y, 0xRRGGBB, ...] triples. */
export function startLighting(gather: () => number[]): void {
  const stats: LightStats = { runs: 0, ms: 0, roots: 0, lights: 0, flips: 0 };
  window.__light = stats;

  let roots: HTMLElement[] = [];
  const corner = new WeakMap<HTMLElement, Corner>();

  // Group roots: a collage .piece (or a relay plate) owns its tags; any other
  // raised element is its own root.
  const scan = () => {
    const found = new Set<HTMLElement>();
    for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
      if (el instanceof SVGElement || el.tagName === 'CANVAS') continue;
      // Modals float above the page's light; they keep the ambient corner.
      if (el.closest(FLOATING)) continue;
      const z = parseFloat(getComputedStyle(el).getPropertyValue('--z'));
      if (!z) continue;
      found.add(el.closest<HTMLElement>(GROUP_ROOTS) ?? el);
    }
    roots = [...found];
    stats.roots = roots.length;
  };

  const setCorner = (root: HTMLElement, next: Corner, lit: boolean, color: number) => {
    const prev = corner.get(root) ?? AMBIENT;
    corner.set(root, next);
    if (prev !== next) stats.flips++;
    root.style.setProperty('--lx', next & 1 ? '-1' : '1');
    root.style.setProperty('--ly', next & 2 ? '-1' : '1');
    // The shadow takes the colour of the light that casts it (styles/elevation.css).
    if (lit) {
      root.style.setProperty('--light-rgb', `${(color >> 16) & 255} ${(color >> 8) & 255} ${color & 255}`);
      root.dataset.lit = 'lit';
    } else {
      root.style.removeProperty('--light-rgb');
      root.dataset.lit = 'ambient';
    }
  };

  const relight = () => {
    const started = performance.now();
    const pts = gather();
    stats.lights = pts.length / 3;
    const viewTop = window.scrollY - VIEW_MARGIN;
    const viewBottom = window.scrollY + window.innerHeight + VIEW_MARGIN;
    const near = [Infinity, Infinity, Infinity, Infinity];
    const tint = [0, 0, 0, 0];

    for (const root of roots) {
      const rect = root.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const left = rect.left + window.scrollX;
      const top = rect.top + window.scrollY;
      const right = left + rect.width;
      const bottom = top + rect.height;
      if (bottom < viewTop || top > viewBottom) continue;
      const cx = (left + right) / 2;
      const cy = (top + bottom) / 2;

      near.fill(Infinity);
      for (let i = 0; i < pts.length; i += 3) {
        const lx = pts[i]!;
        const ly = pts[i + 1]!;
        // Distance from the light to the object's box, not its centre.
        const qx = lx < left ? left : lx > right ? right : lx;
        const qy = ly < top ? top : ly > bottom ? bottom : ly;
        const d = Math.hypot(qx - lx, qy - ly);
        if (d > HOLD_RANGE) continue;
        const dx = cx - lx;
        const dy = cy - ly;
        const c = ((dx < -AXIS_DEADBAND ? 1 : 0) | (dy < -AXIS_DEADBAND ? 2 : 0)) as Corner;
        if (d < near[c]!) {
          near[c] = d;
          tint[c] = pts[i + 2]!;
        }
      }

      let best: Corner = AMBIENT;
      for (let c = 1; c < 4; c++) if (near[c]! < near[best]!) best = c as Corner;
      const current = corner.get(root) ?? AMBIENT;
      let next = current;
      if (near[best]! > RANGE) {
        // Nothing clearly in range: hold a lit corner until its light fades past HOLD_RANGE.
        if (near[current] === Infinity) next = AMBIENT;
      } else if (best !== current && (near[current] === Infinity || near[best]! < near[current]! * SWITCH_RATIO)) {
        next = best;
      }
      // Lit = a light within HOLD_RANGE sits on the side facing away from this
      // corner. (Bottom-right can be lit too, by a light up-left of the object.)
      const lit = near[next]! !== Infinity;
      setCorner(root, next, lit, tint[next]!);
    }

    stats.runs++;
    stats.ms += performance.now() - started;
  };

  let timer: number | undefined;
  const start = () => {
    window.clearInterval(timer);
    timer = window.setInterval(relight, INTERVAL_MS);
  };

  scan();
  relight();
  start();

  let settle: number | undefined;
  const soon = (rescan: boolean) => {
    window.clearTimeout(settle);
    settle = window.setTimeout(() => {
      if (rescan) scan();
      relight();
    }, 200);
  };
  window.addEventListener('scroll', () => soon(false), { passive: true });
  window.addEventListener('resize', () => soon(true));
  window.addEventListener('theor:theme-change', () => soon(true));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) window.clearInterval(timer);
    else {
      relight();
      start();
    }
  });
}
