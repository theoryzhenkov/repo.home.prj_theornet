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

  const computeTarget = () => {
    if (mode === 'wrap' && activeEl && activeEl.isConnected) {
      const rect = activeEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        let padX = 6;
        let padY = 4;
        if (activeEl.classList.contains('piece')) {
          padX = 8;
          padY = 8;
        } else if (activeEl.classList.contains('d-rail-family-link') || activeEl.closest('.d-rail-family')) {
          padX = 3;
          padY = 3;
        } else if (activeEl.classList.contains('key') || activeEl.classList.contains('d-tag')) {
          padX = 6;
          padY = 6;
        } else if (activeEl.classList.contains('d-logo-item')) {
          padX = 8;
          padY = 6;
        }

        const squeeze = pressed ? -2 : 0;
        target.x = rect.left - padX - squeeze;
        target.y = rect.top - padY - squeeze;
        target.w = rect.width + (padX + squeeze) * 2;
        target.h = rect.height + (padY + squeeze) * 2;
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
