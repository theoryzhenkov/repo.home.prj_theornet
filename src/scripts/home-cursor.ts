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
  let mode: 'rest' | 'wrap' | 'scan' = 'rest';

  const current: Box = { x: -200, y: -200, w: REST_SIZE, h: REST_SIZE };
  const target: Box = { x: -200, y: -200, w: REST_SIZE, h: REST_SIZE };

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
    mode = match.dataset.cursor === 'scan' ? 'scan' : 'wrap';
  };

  const measureTarget = (el: HTMLElement): { rect: Box; padX: number; padY: number } | null => {
    // Inline prose links (which may wrap across multiple lines): lock onto the
    // specific line fragment under the pointer and stay flush with the link's
    // static internal horizontal padding so borders never hit adjacent punctuation.
    if (el.closest('.d-who-content') && el.tagName === 'A') {
      const rects = Array.from(el.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
      if (rects.length > 0) {
        const hit =
          rects.find(
            (r) =>
              pointerX >= r.left - 4 &&
              pointerX <= r.right + 4 &&
              pointerY >= r.top - 4 &&
              pointerY <= r.bottom + 4,
          ) ??
          rects.reduce((best, r) => {
            const dist = Math.hypot(
              pointerX - clamp(pointerX, r.left, r.right),
              pointerY - clamp(pointerY, r.top, r.bottom),
            );
            const bestDist = Math.hypot(
              pointerX - clamp(pointerX, best.left, best.right),
              pointerY - clamp(pointerY, best.top, best.bottom),
            );
            return dist < bestDist ? r : best;
          });
        return {
          rect: { x: hit.left, y: hit.top, w: hit.width, h: hit.height },
          padX: 0,
          padY: 2,
        };
      }
    }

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
    cross.classList.toggle('is-locked', mode === 'wrap');
    cross.classList.toggle('is-pressed', pressed);
  };

  const render = () => {
    if (visible && !overTextInput) {
      computeTarget();
      syncClasses();

      const k = reduced ? 1 : mode === 'wrap' ? 0.3 : 0.42;
      current.x += (target.x - current.x) * k;
      current.y += (target.y - current.y) * k;
      current.w += (target.w - current.w) * k;
      current.h += (target.h - current.h) * k;

      reticle.style.transform = `translate3d(${current.x.toFixed(2)}px, ${current.y.toFixed(2)}px, 0)`;
      reticle.style.width = `${current.w.toFixed(2)}px`;
      reticle.style.height = `${current.h.toFixed(2)}px`;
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
  });

  window.addEventListener('blur', () => {
    pressed = false;
    setVisible(false);
  });

  requestAnimationFrame(render);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initHomeCursor);
} else {
  initHomeCursor();
}
