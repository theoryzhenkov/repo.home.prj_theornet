const ACTIVE_SELECTOR = 'a, button, [role="button"], [data-cursor]';
const TEXT_INPUT_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const REST_SIZE = 20;
const SCAN_SIZE = 34;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function initHomeCursor() {
  // Only enable on desktop-like fine pointers; keep touch devices completely native.
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    return;
  }

  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const reticle = document.createElement('div');
  reticle.className = 't-reticle';
  reticle.setAttribute('aria-hidden', 'true');
  reticle.innerHTML = `
    <i class="t-corner t-tl"></i>
    <i class="t-corner t-tr"></i>
    <i class="t-corner t-bl"></i>
    <i class="t-corner t-br"></i>
  `;

  const cross = document.createElement('div');
  cross.className = 't-cross';
  cross.setAttribute('aria-hidden', 'true');

  document.body.append(reticle, cross);

  let pointerX = -200;
  let pointerY = -200;
  let visible = false;
  let pressed = false;
  let overTextInput = false;
  let activeEl: HTMLElement | null = null;
  let mode: 'rest' | 'wrap' | 'scan' | 'inline' = 'rest';
  let shutter = 0; // 0 = open reticle, 1 = folded shut into crosshair
  let shutterDir: 'closing' | 'opening' = 'opening';
  let lastFrame = performance.now();

  const current: Box = { x: -200, y: -200, w: REST_SIZE, h: REST_SIZE };
  const target: Box = { x: -200, y: -200, w: REST_SIZE, h: REST_SIZE };

  const SHUTTER_CLOSE_MS = 260;
  const SHUTTER_OPEN_MS = 220;

  const easeInOutCubic = (t: number): number =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

  const evalShutter = (t: number, dir: 'closing' | 'opening'): { size: number; angle: number } => {
    if (dir === 'closing') {
      // Phase 1 (0 -> 0.24): crisp outward unlock kick (20px -> 27px) so the eye
      // catches the frame before it clamps shut.
      // Phase 2 (0.24 -> 1): mechanical 45deg quarter-turn aperture collapse into +.
      if (t <= 0.24) {
        const p = easeOutCubic(t / 0.24);
        return {
          size: REST_SIZE + 7 * p,
          angle: 10 * p,
        };
      }
      const p = easeInOutCubic((t - 0.24) / 0.76);
      return {
        size: (REST_SIZE + 7) * (1 - p),
        angle: 10 + 35 * p,
      };
    }

    // Opening (t goes 1 -> 0, so openProgress = 1 - t goes 0 -> 1):
    // Unfold out from the crosshair with a subtle mechanical settle.
    const open = 1 - t;
    const overshoot = open < 0.75 ? easeOutCubic(open / 0.75) * 23 : 23 - easeInOutCubic((open - 0.75) / 0.25) * 3;
    return {
      size: overshoot,
      angle: 45 * (1 - easeOutCubic(open)),
    };
  };

  const applyVisibility = () => {
    const show = visible && !overTextInput;
    reticle.classList.toggle('is-visible', show);
    cross.classList.toggle('is-visible', show);
    root.classList.toggle('has-custom-cursor', show);
  };

  const setVisible = (next: boolean) => {
    visible = next;
    applyVisibility();
  };

  const resolveHoverTarget = (el: Element | null) => {
    if (!el) {
      activeEl = null;
      overTextInput = false;
      mode = 'rest';
      return;
    }

    if (el.closest(TEXT_INPUT_SELECTOR)) {
      activeEl = null;
      overTextInput = true;
      mode = 'rest';
      applyVisibility();
      return;
    }

    if (overTextInput) {
      overTextInput = false;
      applyVisibility();
    }

    const match = el.closest<HTMLElement>(ACTIVE_SELECTOR);
    if (!match) {
      activeEl = null;
      mode = 'rest';
      return;
    }

    activeEl = match;
    if (match.dataset.cursor === 'scan') {
      mode = 'scan';
    } else if (match.tagName === 'A' && match.closest('.d-who-content')) {
      mode = 'inline';
    } else {
      mode = 'wrap';
    }
  };

  const measureTarget = (el: HTMLElement): { rect: Box; padX: number; padY: number } | null => {
    const base = el.getBoundingClientRect();
    if (base.width <= 0 || base.height <= 0) return null;

    // Collage pieces have protruding rotated tags (figcaption): wrap the union
    // of the artwork and its tag so the reticle border never cuts across the tag.
    if (el.classList.contains('piece')) {
      let left = base.left;
      let top = base.top;
      let right = base.right;
      let bottom = base.bottom;
      const caption = el.querySelector<HTMLElement>('figcaption');
      if (caption) {
        const c = caption.getBoundingClientRect();
        if (c.width > 0 && c.height > 0) {
          left = Math.min(left, c.left);
          top = Math.min(top, c.top);
          right = Math.max(right, c.right);
          bottom = Math.max(bottom, c.bottom);
        }
      }
      // Account for hard drop shadow on engraved piece.
      if (el.classList.contains('p-engrave')) {
        right += 10;
        bottom += 10;
      }
      const w = right - left;
      const h = bottom - top;
      const pad = clamp(Math.min(w, h) * 0.045, 10, 16);
      return { rect: { x: left, y: top, w, h }, padX: pad, padY: pad };
    }

    // Scale offset by the shortest dimension (minSide) with a clean floor & cap.
    const minSide = Math.min(base.width, base.height);
    if (el.closest('.d-rail-family')) {
      return { rect: { x: base.left, y: base.top, w: base.width, h: base.height }, padX: 3, padY: 3 };
    }

    const padX = clamp(minSide * 0.26, 5, 16);
    const padY = clamp(minSide * 0.22, 4, 14);
    // Tactile controls carry a 3-4px bottom-right offset shadow; include it cleanly.
    const shadow =
      el.classList.contains('key') ? 4 : el.classList.contains('d-tag') || el.classList.contains('d-search-btn') ? 3 : 0;

    return {
      rect: {
        x: base.left,
        y: base.top,
        w: base.width + shadow,
        h: base.height + shadow,
      },
      padX,
      padY,
    };
  };

  const computeTarget = () => {
    if (mode === 'wrap' && activeEl && activeEl.isConnected) {
      const measured = measureTarget(activeEl);
      if (measured) {
        const { rect, padX, padY } = measured;
        const squeeze = pressed ? -2 : 0;
        target.x = rect.x - padX - squeeze;
        target.y = rect.y - padY - squeeze;
        target.w = rect.w + (padX + squeeze) * 2;
        target.h = rect.h + (padY + squeeze) * 2;
        return;
      }
    }

    if (mode === 'inline') {
      // Fold the reticle smoothly into the center crosshair (0x0 shutter close).
      target.x = pointerX;
      target.y = pointerY;
      target.w = 0;
      target.h = 0;
      return;
    }

    const size = (mode === 'scan' ? SCAN_SIZE : REST_SIZE) + (pressed ? -4 : 0);
    target.x = pointerX - size / 2;
    target.y = pointerY - size / 2;
    target.w = size;
    target.h = size;
  };

  const syncClasses = () => {
    const tone = activeEl?.dataset.cursorTone || '';
    reticle.classList.toggle('is-locked', mode === 'wrap');
    reticle.classList.toggle('is-scan', mode === 'scan');
    reticle.classList.toggle('is-pressed', pressed);
    reticle.classList.toggle('is-tone-lime', tone === 'lime');
    cross.classList.toggle('is-locked', mode === 'wrap' || mode === 'inline');
    cross.classList.toggle('is-pressed', pressed);
  };

  const render = (now: number) => {
    const dt = Math.min(40, Math.max(1, now - lastFrame));
    lastFrame = now;

    if (visible && !overTextInput) {
      computeTarget();
      syncClasses();

      const alpha = (rate60: number) => (reduced ? 1 : 1 - Math.pow(1 - rate60, dt / 16.667));
      let angle = 0;
      let collapsed = false;

      if (mode === 'inline') {
        shutterDir = 'closing';
        shutter = reduced ? 1 : Math.min(1, shutter + dt / SHUTTER_CLOSE_MS);
        const s = evalShutter(shutter, 'closing');
        angle = s.angle;
        // Keep the closing shutter symmetrically centered on the crosshair.
        const cx = current.x + current.w / 2;
        const cy = current.y + current.h / 2;
        const kPos = alpha(0.62);
        const nextCx = cx + (pointerX - cx) * kPos;
        const nextCy = cy + (pointerY - cy) * kPos;
        current.w = s.size;
        current.h = s.size;
        current.x = nextCx - s.size / 2;
        current.y = nextCy - s.size / 2;
        collapsed = shutter >= 0.995 || s.size < 1.2;
      } else if (mode === 'rest' && shutter > 0) {
        shutterDir = 'opening';
        shutter = reduced ? 0 : Math.max(0, shutter - dt / SHUTTER_OPEN_MS);
        const s = evalShutter(shutter, 'opening');
        angle = s.angle;
        const cx = current.x + current.w / 2;
        const cy = current.y + current.h / 2;
        const kPos = alpha(0.62);
        const nextCx = cx + (pointerX - cx) * kPos;
        const nextCy = cy + (pointerY - cy) * kPos;
        current.w = s.size;
        current.h = s.size;
        current.x = nextCx - s.size / 2;
        current.y = nextCy - s.size / 2;
        collapsed = s.size < 1.2;
      } else {
        shutter = 0;
        const k = alpha(mode === 'wrap' ? 0.28 : 0.42);
        current.x += (target.x - current.x) * k;
        current.y += (target.y - current.y) * k;
        current.w += (target.w - current.w) * k;
        current.h += (target.h - current.h) * k;
      }

      reticle.classList.toggle('is-collapsed', collapsed);

      // Keep corners fixed at 7px for all resting/wrapped sizes, folding cleanly
      // down to 0 only as the shutter closes into the crosshair below 17.5px.
      const corner = Math.min(7, Math.max(0, Math.min(current.w, current.h) * 0.4));
      reticle.style.setProperty('--corner', `${corner.toFixed(2)}px`);
      reticle.style.transform =
        angle > 0.05
          ? `translate3d(${current.x.toFixed(2)}px, ${current.y.toFixed(2)}px, 0) rotate(${angle.toFixed(2)}deg)`
          : `translate3d(${current.x.toFixed(2)}px, ${current.y.toFixed(2)}px, 0)`;
      reticle.style.width = `${Math.max(0, current.w).toFixed(2)}px`;
      reticle.style.height = `${Math.max(0, current.h).toFixed(2)}px`;
      cross.style.transform = `translate3d(${pointerX.toFixed(1)}px, ${pointerY.toFixed(1)}px, 0)`;
    }
    requestAnimationFrame(render);
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      const firstShow = !visible;
      pointerX = e.clientX;
      pointerY = e.clientY;
      if (firstShow) {
        shutter = 0;
        current.x = pointerX - REST_SIZE / 2;
        current.y = pointerY - REST_SIZE / 2;
        current.w = REST_SIZE;
        current.h = REST_SIZE;
      }
      setVisible(true);
      resolveHoverTarget(document.elementFromPoint(pointerX, pointerY));
    },
    { passive: true },
  );

  window.addEventListener('pointerdown', (e) => {
    pressed = true;
    pointerX = e.clientX;
    pointerY = e.clientY;
    resolveHoverTarget(document.elementFromPoint(pointerX, pointerY));
  });

  window.addEventListener('pointerup', () => {
    pressed = false;
  });

  window.addEventListener(
    'scroll',
    () => {
      if (!visible || overTextInput) return;
      resolveHoverTarget(document.elementFromPoint(pointerX, pointerY));
    },
    { passive: true },
  );

  document.documentElement.addEventListener('mouseleave', () => {
    setVisible(false);
    activeEl = null;
    mode = 'rest';
    shutter = 0;
  });

  window.addEventListener('blur', () => {
    pressed = false;
    setVisible(false);
    shutter = 0;
  });

  requestAnimationFrame(render);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initHomeCursor);
} else {
  initHomeCursor();
}
