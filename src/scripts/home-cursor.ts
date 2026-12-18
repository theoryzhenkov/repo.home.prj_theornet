const ACTIVE_SELECTOR = 'a, button, summary, th[data-sortable="true"], [role="button"], [data-cursor]';
const NATIVE_CURSOR_SELECTOR =
  'input, textarea, select, [contenteditable="true"], .graph-stage, .popup-titlebar';
const INLINE_CONTAINER_SELECTOR =
  '.d-who-content, .relay-prose, .prose, .note-content, .backlinks-snippet, .preview-prose, .article-lede, .sidenote';
const INLINE_EXCLUDE_SELECTOR =
  '.external-link-card, .ct-title-link, .ct-external-link, .notes-feed-profile, .notes-feed-tag, .note-date, .note-thread-label, .note-action, .key, .d-tag, .toc-entry, .metadata-link, .backlinks-entry-link, .popup-titlebar-link, .footnote-ref, .footnote-backref';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const REST_SIZE = 20;
const SCAN_SIZE = 34;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const isInlineProseLink = (el: HTMLElement): boolean =>
  el.tagName === 'A' &&
  Boolean(el.closest(INLINE_CONTAINER_SELECTOR)) &&
  !el.matches(INLINE_EXCLUDE_SELECTOR) &&
  !el.closest('.content-table-wrapper, .external-links, .notes-feed-toolbar, .notes-feed-tags, .note-meta, .note-actions');

