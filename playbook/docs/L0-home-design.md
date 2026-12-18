---
scope: L0
summary: "Concrete Overgrown Signal design decisions for home.theor.net: collage stage, living canvases, sci-fi reticle cursor, chrome, and Wit SSR content integration."
---

# home.theor.net Design System (Overgrown Signal)

`home.theor.net` (`repo.home.prj_theornet`) is the hub surface of the `theor.net` ecosystem: an Astro SSR personal site and digital garden backed by Wit (`wit.theor.net`). While shared principles, 3×3 lattice marks, Frames script, and base tokens come from `@theornet/brand` (`v0.2.0`), this document records the concrete UI and interaction decisions owned by `home`.

## 1. Visual Architecture & Palette {#architecture}

- **Open paper hub collage:** Warm `#eee9dc` paper ground (`--paper`), `#fbf8f0` raised tactile surfaces (`--paper-light`), `#141414` ink (`--ink`), `#6b675d` muted stone (`--muted`), `#2438f5` cobalt signal (`--cobalt`), and `#c9f03a` lime primary pressable actions (`--lime`).
- **Typography:** Bundled OFL fonts in `public/fonts/brand/` — uppercase **Departure Mono** (`-webkit-font-smoothing: none`) for display headings, nav, `.meta`, `.key`, `.d-tag`, and writing titles; **Instrument Sans** (`18px / 1.6` prose, `23px / 1.42` lede) for reading copy; **Redaction** available for optional literary accents.
- **Unframed media, sharp-framed controls:** Canvases and script sit directly on the paper without card wrappers. Tactile controls (`.key`, `.d-tag`, `.d-search-btn`, `.d-switch`, `#search-modal`) use `0px` radius, `2px solid var(--ink)` borders, and hard solid ink offset shadows (`3px`–`6px`) that mechanically depress on hover/press.
- **Color-only links (no underlines):** Links never use `text-decoration: underline` or bottom-border underlines (which clash with the reticle cursor). Nav, writing titles, section links, and project titles shift cleanly to `--cobalt` on hover; inline prose links sit in `--cobalt` at rest and snap to a sharp `0px` terminal selection highlight (`background: var(--cobalt); color: var(--paper)`) on hover with zero box-model changes (zero reflow).
- **No native browser tooltips:** Interactive elements and SVG seals carry `aria-label` for accessibility, never `title="..."` attributes that spawn OS tooltip boxes.

## 2. Hero Stage & Living Canvases {#living-canvases}

All generative canvases live in `src/scripts/home-life.ts`, run through a shared `IntersectionObserver`-gated loop (~14fps), respect `prefers-reduced-motion: reduce`, and can be paused/resumed via the tactile `SIM` toggle in `.d-head`:

- **Hero stage (`.d-stage`):** Clean display headline (`HELLO! I'M THEO RYZHENKOV.`) set on `--paper` backing strips (`box-decoration-break: clone`) over a large cobalt 8×8 Bayer-dithered lichen mass (`.l-mass`, clickable via canvas or `FIG. 0 LICHEN, SIMULATED` tag to regrow a fresh seed) plus Instrument Sans lede. No metadata eyebrow line above the H1.
- **Rooted edge-bleeding vines (`.l-vine`, `.c-vine`):** Procedural pixel vines (`#1f4d22`–`#9bd84e` stems/leaves with `#f0a01e`/`#ffd97a` buds) extend `48px` past the left viewport edge (and `.l-mass` `40px` past the right edge) with `overflow-x: clip` on `html`/`body`, so stems stay continuously rooted off-screen at maximum pointer/scroll parallax.
- **Mixed-media Things collage (`.d-collage`):** Five clickable theor.net family specimens in contrasting media, each labeled with a stuck-on `.d-tag` carrying its canonical 3×3 lattice seal:
  1. `SPECial` (`/projects/special/`) — riso print drawing with right-edge pixel-dissolve leak and lime tape strip.
  2. `Schedule` (`https://schedule.theor.net`) — organic-masked field of wind-blown ASCII grass blades bending away from the pointer.
  3. `Cue` (`https://cue.theor.net`) — slowly rotating 9-ribbed seed-pod line engraving on `#f2621d` orange with hard ink shadow.
  4. `Graph` (`/graph`) — 3-ink Bayer-dithered CC0 botanical fern photograph (`public/images/fern-specimen.jpg`) with lime scanning band, crosshair reticle, and `20 mm` scale bar.
  5. `Posthaste` (`/projects/posthaste/`) — cobalt field of recomputing miniature lattice glyphs spelling the `posthaste` mark in warm paper ink.
