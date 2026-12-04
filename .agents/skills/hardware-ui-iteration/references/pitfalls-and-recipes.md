# Hardware UI Iteration — Pitfalls & Reference Recipes

Reusable patterns distilled from multi-round SVG + WebGL + Tauri UI iterations.

---

## 1. StrictMode-Safe React WebGL Hook (No Context Loss on State Toggle)

Keep WebGL initialization in a mount-only effect and feed reactive shader uniforms through a `useRef`:

```tsx
const shaderParams = useMemo(() => {
  // Compute colCore, colHot, colDeep, intensity, activity from props
  return { colCore, colHot, colDeep, intensity, activity, seed };
}, [chemMode, isAct, seed]);

const paramsRef = useRef(shaderParams);
paramsRef.current = shaderParams;

useEffect(() => {
  const canvas = canvasRef.current;
  if (!canvas) return;
  const gl = canvas.getContext('webgl', {
    alpha: true,
    antialias: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
  });
  if (!gl || gl.isContextLost()) return;

  // Compile shaders, link program, create fullscreen quad buffer, look up uniform locations...

  let rafId = 0;
  const t0 = performance.now();
  const render = (now: number) => {
    if (gl.isContextLost()) return;
    const p = paramsRef.current;
    gl.useProgram(prog);
    gl.uniform1f(uTime, (now - t0) * 0.001 + 2.4);
    gl.uniform1f(uSeed, p.seed);
    gl.uniform3fv(uColCore, p.colCore);
    gl.uniform3fv(uColHot, p.colHot);
    gl.uniform3fv(uColDeep, p.colDeep);
    gl.uniform1f(uIntensity, p.intensity);
    gl.uniform1f(uActivity, p.activity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    rafId = requestAnimationFrame(render);
  };
  render(t0);

  return () => {
    cancelAnimationFrame(rafId);
    try {
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    } catch {
      // ignore cleanup errors
    }
    // NEVER call gl.getExtension('WEBGL_lose_context')?.loseContext() here:
    // React StrictMode double-mounts reuse the same <canvas> element.
  };
}, []);
```

---

## 2. Pixel-Locked Responsive Aspect Ratio (SVG + WebGL + Overlay)

```css
.hardware-bay-col {
  position: relative;
  width: 138px;
  height: 100%;
  min-height: 0; /* Never exceed Tauri window inner height! */
  flex-shrink: 0;
}

.hardware-stick-unit {
  position: absolute;
  left: 50%;
  bottom: 52px;
  width: auto; /* Critical: let aspect-ratio compute width from height */
  height: min(608px, calc(100% - 76px));
  aspect-ratio: 180 / 960;
  transform: translateX(-50%) translateY(0px);
  transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1), filter 220ms ease;
}

.hardware-stick-unit:hover:not(.is-active) {
  transform: translateX(-50%) translateY(6px);
}

.hardware-stick-unit.is-active {
  transform: translateX(-50%) translateY(48px);
}
```

---

## 3. Exact Socket Plug-In Depth Formula

When prongs sit at the bottom of an SVG `viewBox="0 0 W H"`:

1. Measure the SVG y-coordinate where the solid housing meets the prongs (`y_root`, e.g., `879` out of `960`).
2. Compute the on-screen height from SVG bottom (`y = H`) to `y_root`:
   ```text
   prongSectionPx = ((H - y_root) / H) * stickHeightPx
   ```
3. With unplugged `bottom: B` and bulkhead height `D` (`z-index` higher than the stick):
   ```text
   requiredTranslateY = (B + prongSectionPx) - D
   ```
   Example (`H = 960`, `y_root = 879`, `stickHeightPx ≈ 512px`, `B = 52px`, `D = 48px`):
   - `prongSectionPx = (81 / 960) * 512 = 43.2px`
   - `requiredTranslateY = 52 + 43.2 - 48 = 47.2px` → set `translateY(48px)` so the housing seats 100% flush onto the socket collar.

---

## 4. `sRGB` SVG Metallic Grain Filter (Avoid Pitch-Black Clamping)

```tsx
<filter id="usbGunMicroGrain" colorInterpolationFilters="sRGB">
  <feTurbulence type="fractalNoise" baseFrequency="0.68" numOctaves="3" seed="11" result="noise" />
  <feColorMatrix
    in="noise"
    type="matrix"
    values="0 0 0 0 0.16  0 0 0 0 0.17  0 0 0 0 0.19  0 0 0 0.24 0"
    result="grain"
  />
  <feComposite in="grain" in2="SourceGraphic" operator="atop" />
</filter>
```
