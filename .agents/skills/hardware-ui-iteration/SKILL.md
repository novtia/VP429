---
name: hardware-ui-iteration
description: >-
  End-to-end iterative workflow for designing, pixel-matching, and syncing
  high-craft hardware / cyber-mechanical UI components (SVG + live WebGL shaders
  + industrial chassis layouts) from standalone HTML prototypes into production
  React/TypeScript/Tauri frontends. Use when the user asks to replicate a
  hardware visual reference 1:1, iterate on skeuomorphic/industrial UI designs,
  combine SVG geometry with live WebGL canvas shaders, or sync a finalized HTML
  prototype into the web/Tauri frontend.
---

# Hardware UI Iteration & Production Sync

A 5-phase workflow for taking complex industrial / skeuomorphic / cyber-mechanical UI components from a visual reference through rapid HTML prototype iterations to a pixel-locked React + TypeScript + Tauri implementation.

See [Pitfalls & Reference Recipes](./references/pitfalls-and-recipes.md) for reusable code snippets (React WebGL lifecycle, CSS `aspect-ratio` lock, `sRGB` SVG filters, and socket-depth math).

---

## Phase 1: Standalone HTML Prototype & Side-by-Side Visual Loop

1. **Prototype in isolation first**: Build a single-file HTML prototype (e.g., `*-prototype.html`) before modifying React/Tauri source files so layout, SVG geometry, and shaders can iterate in seconds.
2. **Enforce strict symmetric geometry**:
   - Define an explicit integer `viewBox="0 0 W H"` centered on `cx = W / 2` (e.g., `0 0 180 960`, `cx = 90`).
   - Compute every mirrored feature with `x_right = W - x_left` (outer frame, inner shoulders, lower columns, tabs, and prongs). Never eyeball symmetry.
3. **Verify visually every round**:
   - Capture side-by-side comparison images (`reference | rendered prototype`) and inspect zoomed crops for alignment, taper angles, bevel transitions, and spacing.
   - Iterate in focused passes: silhouette & symmetry → surface materials & bevels → live shader & lighting → host chassis integration.

---

## Phase 2: 3-Layer Hardware Rendering Stack

Combine vector precision with 60fps GPU effects using three strictly aligned layers sharing the exact same bounding box:

1. **Layer 1 — Back SVG**: Connectors/prongs, structural dark backing, and base translucent body.
2. **Layer 2 — Live WebGL `<canvas>`**:
   - Render procedural 60fps GLSL effects (domain-warped FBM fluid turbulence, dendritic lightning/plasma forks, micro-matrix texture).
   - Clip the `<canvas>` using a single SVG Data-URI `mask-image` that includes **all** translucent windows (main body, neck bridges, and side micro-tabs) so secondary plastic parts share the exact same live motion.
   - Gate visual energy with a `u_activity` uniform: plugged-in / active units run high-energy motion; standby / unplugged units remain calm and subdued.
3. **Layer 3 — Front SVG**: Specular glass reflections, brushed-metal frames, molded switches, CNC-filleted rails, and matte grain plates overlaid on top of the shader.

### Critical Rendering Rules
- **SVG Filters**: Always set `color-interpolation-filters="sRGB"` (`colorInterpolationFilters="sRGB"` in JSX) on `<filter>` nodes using `feTurbulence` / `feColorMatrix`. Without it, `linearRGB` crushes dark metallic textures to pitch black.
- **Empty-State Wireframes**: Represent empty slots using a **single continuous outer-contour `<path>`** — omit noisy internal component lines so the empty bay stays calm and legible.

---

## Phase 3: Host Chassis Visual Integration

Before syncing to the app, ensure the component belongs to the host application's design language:

1. **Match the host surface palette**: Do not drop an isolated dark card into a warm/light industrial chassis (e.g., Braun warm ceramic). Let hardware bays be milled directly into the host surface, reserving dark recessed contrast for OLED readouts and sockets.
2. **Eliminate redundant chrome**:
   - Remove unnecessary outer wrapper cards and duplicate page headers.
   - Remove duplicate "Import / Add" buttons from side panels when an empty bay slot already serves as the primary insertion CTA.
3. **Keep mechanical details restrained**: Prefer minimal `2–2.5px` recessed hairline guide grooves and clean bolted metal port collars over heavy decorative rails.

---

## Phase 4: Syncing Prototype → Production React / Tauri Frontend

Split the finalized prototype cleanly into:
- **Visual Component** (e.g., `CyberUsbStick.tsx`): shared `<defs>` SVG, live WebGL+SVG component, and outer-silhouette wireframe component.
- **Page Container** (e.g., `ProfilesPage.tsx`): real backend API wiring, interactive OLED overlays, side telemetry panel, and drawer/modal flows.
- **Scoped Styles** (e.g., `braun.css`): bay, cavity, stick motion, and bulkhead classes.

### Mandatory Production Checks (Prevent Common Sync Bugs)

1. **WebGL Context Survival (React 19 / StrictMode)**:
   - Initialize WebGL **once** in `useEffect(..., [])`.
   - Pass reactive props (`isAct`, theme/color mode, `seed`) via a `useRef` read inside `requestAnimationFrame`.
   - On unmount, cancel RAF and call `deleteBuffer` / `deleteProgram` / `deleteShader` — **never** call `WEBGL_lose_context` in an effect that re-runs on state changes, or the `<canvas>` will permanently turn black on StrictMode remount or item switch.
2. **Exact Viewport Budget**:
   - Always inspect `tauri.conf.json` (or target viewport bounds) before writing `min-height` or fixed heights.
   - Never leave a prototype `min-height` larger than `windowHeight - titlebar - padding`, or bottom sockets/bulkheads will clip under `overflow-hidden`.
3. **Aspect-Ratio Lock Between SVG, WebGL Canvas, and Overlays**:
   - Never set **both** a fixed `width` and a responsive `height` on a wrapper containing a `preserveAspectRatio` SVG and a `100% × 100%` `<canvas>` — CSS will ignore `aspect-ratio` and cause the masked shader to bleed outside the SVG silhouette.
   - Use `width: auto; height: min(MAX, calc(100% - OFFSET)); aspect-ratio: W / H; left: 50%; transform: translateX(-50%)` so all 3 layers and interactive overlays stay 100% pixel-locked at any height.
4. **Flush Plug-In Depth Math**:
   - Compute exact active `translateY` from the SVG housing bottom coordinate (`y_housing_bottom / H * stickHeight`) so active prongs vanish completely behind the bulkhead (`z-20`) and the housing seats flush against the socket collar with zero exposed prong gap.

---

## Phase 5: Verification Checklist

Before finishing, verify every item:
- [ ] `npm run build` (`tsc -b && vite build`) exits `0` with zero TypeScript or bundler errors.
- [ ] Rendered at exact desktop window dimensions (e.g., `1040×650` from `tauri.conf.json`): no bottom bulkhead clipping, no horizontal overflow.
- [ ] Active module plugs **flush** into the socket collar; standby modules hover cleanly above the collar with calm shader energy.
- [ ] Switching active modules keeps WebGL alive on all cards (no black/lost canvas).
- [ ] Empty bay displays only the single continuous outer-silhouette wireframe and triggers the add/import flow cleanly.
- [ ] OLED overlay text fits inside the translucent window without wrapping or clipping.