export function initHomeCursor() {
  // Only enable on desktop-like fine pointers; keep touch devices completely native.
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    return;
  }
  if (document.querySelector('.t-reticle')) {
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
  let inlinePhase: 'idle' | 'entering' | 'leaving' = 'idle';
  let inlineEl: HTMLElement | null = null;
  let selectedInlineEl: HTMLElement | null = null;
  let inlineT = 0;
  let inlineFrom: Box = { x: -200, y: -200, w: REST_SIZE, h: REST_SIZE };
  let lastFrame = performance.now();

  const current: Box = { x: -200, y: -200, w: REST_SIZE, h: REST_SIZE };
  const target: Box = { x: -200, y: -200, w: REST_SIZE, h: REST_SIZE };

  const INLINE_ENTER_MS = 165;
  const INLINE_LEAVE_MS = 155;

  const setSelectedInline = (el: HTMLElement | null) => {
    if (selectedInlineEl === el) return;
    if (selectedInlineEl) {
      selectedInlineEl.classList.remove('is-cursor-selected');
    }
    selectedInlineEl = el;
    if (selectedInlineEl) {
      selectedInlineEl.classList.add('is-cursor-selected');
    }
  };

  const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  const lerpBox = (a: Box, b: Box, t: number): Box => ({
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    w: lerp(a.w, b.w, t),
    h: lerp(a.h, b.h, t),
  });

  const measureInlineRect = (el: HTMLElement): Box | null => {
    const rects = Array.from(el.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
    if (rects.length === 0) {
      const b = el.getBoundingClientRect();
      return b.width > 0 && b.height > 0 ? { x: b.left, y: b.top, w: b.width, h: b.height } : null;
    }
    let best = rects[0];
    let bestDist = Infinity;
    for (const r of rects) {
      const dx = pointerX < r.left ? r.left - pointerX : pointerX > r.right ? pointerX - r.right : 0;
      const dy = pointerY < r.top ? r.top - pointerY : pointerY > r.bottom ? pointerY - r.bottom : 0;
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        best = r;
      }
    }
    return { x: best.left, y: best.top, w: best.width, h: best.height };
  };

  const clearInlineStyle = () => {
    reticle.classList.remove('is-inline');
    reticle.style.backgroundColor = '';
    reticle.style.opacity = '';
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

    if (el.closest(NATIVE_CURSOR_SELECTOR)) {
      activeEl = null;
      overTextInput = true;
      mode = 'rest';
      setSelectedInline(null);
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
    } else if (isInlineProseLink(match)) {
      mode = 'inline';
    } else {
      mode = 'wrap';
    }
  };

  const measureTarget = (el: HTMLElement): { rect: Box; padX: number; padY: number } | null => {
    const base = el.getBoundingClientRect();
    if (base.width <= 0 || base.height <= 0) return null;

    // Collage pieces have protruding rotated tags (figcaption + tossed .piece-tags):
    // wrap the union of the artwork and all labels so the reticle never cuts across a tag.
    if (el.classList.contains('piece')) {
      let left = base.left;
      let top = base.top;
      let right = base.right;
      let bottom = base.bottom;
      const labels = el.querySelectorAll<HTMLElement>('figcaption, .piece-tags, .piece-tags .d-chip');
      for (const lbl of labels) {
        const c = lbl.getBoundingClientRect();
        if (c.width > 0 && c.height > 0) {
          left = Math.min(left, c.left);
          top = Math.min(top, c.top);
          right = Math.max(right, c.right);
          bottom = Math.max(bottom, c.bottom);
        }
      }
      // Account for hard drop shadow on engraved, special & relay pieces.
      if (el.classList.contains('p-engrave')) {
        right += 10;
        bottom += 10;
      } else if (el.classList.contains('p-special') || el.classList.contains('p-relay')) {
        right += 8;
        bottom += 8;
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
    // Tactile controls carry a 2-4px bottom-right offset shadow; include it cleanly.
    const shadow =
      el.classList.contains('key')
        ? 4
        : el.classList.contains('d-tag') || el.classList.contains('external-link-card')
          ? 3
          : el.classList.contains('d-search-btn') || el.classList.contains('d-theme-btn') || el.classList.contains('d-mobile-trigger')
            ? 2
            : 0;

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
      let collapsed = false;

      if (mode === 'inline' && activeEl && activeEl.isConnected) {
        const inlineRect = measureInlineRect(activeEl);
        if (inlineRect) {
          if (inlinePhase !== 'entering' || activeEl !== inlineEl) {
            setSelectedInline(null);
            inlinePhase = 'entering';
            inlineEl = activeEl;
            inlineFrom = { ...current };
            inlineT = 0;
          }
          inlineT = reduced ? 1 : Math.min(1, inlineT + dt / INLINE_ENTER_MS);
          // Expand swiftly to the exact link bounds over the first 78% of the morph,
          // then hand off seamlessly to the link's solid cobalt terminal selection.
          const expandP = easeOutCubic(Math.min(1, inlineT / 0.78));
          const next = lerpBox(inlineFrom, inlineRect, expandP);
          current.x = next.x;
          current.y = next.y;
          current.w = next.w;
          current.h = next.h;

          if (inlineT >= 0.72) {
            setSelectedInline(activeEl);
          }

          if (inlineT >= 1) {
            collapsed = true;
            clearInlineStyle();
          } else {
            const cobaltRgb = getComputedStyle(root).getPropertyValue('--cobalt-rgb').trim() || '36, 56, 245';
            const fillAlpha = 0.14 + 0.3 * expandP;
            const opacity = inlineT <= 0.72 ? 1 : Math.max(0, 1 - (inlineT - 0.72) / 0.28);
            reticle.classList.add('is-inline');
            reticle.style.backgroundColor = `rgba(${cobaltRgb}, ${fillAlpha.toFixed(3)})`;
            reticle.style.opacity = opacity.toFixed(3);
          }
        }
      } else if (mode === 'rest' && inlinePhase !== 'idle') {
        if (inlinePhase === 'entering') {
          setSelectedInline(null);
          inlinePhase = 'leaving';
          inlineEl = null;
          inlineFrom = { ...current };
          inlineT = 0;
        }
        inlineT = reduced ? 1 : Math.min(1, inlineT + dt / INLINE_LEAVE_MS);
        const p = easeOutCubic(inlineT);
        const next = lerpBox(inlineFrom, target, p);
        current.x = next.x;
        current.y = next.y;
        current.w = next.w;
        current.h = next.h;

        if (inlineT >= 1) {
          inlinePhase = 'idle';
          clearInlineStyle();
        } else {
          const cobaltRgb = getComputedStyle(root).getPropertyValue('--cobalt-rgb').trim() || '36, 56, 245';
          const fillAlpha = 0.42 * (1 - p);
          reticle.classList.add('is-inline');
          reticle.style.backgroundColor = `rgba(${cobaltRgb}, ${fillAlpha.toFixed(3)})`;
          reticle.style.opacity = '1';
        }
      } else {
        if (inlinePhase !== 'idle' || selectedInlineEl) {
          setSelectedInline(null);
          inlinePhase = 'idle';
          inlineEl = null;
          clearInlineStyle();
        }
        const k = alpha(mode === 'wrap' ? 0.28 : 0.42);
        current.x += (target.x - current.x) * k;
        current.y += (target.y - current.y) * k;
        current.w += (target.w - current.w) * k;
        current.h += (target.h - current.h) * k;
      }

      reticle.classList.toggle('is-collapsed', collapsed);
      reticle.style.transform = `translate3d(${current.x.toFixed(2)}px, ${current.y.toFixed(2)}px, 0)`;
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
        inlinePhase = 'idle';
        inlineEl = null;
        clearInlineStyle();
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
    setSelectedInline(null);
    inlinePhase = 'idle';
    inlineEl = null;
    clearInlineStyle();
  });

  window.addEventListener('blur', () => {
    pressed = false;
    setVisible(false);
    setSelectedInline(null);
    inlinePhase = 'idle';
    inlineEl = null;
    clearInlineStyle();
  });

  requestAnimationFrame(render);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initHomeCursor);
} else {
  initHomeCursor();
}