- **Section-centered collage parallax:** Global `window.scrollY` drives `.d-stage`, while `.d-collage` sets a local viewport-centered `--sy` (`clamp(120 - rect.top, -220, 220)`) so parallax never pulls `.p-grass` upward into the section header links.
- **Responsive collapse:** Below `1120px`, `.d-collage` flows into a clean grid (hiding `.c-vine`); below `860px`, `.d-stage` stacks cleanly with paper-backed display strips and a tactile mobile `MENU` drawer.

## 3. Sci-Fi Warping Reticle Cursor {#cursor}

Implemented in `src/scripts/home-cursor.ts` for fine-pointer desktop devices (`(hover: hover) and (pointer: fine)`) and automatically disabled on touch screens and native text inputs:

- **Resting reticle:** A `20×20px` square made of four fixed `7×7px` corner brackets plus a zero-lag center `+` crosshair, mounted directly on `document.body` (no isolating wrapper) with `mix-blend-mode: difference` so it renders dark ink on warm paper and auto-inverts cleanly over cobalt, forest, and orange surfaces.
- **Warping wrap mode:** Hovering standalone interactive targets (nav, buttons, writing titles, project items, collage pieces, rail seals) smoothly warps the bordered box (`2px` corner brackets + subtle `1px` perimeter hairline) around the element. Offset scales with `min(width, height)` (accounting for 3–4px tactile shadows), collage pieces wrap the union bounding box of artwork + protruding `figcaption` tag + shadow, corner brackets stay fixed at `7×7px`, and `pointerdown` clamps the box inward by `2px`.
- **Scan & inline-link selection morph:** Over the hero lichen (`data-cursor="scan"`), the reticle expands to a `34×34px` optical scanner. Over inline prose links (`.d-who-content a`), the reticle expands orthogonally with a cobalt fill into the link's exact tight `getClientRects()` bounds and hands off seamlessly to the solid cobalt terminal selection (`.is-cursor-selected`) leaving only the `+` crosshair, then peels off and contracts back into the `20×20px` reticle on leave.

## 4. Chrome, Frames Script & Wit Data {#chrome-and-data}

- **Shared chrome & dark mode:** `HomeHeader.astro` (`.d-head`: cobalt `theor` seal + `THEOR`, nav links, `SEARCH` modal trigger, sun/moon dark toggle persisting obsidian `#141412` / cream `#eee9dc` / cobalt `#5c73ff` via `theme.ts` with warm `#eee9dc` paper default, and lime `SIM` switch) and `HomeRail.astro` (`.d-rail`: `theor` seal + `THEOR.NET`, family seals with `currentColor` knockout discs, and `ONE OF 8 THINGS GROWN HERE`). `BrandSeal.astro` generates unique per-instance SVG mask IDs.
- **Site-wide subpages (`Page.astro`, `MetadataPage.astro`, `graph.astro`, `brand-chrome.css`, `subpages.css`):** Content routes (`/blog/*`, `/projects/*`, `/notes/`, `/knowledge/*`, `/links`), `/<slug>/metadata`, and `/graph` share `HomeHeader`, `HomeRail`, the site-wide reticle cursor, open-paper layout, Departure Mono headings/TOC/metadata, Instrument Sans prose, `Commit Mono` code blocks, tactile `0px` popup windows (`popups.css`), sharp `ContentTable`/`NotesFeed`/`LinkCards`, and per-page seeded right-margin lichen + top-left vine sprout (`SIM`-controlled).
- **Frames Lojban script:** Rendered via `FramesScript.astro` (`@theornet/brand`) with valid Lojban only: `ti purdi .i lo purdi cu banro` under `FIG. 0`, `lo purdi cu banro` as the section rule, and `mi zbasu .i mi facki` in the colophon.
- **Live Wit SSR (`src/lib/home-data.ts`):** Writing entries (`blog/*`, each paired with a seeded `64×64` cobalt specimen canvas), bio sections (`Who Is?`, `What?`, `How?`), and local-vs-subdomain family routes resolve dynamically from Wit.
