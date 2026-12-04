import React, { useEffect, useId, useMemo, useRef } from 'react';

const VS_SRC = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

const FS_SRC = `
  precision highp float;
  varying vec2 v_uv;
  uniform float u_time;
  uniform float u_seed;
  uniform vec3 u_colCore;
  uniform vec3 u_colHot;
  uniform vec3 u_colDeep;
  uniform float u_intensity;
  uniform float u_activity;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 5; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.03 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  float ridgedFbm(vec2 p) {
    float v = 0.0;
    float a = 0.54;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      float n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
      v += a * n * n;
      p = rot * p * 2.15 + vec2(3.1, 5.4);
      a *= 0.5;
    }
    return v;
  }

  float trunkX(float y, float t, float baseOffset, float freq, float amp, float seed) {
    float n1 = fbm(vec2(y * freq - t * 1.35, seed + floor(t * 2.2) * 0.11)) - 0.5;
    float n2 = (vnoise(vec2(y * freq * 3.8 - t * 3.2, seed + 17.3)) - 0.5) * 0.34;
    float n3 = (vnoise(vec2(y * freq * 9.5 + t * 4.8, seed + 41.1)) - 0.5) * 0.11;
    return baseOffset + (n1 + n2 + n3) * amp;
  }

  float electricBolt(vec2 p, float t, float baseOffset, float freq, float amp, float seed) {
    float bx = trunkX(p.y, t, baseOffset, freq, amp, seed);
    float d = abs(p.x - bx);
    float core = 0.008 / (d + 0.0055);
    float halo = 0.024 / (d + 0.030);
    float flicker = 0.76 + 0.24 * sin(t * 14.0 + p.y * 2.2 + seed * 9.0);
    return (core * 0.95 + halo * 0.38) * flicker;
  }

  float jaggedSegment(vec2 p, vec2 orig, vec2 dir, float len, float t, float seed, float thick) {
    vec2 rel = p - orig;
    float along = dot(rel, dir);
    float s = clamp(along / len, 0.0, 1.0);
    vec2 perp = vec2(-dir.y, dir.x);
    float kink = (vnoise(vec2(s * 7.5 + seed * 13.0, t * 2.4 + seed)) - 0.5) * 0.24
               + (vnoise(vec2(s * 18.0 + seed * 31.0, t * 4.6)) - 0.5) * 0.085;
    kink *= smoothstep(0.0, 0.16, s);
    float dPerp = abs(dot(rel, perp) - kink * len);
    float inSpan = smoothstep(-0.04, 0.04, along) * smoothstep(len + 0.06, len - 0.08, along);
    float taper = mix(1.0, 0.22, s);
    float core = (thick * taper) / (dPerp + 0.0045);
    float halo = (thick * 2.6 * taper) / (dPerp + 0.024);
    return (core * 0.85 + halo * 0.28) * inSpan * (1.0 - s * 0.45);
  }

  float treeBranches(vec2 p, float t, float baseOffset, float freq, float amp, float sideSign, float seed) {
    float acc = 0.0;
    float cellScale = 1.28;
    float py = p.y * cellScale;
    float baseCell = floor(py);
    for (int i = -1; i <= 1; i++) {
      float cid = baseCell + float(i);
      float r1 = hash21(vec2(cid, seed));
      float r2 = hash21(vec2(cid + 19.3, seed + 7.1));
      float r3 = hash21(vec2(cid + 43.7, seed + 13.9));
      if (r1 > 0.28) {
        float y0 = (cid + 0.18 + r2 * 0.64) / cellScale;
        float x0 = trunkX(y0, t, baseOffset, freq, amp, seed);
        vec2 orig = vec2(x0, y0);
        float angY = (r3 - 0.35) * 1.15;
        vec2 dir1 = normalize(vec2(sideSign * (0.78 + r2 * 0.42), angY));
        float len1 = 0.44 + r1 * 0.42;
        float pulse = 0.45 + 0.55 * smoothstep(0.15, 0.85, sin(t * 4.5 + r1 * 22.0 + cid * 1.7) * 0.5 + 0.5);
        acc += jaggedSegment(p, orig, dir1, len1, t, seed + cid * 1.31, 0.0052) * pulse;
        vec2 midOrig = orig + dir1 * (len1 * (0.42 + r3 * 0.16));
        float forkSign = r2 > 0.5 ? 1.0 : -1.0;
        vec2 dir2 = normalize(dir1 + vec2(0.0, forkSign * 0.72));
        float len2 = len1 * (0.48 + r2 * 0.22);
        acc += jaggedSegment(p, midOrig, dir2, len2, t * 1.15, seed + cid * 2.77 + 5.0, 0.0034) * pulse * 0.82;
      }
    }
    return acc;
  }

  void main() {
    vec2 uv = v_uv;
    vec2 p = vec2((uv.x - 0.5) * 2.0, (uv.y - 0.5) * 10.66);
    float speed = mix(0.14, 0.62, u_activity);
    float t = u_time * speed + u_seed;

    float warpAmp = mix(0.55, 1.55, u_activity);
    vec2 warpA = vec2(
      fbm(p * 1.45 + vec2(0.0, -t * 0.85)),
      fbm(p * 1.45 + vec2(5.2, -t * 1.05))
    );
    vec2 w1 = p + (warpA - 0.5) * warpAmp;

    vec2 warpB = vec2(
      fbm(w1 * 2.4 + vec2(-t * 0.25, -t * 1.35)),
      fbm(w1 * 2.4 + vec2(t * 0.22, -t * 1.15) + 3.7)
    );
    vec2 q = w1 + (warpB - 0.5) * (warpAmp * 0.62);

    float sway = (fbm(vec2(p.y * 0.52 - t * 0.38, u_seed)) - 0.5) * mix(0.18, 0.42, u_activity);
    float dx = abs((uv.x - 0.5) * 2.0 - sway);

    float riftWidth = 0.08 + 0.14 * fbm(vec2(p.y * 1.1 - t * 0.65, u_seed + 2.1));
    float darkRift = mix(1.0, smoothstep(riftWidth * 0.45, riftWidth * 1.65, dx), u_activity);

    float wallEnvelope = exp(-pow((dx - riftWidth * 1.15) * 2.45, 2.0));
    float vaporEnvelope = exp(-dx * dx * 2.15);

    float r1 = ridgedFbm(q * 2.85 + vec2(0.0, -t * 1.15));
    float r2 = ridgedFbm(w1 * 5.2 - vec2(t * 0.2, t * 1.65));
    float electricArc = pow(clamp(r1 * 0.78 + r2 * 0.38, 0.0, 1.0), 4.6) * mix(0.18, 1.0, u_activity);
    float fineCrackles = pow(clamp(r2, 0.0, 1.0), 6.2) * u_activity;

    float lightningSum = 0.0;
    float lightningCore = 0.0;
    if (u_activity > 0.35) {
      vec2 bp = vec2((uv.x - 0.5) * 2.0 - sway, p.y);
      float boltL = electricBolt(bp, t, -0.20, 0.82, 0.56, u_seed + 1.1);
      float boltR = electricBolt(bp, t * 1.08, 0.20, 0.88, 0.56, u_seed + 5.7);
      float boltCross = electricBolt(bp, t * 1.35, 0.0, 1.45, 0.85, u_seed + 11.4)
                      * smoothstep(0.52, 0.94, vnoise(vec2(p.y * 0.65 - t * 1.8, u_seed + 3.2)));

      float forksL = treeBranches(bp, t, -0.20, 0.82, 0.56, -1.0, u_seed + 1.1);
      float forksR = treeBranches(bp, t * 1.08, 0.20, 0.88, 0.56, 1.0, u_seed + 5.7);
      float treeForks = clamp(forksL + forksR, 0.0, 2.8);

      float boltGate = smoothstep(0.35, 0.95, u_activity);
      lightningSum = clamp(boltL + boltR + boltCross * 0.75 + treeForks * 1.15, 0.0, 3.6) * boltGate;
      lightningCore = pow(clamp((boltL + boltR + treeForks * 1.25) * 0.48, 0.0, 1.0), 2.5) * boltGate;
    }

    float mistNoise = fbm(q * 1.75 + vec2(0.0, -t * 0.85));
    float neonVapor = smoothstep(0.32, 0.88, mistNoise) * vaporEnvelope;

    vec2 pxCell = floor(vec2(uv.x * 46.0, uv.y * 240.0));
    vec2 pxLocal = fract(vec2(uv.x * 46.0, uv.y * 240.0));
    float cellMask = step(0.18, pxLocal.x) * step(pxLocal.x, 0.84) * step(0.22, pxLocal.y) * step(pxLocal.y, 0.82);
    float cellRand = hash21(pxCell + floor(u_seed * 10.0));
    float scanFlicker = mix(0.92, 0.72 + 0.28 * sin(uv.y * 420.0 - t * 9.0), u_activity);
    float cyberGrid = cellMask * step(0.38, cellRand) * scanFlicker;

    float barCol = step(0.68, uv.x) * step(uv.x, 0.84);
    float barRow = floor(uv.y * 92.0);
    float barLocal = fract(uv.y * 92.0);
    float barRand = hash21(vec2(barRow, floor(u_seed * 7.0)));
    float barPulse = smoothstep(0.45, 0.95, sin(t * 2.4 + barRand * 16.0) * 0.5 + 0.5);
    float cyberBars = barCol * step(0.28, barLocal) * step(barLocal, 0.72) * step(0.84, barRand) * barPulse * mix(0.25, 1.0, u_activity);

    vec2 sGrid = vec2(p.x * 15.0, p.y * 15.0 - t * 5.2);
    vec2 sCell = floor(sGrid);
    vec2 sOff = vec2(hash21(sCell + 13.7) - 0.5, hash21(sCell + 29.3) - 0.5) * 0.52;
    float sRand = hash21(sCell + 41.2);
    float spark = smoothstep(0.14, 0.015, length(fract(sGrid) - 0.5 - sOff)) * step(0.80, sRand) * vaporEnvelope * u_activity;

    float absX = abs((uv.x - 0.5) * 2.0);
    float blackEdgeVignette = 1.0 - smoothstep(0.56, 0.94, absX) * 0.72;
    float edgeFresnel = smoothstep(0.84, 0.99, absX);
    vec3 col = u_colDeep * (0.36 + 0.20 * mistNoise) * blackEdgeVignette;

    col += u_colCore * neonVapor * darkRift * blackEdgeVignette * (0.50 * u_intensity);
    float gridIllum = (neonVapor * 0.65 + electricArc * 0.95 + lightningSum * 0.52) * (0.35 + 0.65 * darkRift);
    col += u_colCore * cyberGrid * gridIllum * blackEdgeVignette * (0.95 * u_intensity);
    col += u_colCore * (electricArc * wallEnvelope * 1.25 + fineCrackles * vaporEnvelope * 0.85 + lightningSum * 1.05) * (0.35 + 0.65 * blackEdgeVignette) * u_intensity;

    float hotCrest = pow(clamp((electricArc * wallEnvelope * 0.85 + fineCrackles * 0.55), 0.0, 1.0), 3.6);
    col += u_colHot * (hotCrest * 0.9 + lightningCore * 1.65) * u_intensity;
    col += u_colCore * cyberBars * (0.85 * u_intensity);
    col += u_colHot * spark * (0.95 * u_intensity);
    col += u_colCore * edgeFresnel * (0.22 + 0.24 * neonVapor) * u_intensity;

    float tabMask = smoothstep(0.165, 0.135, uv.x) * step(0.14, uv.y) * step(uv.y, 0.42);
    if (tabMask > 0.01) {
      float tabSwirl = fbm(vec2(p.x * 5.5 + t * 0.9, p.y * 5.5 - t * 2.2) + u_seed);
      float tabArc = pow(clamp(ridgedFbm(vec2(p.x * 8.0, p.y * 8.0 - t * 2.8) + u_seed * 2.1), 0.0, 1.0), 3.4);
      float tabPulse = 0.65 + 0.35 * sin(t * 5.5 + uv.y * 28.0);
      vec3 tabCol = u_colDeep * 0.75
                  + u_colCore * (0.48 + 0.85 * tabSwirl * tabPulse) * u_intensity
                  + u_colHot * tabArc * (1.35 * u_activity * u_intensity);
      col = mix(col, tabCol, tabMask);
    }

    col = col / (1.0 + col * 0.24);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const STEEL_U_PATH = `
  M 14 301
  L 8 189 L 36.5 166 L 36.5 147 L 8 123 L 8 28
  L 28 8 L 152 8 L 172 28
  L 172 123 L 143.5 147 L 143.5 166 L 172 189 L 166 301
  L 149 301 L 152 177 L 138 167.5 L 138 145.5 L 152 135 L 152 36 L 139 26
  L 41 26 L 28 36 L 28 135 L 42 145.5 L 42 167.5 L 28 177 L 31 301 Z`;

const GLASS_POLY = `
  M 18 358 Q 18 353 23 353 L 47 353 Q 49 353 49 350 L 49 345 L 54 340 L 54 334 Q 54 332 56 332 L 68 332 Q 70 332 70 334 L 70 351 Q 70 353 72 353
  L 107 353 Q 109 353 109 356 L 109 393 Q 109 397 112 400 L 158 441 Q 162 445 162 450
  L 162 699 L 138 699 L 138 733 L 152.5 733 L 152.5 764.75
  L 136.5 780.75 L 136.5 799.25 L 135 800.75 L 135 838 L 131 842
  L 49 842 L 45 838 L 45 818.25 Q 45 815.25 42.8 813.05
  L 29.2 799.45 Q 27 797.25 27 794.25 L 27 788.5 L 30.5 785 L 30.5 775 L 27 771.5 L 27 764.75 Q 27 761.75 29.2 759.55
  L 40.8 747.95 Q 43 745.75 43 742.75 L 43 725.25 Q 43 722.25 40.8 720.05
  L 29.2 708.45 Q 27 706.25 27 703.25 L 27 696.5 L 30.5 693 L 30.5 683 L 27 679.5 L 27 673.75 Q 27 670.75 29.2 668.55
  L 40.8 656.95 Q 43 654.75 43 651.75 L 43 636.25 Q 43 633.25 40.8 631.05
  L 29.2 619.45 Q 27 617.25 27 614.25 L 27 604 L 30.5 600.5 L 30.5 589.5 L 27 586 L 27 574
  L 37 574 L 37 542 L 18 542 Z`;

const LOWER_ARMOR_COMB_PATH = `
  M 18 571 L 24 571 L 24 615.5 Q 24 618.5 26.2 620.7
  L 37.8 632.3 Q 40 634.5 40 637.5 L 40 650.5 Q 40 653.5 37.8 655.7
  L 26.2 667.3 Q 24 669.5 24 672.5 L 24 704.5 Q 24 707.5 26.2 709.7
  L 37.8 721.3 Q 40 723.5 40 726.5 L 40 741.5 Q 40 744.5 37.8 746.7
  L 26.2 758.3 Q 24 760.5 24 763.5 L 24 795.5 Q 24 798.5 26.2 800.7
  L 39.8 814.3 Q 42 816.5 42 819.5 L 42 839.5 L 47.5 845 L 132.5 845 L 138 839.5 L 138 803 L 139.5 798 L 139.5 782 L 155.5 766 L 155.5 730
  L 162 730 L 162 768.7 L 146 784.7 L 146 795.3 L 150 799.3 L 150 871 L 143 879
  L 122.2 879 L 122.2 857 A 2.2 2.2 0 0 0 117.8 857 L 117.8 879
  L 92.2 879 L 92.2 857 A 2.2 2.2 0 0 0 87.8 857 L 87.8 879
  L 62.2 879 L 62.2 857 A 2.2 2.2 0 0 0 57.8 857 L 57.8 879
  L 37 879 L 30 871 L 30 816 Q 30 813 27.8 810.8
  L 20.2 803.2 Q 18 801 18 798 L 18 761 Q 18 758 20.2 755.8
  L 31.8 744.2 Q 34 742 34 739 L 34 729 Q 34 726 31.8 723.8
  L 20.2 712.2 Q 18 710 18 707 L 18 670 Q 18 667 20.2 664.8
  L 31.8 653.2 Q 34 651 34 648 L 34 640 Q 34 637 31.8 634.8
  L 20.2 623.2 Q 18 621 18 618 Z`;

const UPPER_BRIDGE_PATH =
  'M 71 230 L 109 230 L 109 294 L 117 302 L 117 330 L 109 330 L 109 318 L 71 318 L 71 330 L 63 330 L 63 300 L 71 291 Z';

const LEFT_TAB_YS = [595, 688, 780];
const PRONG_CENTERS = [45, 75, 105, 135];

const CANVAS_MASK_URL = (() => {
  const tabs = LEFT_TAB_YS.map(
    (cy) =>
      `<polygon points="12.6,${cy - 1.4} 15.2,${cy - 4.4} 26.2,${cy - 4.4} 27.4,${cy - 3.2} 27.4,${cy + 3.2} 26.2,${cy + 4.4} 15.2,${cy + 4.4} 12.6,${cy + 1.4}" fill="white"/>`
  ).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 960"><path d="${GLASS_POLY.replace(/\s+/g, ' ').trim()}" fill="white"/><path d="${UPPER_BRIDGE_PATH}" fill="white"/>${tabs}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
})();

const OUTER_SILHOUETTE_PATH = `
  M 28 8 L 152 8 L 172 28 L 172 123 L 143.5 147 L 143.5 166 L 172 189 L 166 301 L 166 311 L 162 315
  L 152 315 L 152 348 L 157.5 348 Q 162 348 162 352.5 L 162 413.5 Q 162 418 157 418 L 152 418 L 152 435 L 162 445
  L 162 702 L 163 702 L 163 730 L 162 730 L 162 768.7 L 146 784.7 L 146 795.3 L 150 799.3 L 150 871 L 143.6 879
  L 141.2 908 L 141.2 933.5 L 139.2 935.5 L 139.2 953 L 130.8 953 L 130.8 935.5 L 128.8 933.5 L 128.8 908 L 126.4 879
  L 122.2 879 L 122.2 857 A 2.2 2.2 0 0 0 117.8 857 L 117.8 879
  L 113.6 879 L 111.2 908 L 111.2 933.5 L 109.2 935.5 L 109.2 953 L 100.8 953 L 100.8 935.5 L 98.8 933.5 L 98.8 908 L 96.4 879
  L 92.2 879 L 92.2 857 A 2.2 2.2 0 0 0 87.8 857 L 87.8 879
  L 83.6 879 L 81.2 908 L 81.2 933.5 L 79.2 935.5 L 79.2 953 L 70.8 953 L 70.8 935.5 L 68.8 933.5 L 68.8 908 L 66.4 879
  L 62.2 879 L 62.2 857 A 2.2 2.2 0 0 0 57.8 857 L 57.8 879
  L 53.6 879 L 51.2 908 L 51.2 933.5 L 49.2 935.5 L 49.2 953 L 40.8 953 L 40.8 935.5 L 38.8 933.5 L 38.8 908 L 36.4 879
  L 30 871 L 30 813 L 18 801 L 10.5 792 L 10.5 764 L 18 758 L 34 742 L 34 726 L 18 710 L 10.5 701 L 10.5 673 L 18 667
  L 34 651 L 34 637 L 18 621 L 10.5 612 L 10.5 577 L 18 571 L 12 571 L 12 545 L 18 545 L 18 353 L 24 353 L 24 315
  L 18 315 L 14 311 L 14 301 L 8 189 L 36.5 166 L 36.5 147 L 8 123 L 8 28 Z`;

export const UsbSharedDefsSvg: React.FC = () => (
  <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
    <defs>
      <linearGradient id="usbSteelV" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#5a5c5e" />
        <stop offset="16%" stopColor="#a8aaad" />
        <stop offset="38%" stopColor="#eef0f2" />
        <stop offset="62%" stopColor="#b8babe" />
        <stop offset="84%" stopColor="#d4d6d9" />
        <stop offset="100%" stopColor="#585a5d" />
      </linearGradient>
      <linearGradient id="usbSteelH" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#7c7e82" />
        <stop offset="22%" stopColor="#f2f4f6" />
        <stop offset="56%" stopColor="#c4c6ca" />
        <stop offset="82%" stopColor="#9c9ea2" />
        <stop offset="100%" stopColor="#5e6064" />
      </linearGradient>
      <linearGradient id="usbSteelCorner" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#707276" />
        <stop offset="38%" stopColor="#eef0f3" />
        <stop offset="70%" stopColor="#a9acb0" />
        <stop offset="100%" stopColor="#56585b" />
      </linearGradient>
      <linearGradient id="usbSteelDarkV" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#4c4e50" />
        <stop offset="18%" stopColor="#94969a" />
        <stop offset="40%" stopColor="#dcdfe2" />
        <stop offset="66%" stopColor="#9e9fa3" />
        <stop offset="100%" stopColor="#484a4d" />
      </linearGradient>
      <linearGradient id="usbSteelDarkH" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#686a6e" />
        <stop offset="25%" stopColor="#dfe1e4" />
        <stop offset="65%" stopColor="#9c9ea2" />
        <stop offset="100%" stopColor="#4c4e52" />
      </linearGradient>

      <linearGradient id="usbProngTop" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#ffffff" />
        <stop offset="24%" stopColor="#f6f7f9" />
        <stop offset="76%" stopColor="#e4e6e9" />
        <stop offset="100%" stopColor="#d1d3d7" />
      </linearGradient>
      <linearGradient id="usbProngMid" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#c4c6ca" />
        <stop offset="28%" stopColor="#b2b5b9" />
        <stop offset="72%" stopColor="#9b9ea3" />
        <stop offset="100%" stopColor="#85888e" />
      </linearGradient>

      <linearGradient id="usbPinchGlowRed" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#42050a" stopOpacity="0.1" />
        <stop offset="24%" stopColor="#b8101c" stopOpacity="0.72" />
        <stop offset="50%" stopColor="#e61928" stopOpacity="0.95" />
        <stop offset="76%" stopColor="#b8101c" stopOpacity="0.72" />
        <stop offset="100%" stopColor="#42050a" stopOpacity="0.1" />
      </linearGradient>
      <linearGradient id="usbPinchGlowGreen" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#07331a" stopOpacity="0.1" />
        <stop offset="24%" stopColor="#14964c" stopOpacity="0.72" />
        <stop offset="50%" stopColor="#22c968" stopOpacity="0.95" />
        <stop offset="76%" stopColor="#14964c" stopOpacity="0.72" />
        <stop offset="100%" stopColor="#07331a" stopOpacity="0.1" />
      </linearGradient>

      <linearGradient id="usbGunDiag" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#56585b" />
        <stop offset="30%" stopColor="#3c3e41" />
        <stop offset="68%" stopColor="#27292b" />
        <stop offset="100%" stopColor="#36383b" />
      </linearGradient>
      <linearGradient id="usbGunWaist" x1="0.1" y1="0" x2="0.9" y2="1">
        <stop offset="0%" stopColor="#4e5053" />
        <stop offset="28%" stopColor="#3a3c3f" />
        <stop offset="52%" stopColor="#4a4c50" />
        <stop offset="76%" stopColor="#242628" />
        <stop offset="100%" stopColor="#313336" />
      </linearGradient>
      <linearGradient id="usbGunComb" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#626468" />
        <stop offset="14%" stopColor="#414347" />
        <stop offset="50%" stopColor="#36383b" />
        <stop offset="86%" stopColor="#4f5155" />
        <stop offset="100%" stopColor="#303235" />
      </linearGradient>
      <linearGradient id="usbGunCombPlate" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#66686c" />
        <stop offset="20%" stopColor="#4c4e52" />
        <stop offset="62%" stopColor="#323437" />
        <stop offset="100%" stopColor="#26282a" />
      </linearGradient>
      <linearGradient id="usbGunColL" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#707276" />
        <stop offset="36%" stopColor="#4a4c50" />
        <stop offset="78%" stopColor="#2d2f32" />
        <stop offset="100%" stopColor="#222426" />
      </linearGradient>
      <linearGradient id="usbGunColR" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#282a2c" />
        <stop offset="32%" stopColor="#434549" />
        <stop offset="76%" stopColor="#64666a" />
        <stop offset="100%" stopColor="#3a3c3f" />
      </linearGradient>

      <filter id="usbGunMicroGrain" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="1.15" numOctaves={2} seed={11} result="n" />
        <feColorMatrix in="n" type="saturate" values="0" result="g" />
        <feComposite in="SourceGraphic" in2="g" operator="arithmetic" k1={0} k2={1} k3={0.065} k4={-0.0325} result="m" />
        <feComposite in="m" in2="SourceAlpha" operator="in" />
      </filter>

      <linearGradient id="usbMatteBlack" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#31343a" />
        <stop offset="48%" stopColor="#25282d" />
        <stop offset="100%" stopColor="#1b1d21" />
      </linearGradient>

      <linearGradient id="usbRedPillGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#ff2e3d" />
        <stop offset="32%" stopColor="#f0081a" />
        <stop offset="72%" stopColor="#c40010" />
        <stop offset="100%" stopColor="#7a0009" />
      </linearGradient>
      <linearGradient id="usbGreenPillGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#48f08e" />
        <stop offset="35%" stopColor="#1cb55e" />
        <stop offset="75%" stopColor="#0f783b" />
        <stop offset="100%" stopColor="#07421f" />
      </linearGradient>
      <linearGradient id="usbDimPillGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#9e1922" />
        <stop offset="50%" stopColor="#610c13" />
        <stop offset="100%" stopColor="#300509" />
      </linearGradient>

      <filter id="usbSteelBrushV" x="0%" y="0%" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="1.45 0.014" numOctaves={2} seed={4} result="n" />
        <feColorMatrix in="n" type="saturate" values="0" result="g" />
        <feComposite in="SourceGraphic" in2="g" operator="arithmetic" k1={0} k2={1} k3={0.34} k4={-0.17} result="m" />
        <feComposite in="m" in2="SourceAlpha" operator="in" />
      </filter>
      <filter id="usbSteelBrushH" x="0%" y="0%" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.014 1.45" numOctaves={2} seed={9} result="n" />
        <feColorMatrix in="n" type="saturate" values="0" result="g" />
        <feComposite in="SourceGraphic" in2="g" operator="arithmetic" k1={0} k2={1} k3={0.34} k4={-0.17} result="m" />
        <feComposite in="m" in2="SourceAlpha" operator="in" />
      </filter>

      <linearGradient id="usbRedSwitchGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#ff3b45" />
        <stop offset="45%" stopColor="#e50b1c" />
        <stop offset="100%" stopColor="#9e0410" />
      </linearGradient>
      <linearGradient id="usbGreenSwitchGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#3cd980" />
        <stop offset="45%" stopColor="#1c9e54" />
        <stop offset="100%" stopColor="#0f5e30" />
      </linearGradient>
      <linearGradient id="usbDimSwitchGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#c4252e" />
        <stop offset="50%" stopColor="#8c1119" />
        <stop offset="100%" stopColor="#54080d" />
      </linearGradient>

      <linearGradient id="usbGlassSheen" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.20" />
        <stop offset="22%" stopColor="#ffffff" stopOpacity="0.06" />
        <stop offset="46%" stopColor="#ffffff" stopOpacity="0" />
        <stop offset="76%" stopColor="#ff4d5e" stopOpacity="0.07" />
        <stop offset="100%" stopColor="#000000" stopOpacity="0.24" />
      </linearGradient>
      <linearGradient id="usbGlassLeftBevel" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#ff2e44" stopOpacity="0.78" />
        <stop offset="28%" stopColor="#d41024" stopOpacity="0.46" />
        <stop offset="68%" stopColor="#8c0816" stopOpacity="0.16" />
        <stop offset="100%" stopColor="#8c0816" stopOpacity="0" />
      </linearGradient>
      <linearGradient id="usbGlassRightBevel" x1="1" y1="0" x2="0" y2="0">
        <stop offset="0%" stopColor="#ff2e44" stopOpacity="0.68" />
        <stop offset="28%" stopColor="#c40e20" stopOpacity="0.38" />
        <stop offset="68%" stopColor="#820714" stopOpacity="0.14" />
        <stop offset="100%" stopColor="#820714" stopOpacity="0" />
      </linearGradient>
      <linearGradient id="usbGlassLeftBevelGreen" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#3cf08c" stopOpacity="0.72" />
        <stop offset="32%" stopColor="#17a858" stopOpacity="0.38" />
        <stop offset="100%" stopColor="#178a4a" stopOpacity="0" />
      </linearGradient>
      <linearGradient id="usbGlassRightBevelGreen" x1="1" y1="0" x2="0" y2="0">
        <stop offset="0%" stopColor="#3cf08c" stopOpacity="0.62" />
        <stop offset="32%" stopColor="#14944d" stopOpacity="0.32" />
        <stop offset="100%" stopColor="#147a40" stopOpacity="0" />
      </linearGradient>
      <linearGradient id="usbGlassBlackEdgeL" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#040203" stopOpacity="0.88" />
        <stop offset="38%" stopColor="#060204" stopOpacity="0.64" />
        <stop offset="100%" stopColor="#060204" stopOpacity="0" />
      </linearGradient>
      <linearGradient id="usbGlassBlackEdgeR" x1="1" y1="0" x2="0" y2="0">
        <stop offset="0%" stopColor="#040203" stopOpacity="0.88" />
        <stop offset="38%" stopColor="#060204" stopOpacity="0.64" />
        <stop offset="100%" stopColor="#060204" stopOpacity="0" />
      </linearGradient>

      <linearGradient id="usbGlassRed" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#6b0712" />
        <stop offset="11%" stopColor="#220509" />
        <stop offset="50%" stopColor="#100204" />
        <stop offset="89%" stopColor="#220509" />
        <stop offset="100%" stopColor="#660711" />
      </linearGradient>
      <linearGradient id="usbGlassGreen" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#094222" />
        <stop offset="12%" stopColor="#0a1e13" />
        <stop offset="50%" stopColor="#06120b" />
        <stop offset="88%" stopColor="#0a1e13" />
        <stop offset="100%" stopColor="#094020" />
      </linearGradient>
      <linearGradient id="usbGlassDim" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#380c11" />
        <stop offset="14%" stopColor="#170c0e" />
        <stop offset="50%" stopColor="#11090b" />
        <stop offset="86%" stopColor="#170c0e" />
        <stop offset="100%" stopColor="#380c11" />
      </linearGradient>

      <filter id="usbNeonGlow" x="-40%" y="-40%" width="180%" height="180%">
        <feGaussianBlur stdDeviation="2.2" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <filter id="usbMatteGrain" x="0%" y="0%" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.18" numOctaves={3} seed={7} result="noise" />
        <feColorMatrix in="noise" type="saturate" values="0" result="gray" />
        <feComposite in="SourceGraphic" in2="gray" operator="arithmetic" k1={0} k2={1} k3={0.08} k4={-0.025} result="tex" />
        <feComposite in="tex" in2="SourceAlpha" operator="in" />
      </filter>
      <filter id="usbPlateRelief" x="-8%" y="-8%" width="116%" height="116%">
        <feDropShadow dx="0" dy="1.8" stdDeviation="1.8" floodColor="#000000" floodOpacity="0.92" />
      </filter>
    </defs>
  </svg>
);

export const UsbWireframeSilhouette: React.FC = () => (
  <svg viewBox="0 0 180 960" className="w-full h-full pointer-events-none" preserveAspectRatio="xMidYMid meet">
    <path
      d={OUTER_SILHOUETTE_PATH}
      fill="currentColor"
      fillOpacity={0.035}
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinejoin="round"
      strokeDasharray="6 4"
      opacity={0.78}
    />
  </svg>
);

interface CyberUsbStickProps {
  isAct: boolean;
  isPool: boolean;
  isExit: boolean;
  seed?: number;
}

export const CyberUsbStick: React.FC<CyberUsbStickProps> = ({ isAct, isPool, isExit, seed = 1.37 }) => {
  const rawId = useId();
  const uid = useMemo(() => `u${rawId.replace(/[^a-zA-Z0-9]/g, '')}`, [rawId]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const useGreen = !isAct && isExit;
  const chemMode = useGreen ? 'green' : isAct ? 'red' : 'dim';

  const shaderParams = useMemo(() => {
    let colCore: [number, number, number] = [1.0, 0.03, 0.08];
    let colHot: [number, number, number] = [1.0, 0.38, 0.34];
    let colDeep: [number, number, number] = [0.055, 0.008, 0.014];
    let intensity = 1.25;
    let activity = isAct ? 1.0 : 0.14;

    if (chemMode === 'green') {
      colCore = [0.06, 0.96, 0.38];
      colHot = [0.48, 1.0, 0.72];
      colDeep = [0.012, 0.055, 0.028];
      intensity = isAct ? 1.08 : 0.62;
      activity = isAct ? 1.0 : 0.24;
    } else if (chemMode === 'dim') {
      colCore = [0.85, 0.05, 0.10];
      colHot = [1.0, 0.28, 0.28];
      colDeep = [0.055, 0.012, 0.016];
      intensity = 0.52;
      activity = 0.12;
    }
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

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, VS_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FS_SRC);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uSeed = gl.getUniformLocation(prog, 'u_seed');
    const uColCore = gl.getUniformLocation(prog, 'u_colCore');
    const uColHot = gl.getUniformLocation(prog, 'u_colHot');
    const uColDeep = gl.getUniformLocation(prog, 'u_colDeep');
    const uIntensity = gl.getUniformLocation(prog, 'u_intensity');
    const uActivity = gl.getUniformLocation(prog, 'u_activity');
    gl.viewport(0, 0, canvas.width, canvas.height);

    let rafId = 0;
    const t0 = performance.now();
    const render = (now: number) => {
      if (gl.isContextLost()) return;
      const p = paramsRef.current;
      const elapsed = (now - t0) * 0.001 + 2.4;
      gl.useProgram(prog);
      gl.uniform1f(uTime, elapsed);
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
        // ignore cleanup error
      }
    };
  }, []);

  const neonBright = useGreen ? '#9effc8' : isAct ? '#ff8590' : '#d94c56';
  const neonDeep = useGreen ? '#0b6631' : isAct ? '#8c000c' : '#570a10';
  const pillFill = useGreen ? 'url(#usbGreenPillGrad)' : isAct ? 'url(#usbRedPillGrad)' : 'url(#usbDimPillGrad)';
  const switchFill = useGreen ? 'url(#usbGreenSwitchGrad)' : isAct ? 'url(#usbRedSwitchGrad)' : 'url(#usbDimSwitchGrad)';
  const glassFill = useGreen ? 'url(#usbGlassGreen)' : isAct ? 'url(#usbGlassRed)' : 'url(#usbGlassDim)';
  const steelV = isPool ? 'url(#usbSteelDarkV)' : 'url(#usbSteelV)';
  const steelH = isPool ? 'url(#usbSteelDarkH)' : 'url(#usbSteelH)';

  return (
    <>
      {/* LAYER 1: Prongs, Structural Chassis Backing & Dark Polycarbonate Base */}
      <svg viewBox="0 0 180 960" className="absolute inset-0 w-full h-full pointer-events-none" preserveAspectRatio="xMidYMid meet">
        {PRONG_CENTERS.map((cx, i) => {
          const bladePath = `M ${cx - 8.6} 879 L ${cx + 8.6} 879 L ${cx + 6.2} 908 L ${cx + 6.2} 933.5 L ${cx + 4.2} 935.5 L ${cx + 4.2} 953 L ${cx - 4.2} 953 L ${cx - 4.2} 935.5 L ${cx - 6.2} 933.5 L ${cx - 6.2} 908 Z`;
          return (
            <g key={cx}>
              <defs>
                <clipPath id={`${uid}-p${i}`}>
                  <path d={bladePath} />
                </clipPath>
              </defs>
              <rect x={cx - 10} y={877} width={20} height={4} fill="#090a0c" />
              <g clipPath={`url(#${uid}-p${i})`}>
                <rect x={cx - 9} y={879} width={18} height={29} fill="url(#usbProngTop)" />
                <rect x={cx - 9} y={908} width={18} height={45.5} fill="url(#usbProngMid)" />
                <line x1={cx - 6.4} y1={907.4} x2={cx + 6.4} y2={907.4} stroke="#ffffff" strokeWidth={0.9} opacity={0.7} />
                <line x1={cx - 6.4} y1={908.3} x2={cx + 6.4} y2={908.3} stroke="#56595e" strokeWidth={0.85} opacity={0.75} />
                <path
                  d={`M ${cx - 8.0} 879.5 L ${cx - 5.6} 908 L ${cx - 5.6} 933 L ${cx - 3.6} 935.5 L ${cx - 3.6} 952.5`}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={0.85}
                  opacity={0.58}
                />
                <path
                  d={`M ${cx + 8.0} 879.5 L ${cx + 5.6} 908 L ${cx + 5.6} 933 L ${cx + 3.6} 935.5 L ${cx + 3.6} 952.5`}
                  fill="none"
                  stroke="#484b50"
                  strokeWidth={0.9}
                  opacity={0.48}
                />
              </g>
              <path d={bladePath} fill="none" stroke="#3c3f44" strokeWidth={0.6} strokeLinejoin="miter" />
            </g>
          );
        })}

        <path d="M 24 313 L 152 313 L 152 435 L 106 394 L 106 357 L 24 357 Z" fill="#07080a" />
        <path
          d="M 22 540 L 160 540 L 160 767 L 144 783 L 144 797 L 148 801 L 148 848 L 32 848 L 32 812 L 20 800 L 20 759 L 36 743 L 36 725 L 20 709 L 20 668 L 36 652 L 36 636 L 20 620 Z"
          fill="#07080a"
        />
        <rect x={55} y={852} width={70} height={27} fill="#0b0c0e" />

        <path
          d="M 18 621 L 34 637 L 34 651 L 18 667 L 18 664 L 31.8 650.2 L 31.8 637.8 L 18 624 Z"
          fill={useGreen ? 'url(#usbPinchGlowGreen)' : 'url(#usbPinchGlowRed)'}
          opacity={isAct ? 0.72 : isExit ? 0.65 : 0.25}
        />
        <path
          d="M 18 710 L 34 726 L 34 742 L 18 758 L 18 755 L 31.8 741.2 L 31.8 726.8 L 18 713 Z"
          fill={useGreen ? 'url(#usbPinchGlowGreen)' : 'url(#usbPinchGlowRed)'}
          opacity={isAct ? 0.72 : isExit ? 0.65 : 0.25}
        />
        <path
          d="M 162 768.7 L 146 784.7 L 146 795.3 L 150 799.3 L 150 796.3 L 148.2 794.5 L 148.2 785.5 L 162 771.7 Z"
          fill={useGreen ? 'url(#usbPinchGlowGreen)' : 'url(#usbPinchGlowRed)'}
          opacity={isAct ? 0.72 : isExit ? 0.65 : 0.25}
        />

        <path
          d="M 41 26 L 139 26 L 152 36 L 152 135 L 138 145.5 L 138 167.5 L 152 177 L 149 315 L 31 315 L 28 177 L 42 167.5 L 42 145.5 L 28 135 L 28 36 Z"
          fill="#060708"
        />
        <path d={GLASS_POLY} fill={glassFill} />
        <path d={UPPER_BRIDGE_PATH} fill={glassFill} />
      </svg>

      {/* LAYER 2: REAL-TIME 60fps WEBGL GPU SHADER */}
      <canvas
        ref={canvasRef}
        width={180}
        height={960}
        className="absolute inset-0 w-full h-full pointer-events-none"
        style={{
          WebkitMaskImage: CANVAS_MASK_URL,
          maskImage: CANVAS_MASK_URL,
          WebkitMaskSize: '100% 100%',
          maskSize: '100% 100%',
          WebkitMaskRepeat: 'no-repeat',
          maskRepeat: 'no-repeat',
        }}
      />

      {/* LAYER 3: Clear Polycarbonate Optics + CNC Gunmetal Armor + Brushed Stainless Steel U-Frame */}
      <svg viewBox="0 0 180 960" className="absolute inset-0 w-full h-full pointer-events-none" preserveAspectRatio="xMidYMid meet">
        <defs>
          <clipPath id={`${uid}-steelU`}>
            <path d={STEEL_U_PATH} />
          </clipPath>
          <clipPath id={`${uid}-glass`}>
            <path d={GLASS_POLY} />
          </clipPath>
          <clipPath id={`${uid}-lowerArmor`}>
            <path d={LOWER_ARMOR_COMB_PATH} />
          </clipPath>
          <clipPath id={`${uid}-upperBridge`}>
            <path d={UPPER_BRIDGE_PATH} />
          </clipPath>
          <mask id={`${uid}-leftTabCutout`}>
            <rect x={0} y={0} width={180} height={960} fill="white" />
            {LEFT_TAB_YS.map((cy) => (
              <polygon
                key={cy}
                points={`12.6,${cy - 1.4} 15.2,${cy - 4.4} 26.2,${cy - 4.4} 27.4,${cy - 3.2} 27.4,${cy + 3.2} 26.2,${cy + 4.4} 15.2,${cy + 4.4} 12.6,${cy + 1.4}`}
                fill="black"
              />
            ))}
          </mask>
        </defs>

        {/* Clear Polycarbonate Outer Shell Optics */}
        <g clipPath={`url(#${uid}-glass)`}>
          <rect x={23} y={340} width={22} height={505} fill="url(#usbGlassBlackEdgeL)" />
          <rect x={135} y={425} width={22} height={420} fill="url(#usbGlassBlackEdgeR)" />
          <rect
            x={18}
            y={352}
            width={11.5}
            height={196}
            fill={useGreen ? 'url(#usbGlassLeftBevelGreen)' : 'url(#usbGlassLeftBevel)'}
            opacity={isAct ? 0.88 : 0.42}
          />
          <rect
            x={150.5}
            y={438}
            width={11.5}
            height={266}
            fill={useGreen ? 'url(#usbGlassRightBevelGreen)' : 'url(#usbGlassRightBevel)'}
            opacity={isAct ? 0.84 : 0.4}
          />
          <line x1={23.5} y1={354} x2={23.5} y2={544} stroke={neonBright} strokeWidth={1.05} opacity={isAct ? 0.56 : 0.2} />
          <line x1={25.3} y1={354} x2={25.3} y2={544} stroke="#050203" strokeWidth={1.6} opacity={0.88} />
          <line x1={156.5} y1={444} x2={156.5} y2={700} stroke={neonBright} strokeWidth={1.0} opacity={isAct ? 0.5 : 0.18} />
          <line x1={154.7} y1={444} x2={154.7} y2={700} stroke="#050203" strokeWidth={1.6} opacity={0.85} />
          <rect x={18} y={330} width={144} height={520} fill="url(#usbGlassSheen)" />
          <polygon points="18,352 104,352 40,636 18,636" fill="#ffffff" opacity={0.062} />
          <polygon points="162,476 162,568 116,732 92,732" fill="#ffffff" opacity={0.034} />
        </g>
        <path d={GLASS_POLY} fill="none" stroke="#09080a" strokeWidth={2.1} strokeLinejoin="round" />
        <path d={GLASS_POLY} fill="none" stroke={useGreen ? '#166e3d' : '#7a121d'} strokeWidth={1.05} strokeLinejoin="round" />
        <path
          d={GLASS_POLY}
          fill="none"
          stroke={useGreen ? 'rgba(130,255,185,0.34)' : 'rgba(255,125,140,0.42)'}
          strokeWidth={0.7}
          strokeLinejoin="round"
        />

        {/* Lower Gunmetal Armor + 3 '<' Bumpers + Symmetric 3-Slot Comb Collar */}
        <g mask={`url(#${uid}-leftTabCutout)`}>
          <g fill="url(#usbGunDiag)" filter="url(#usbGunMicroGrain)" stroke="#686d75" strokeWidth={0.85} strokeLinejoin="round">
            <path d="M 18 572 L 13 575.3 Q 10.5 577 10.5 580.5 L 10.5 608.5 Q 10.5 612 12.8 614.8 L 18 621 Z" />
            <path d="M 18 667 L 13 671 Q 10.5 673 10.5 676.5 L 10.5 697.5 Q 10.5 701 12.8 703.8 L 18 710 Z" />
            <path d="M 18 758 L 13 762 Q 10.5 764 10.5 767.5 L 10.5 788.5 Q 10.5 792 12.8 794.8 L 18 801 Z" />
          </g>
          <path
            d="M 11.7 579.5 L 11.7 609.5 M 11.7 675.5 L 11.7 698.5 M 11.7 766.5 L 11.7 789.5"
            stroke="#c4c9d1"
            strokeWidth={0.85}
            opacity={0.55}
            strokeLinecap="round"
          />

          <g clipPath={`url(#${uid}-lowerArmor)`}>
            <rect x={16} y={570} width={148} height={312} fill="url(#usbGunComb)" filter="url(#usbGunMicroGrain)" />
            <rect x={42} y={844} width={96} height={36} fill="url(#usbGunCombPlate)" filter="url(#usbGunMicroGrain)" />
            <rect x={44} y={845.5} width={92} height={4.5} fill="#d0d5de" opacity={0.16} />
            <polygon points="30,813 42,816.5 42,862 30,871" fill="url(#usbGunColL)" filter="url(#usbGunMicroGrain)" />
            <polygon points="138,803 150,799.3 150,871 138,862" fill="url(#usbGunColR)" filter="url(#usbGunMicroGrain)" />
            <g fill="#c2c8d2" opacity={0.28}>
              <polygon points="34,651 40,653.5 24,669.5 18,667" />
              <polygon points="34,742 40,744.5 24,760.5 18,758" />
              <polygon points="162,768.7 155.5,766 139.5,782 146,784.7" />
            </g>
            <g fill="#121418" opacity={0.34}>
              <polygon points="18,621 24,618.5 40,634.5 34,637" />
              <polygon points="18,710 24,707.5 40,723.5 34,726" />
              <polygon points="18,801 24,798.5 42,816.5 30,813" />
              <polygon points="146,795.3 139.5,798 138,803 150,799.3" />
            </g>
            <g strokeWidth={0.85} strokeLinecap="round">
              <g stroke="#14161a" opacity={0.42}>
                <line x1={18.5} y1={620.5} x2={23.5} y2={619} />
                <line x1={34.5} y1={636.5} x2={39.5} y2={635} />
                <line x1={18.5} y1={709.5} x2={23.5} y2={708} />
                <line x1={34.5} y1={725.5} x2={39.5} y2={724} />
                <line x1={18.5} y1={800.5} x2={23.5} y2={799} />
                <line x1={30.5} y1={813.2} x2={41.5} y2={816.2} />
                <line x1={146} y1={795.3} x2={139.5} y2={798} opacity={0.9} />
                <line x1={150} y1={799.3} x2={138} y2={803} opacity={0.9} />
              </g>
              <g stroke="#eef1f6" opacity={0.54}>
                <line x1={34.5} y1={651.5} x2={39.5} y2={653} />
                <line x1={18.5} y1={667.5} x2={23.5} y2={669} />
                <line x1={34.5} y1={742.5} x2={39.5} y2={744} />
                <line x1={18.5} y1={758.5} x2={23.5} y2={760} />
                <line x1={155.5} y1={766} x2={162} y2={768.7} opacity={0.92} />
                <line x1={139.5} y1={782} x2={146} y2={784.7} opacity={0.92} />
              </g>
            </g>
          </g>

          <path d={LOWER_ARMOR_COMB_PATH} fill="none" stroke="#6c7078" strokeWidth={0.95} strokeLinejoin="round" />
          <path
            d="M 18.8 572 L 18.8 589 M 18.8 601 L 18.8 618 Q 18.8 620.8 20.8 622.8 L 32.8 634.8 Q 34.8 636.8 34.8 639.8 L 34.8 648.2 Q 34.8 651.2 32.8 653.2 L 20.8 665.2 Q 18.8 667.2 18.8 670.2 L 18.8 682 M 18.8 694 L 18.8 707 Q 18.8 709.8 20.8 711.8 L 32.8 723.8 Q 34.8 725.8 34.8 728.8 L 34.8 739.2 Q 34.8 742.2 32.8 744.2 L 20.8 756.2 Q 18.8 758.2 18.8 761.2 L 18.8 774 M 18.8 786 L 18.8 798 Q 18.8 800.8 20.8 802.8 L 29.2 811.2 Q 31.2 813.2 31.2 816.2 L 31.2 870 L 37.5 877"
            fill="none"
            stroke="#dfe3ea"
            strokeWidth={1.0}
            opacity={0.68}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <path
            d="M 160.8 731 L 160.8 768.2 L 144.8 784.2 L 144.8 795.8 L 148.8 799.8 L 148.8 870 L 142.5 877"
            fill="none"
            stroke="#dfe3ea"
            strokeWidth={1.05}
            opacity={0.72}
            strokeLinejoin="miter"
          />
          <path d="M 43 846 L 43 861.5 L 33.5 871" fill="none" stroke="#0d0e11" strokeWidth={1.6} strokeLinejoin="miter" />
          <path d="M 137 846 L 137 861.5 L 146.5 871" fill="none" stroke="#0d0e11" strokeWidth={1.6} strokeLinejoin="miter" />
          <path d="M 44.2 847 L 44.2 862 L 35 871.2" fill="none" stroke="#d8dce4" strokeWidth={0.95} opacity={0.78} strokeLinejoin="miter" />
          <path d="M 135.8 847 L 135.8 862 L 145 871.2" fill="none" stroke="#d8dce4" strokeWidth={0.95} opacity={0.78} strokeLinejoin="miter" />
          <path d="M 42.2 839.5 L 47.5 844.8 L 132.5 844.8 L 137.8 839.5" fill="none" stroke="#c8ccd4" strokeWidth={1.0} opacity={0.72} strokeLinejoin="miter" />
          <path
            d="M 57.6 879 L 57.6 857 A 2.4 2.4 0 0 1 62.4 857 L 62.4 879 M 87.6 879 L 87.6 857 A 2.4 2.4 0 0 1 92.4 857 L 92.4 879 M 117.6 879 L 117.6 857 A 2.4 2.4 0 0 1 122.4 857 L 122.4 879"
            fill="none"
            stroke="#c4c8d0"
            strokeWidth={1.05}
            opacity={0.88}
          />
          <path
            d="M 37.5 877.8 L 57 877.8 M 63 877.8 L 87 877.8 M 93 877.8 L 117 877.8 M 123 877.8 L 142.5 877.8"
            stroke="#e4e7ec"
            strokeWidth={1.1}
            opacity={0.75}
          />
        </g>

        {/* 3 Polygonal Translucent Molded-Plastic Tabs (transparent optical shell over live GPU shader) */}
        {LEFT_TAB_YS.map((cy) => (
          <g key={cy}>
            <line x1={17.5} y1={cy - 5.4} x2={24.2} y2={cy - 5.4} stroke="#cfd3da" strokeWidth={0.9} opacity={0.82} />
            <line x1={17.5} y1={cy - 4.5} x2={24.2} y2={cy - 4.5} stroke="#090a0c" strokeWidth={0.85} />
            <line x1={17.5} y1={cy + 5.4} x2={24.2} y2={cy + 5.4} stroke="#cfd3da" strokeWidth={0.9} opacity={0.82} />
            <line x1={17.5} y1={cy + 4.5} x2={24.2} y2={cy + 4.5} stroke="#090a0c" strokeWidth={0.85} />
            <polygon
              points={`13.8,${cy - 1.2} 15.8,${cy - 3.5} 18.4,${cy - 3.5} 17.8,${cy + 3.5} 15.8,${cy + 3.5} 13.8,${cy + 1.2}`}
              fill="#ffffff"
              opacity={isAct ? 0.16 : 0.08}
            />
            <polygon
              points={`22.4,${cy - 3.8} 25.8,${cy - 3.8} 26.8,${cy - 2.8} 26.8,${cy + 2.8} 25.8,${cy + 3.8} 22.4,${cy + 3.8}`}
              fill="#090103"
              opacity={0.34}
            />
            <polygon
              points={`12.6,${cy - 1.4} 15.2,${cy - 4.4} 26.2,${cy - 4.4} 27.4,${cy - 3.2} 27.4,${cy + 3.2} 26.2,${cy + 4.4} 15.2,${cy + 4.4} 12.6,${cy + 1.4}`}
              fill="none"
              stroke={useGreen ? '#145c34' : '#5e0e16'}
              strokeWidth={0.9}
              strokeLinejoin="miter"
            />
            <polygon
              points={`12.6,${cy - 1.4} 15.2,${cy - 4.4} 26.2,${cy - 4.4} 27.4,${cy - 3.2} 27.4,${cy + 3.2} 26.2,${cy + 4.4} 15.2,${cy + 4.4} 12.6,${cy + 1.4}`}
              fill="none"
              stroke={useGreen ? 'rgba(130,255,185,0.40)' : 'rgba(255,130,145,0.48)'}
              strokeWidth={0.65}
              strokeLinejoin="miter"
            />
          </g>
        ))}

        {/* Side Clips */}
        <g>
          <rect x={12} y={545} width={22} height={26} rx={2.5} fill="url(#usbGunDiag)" filter="url(#usbGunMicroGrain)" stroke="#686c74" strokeWidth={0.95} />
          <line x1={14} y1={546.8} x2={32} y2={546.8} stroke="#c8cdd6" strokeWidth={0.9} opacity={0.58} />
          <line x1={13.8} y1={547} x2={13.8} y2={569} stroke="#a4a9b2" strokeWidth={0.85} opacity={0.46} />
          <rect x={141} y={702} width={22} height={28} rx={2.5} fill="url(#usbGunDiag)" filter="url(#usbGunMicroGrain)" stroke="#686c74" strokeWidth={0.95} />
          <line x1={143} y1={703.8} x2={161} y2={703.8} stroke="#c8cdd6" strokeWidth={0.9} opacity={0.58} />
          <line x1={161.2} y1={704} x2={161.2} y2={728} stroke="#b2b7c0" strokeWidth={0.95} opacity={0.52} />
        </g>

        {/* Waist Collar & Connected Stepped Bridge + Right Red Switch */}
        <path d="M 24 315 L 51 315 L 51 337 L 46 342 L 46 350 L 24 350 Z" fill="url(#usbGunWaist)" filter="url(#usbGunMicroGrain)" stroke="#646870" strokeWidth={0.9} strokeLinejoin="round" />
        <line x1={25.5} y1={316.5} x2={49.5} y2={316.5} stroke="#c4c9d2" strokeWidth={0.85} opacity={0.48} />
        <line x1={25.5} y1={317} x2={25.5} y2={348.5} stroke="#9ea4ae" strokeWidth={0.85} opacity={0.42} />

        <path d="M 118 315 L 152 315 L 152 430 L 113 395 L 113 355 L 108 350 L 105 350 L 105 332.5 L 118 332.5 Z" fill="url(#usbGunWaist)" filter="url(#usbGunMicroGrain)" stroke="#60646c" strokeWidth={0.9} strokeLinejoin="round" />
        <path d="M 106 333 L 118 333 L 118 349 L 113 355 L 108 350 L 106 350 Z" fill="#18191c" opacity={0.42} />
        <path d="M 118.2 316 L 118.2 349 L 113.2 355 L 113.2 394.5 L 150.5 427" fill="none" stroke="#a6acb6" strokeWidth={0.95} opacity={0.62} strokeLinejoin="miter" />
        <path d="M 117.1 333 L 117.1 348.5 L 112.1 354.5" fill="none" stroke="#111214" strokeWidth={0.9} opacity={0.72} />
        <line x1={119.5} y1={316.5} x2={150.5} y2={316.5} stroke="#b8bdc6" strokeWidth={0.85} opacity={0.42} />

        <path d="M 78 321 L 101 321 L 106 326 L 106 350 L 73 350 L 73 326 Z" fill="url(#usbGunWaist)" filter="url(#usbGunMicroGrain)" stroke="#72767e" strokeWidth={0.95} strokeLinejoin="round" />
        <line x1={78.5} y1={322.5} x2={100.5} y2={322.5} stroke="#c4c9d2" strokeWidth={0.85} opacity={0.45} />
        <line x1={75} y1={348.5} x2={104} y2={348.5} stroke="#cfd4dc" strokeWidth={0.85} opacity={0.58} />

        <path d="M 153 346 Q 149.5 346 147 349 L 130.5 367.5 Q 128 370.5 128 375 L 128 391 Q 128 395.5 131 398.5 L 149.5 417.5 Q 152 420 156 420 L 156 346 Z" fill="#07080a" />
        <path
          d="M 153 348 Q 150 348 148 351 L 132.5 368.5 Q 130 371.5 130 375.5 L 130 390.5 Q 130 394.5 132.8 397.2 L 150.5 415.5 Q 153.2 418 157 418 L 158 418 Q 162 418 162 413.5 L 162 352.5 Q 162 348 157.5 348 Z"
          fill={switchFill}
          stroke={neonDeep}
          strokeWidth={0.9}
          strokeLinejoin="round"
        />
        <path
          d="M 157.5 350.5 L 153 350.5 Q 150.8 350.5 149.2 352.5 L 134.5 369.5 Q 132.8 371.5 132.8 374.5 L 132.8 390 Q 132.8 392.8 134.8 394.8 L 151.5 412.5"
          fill="none"
          stroke="rgba(255,255,255,0.42)"
          strokeWidth={1.2}
          strokeLinecap="round"
        />
        <line x1={159.8} y1={354} x2={159.8} y2={412} stroke="rgba(0,0,0,0.34)" strokeWidth={1.4} strokeLinecap="round" />
        <g fill="#ffffff" opacity={0.94}>
          <rect x={146.2} y={368} width={3.4} height={3.4} rx={0.6} />
          <rect x={146.2} y={373.6} width={3.4} height={3.4} rx={0.6} />
          <rect x={151.6} y={373} width={3.4} height={3.4} rx={0.6} />
          <rect x={146.2} y={379.2} width={3.4} height={3.4} rx={0.6} />
          <rect x={151.6} y={379.2} width={3.4} height={3.4} rx={0.6} />
          <rect x={146.2} y={384.8} width={3.4} height={3.4} rx={0.6} />
          <rect x={151.6} y={384.8} width={3.4} height={3.4} rx={0.6} />
          <circle cx={137.2} cy={379} r={1.2} opacity={0.78} />
        </g>

        {/* Raised Flush-Fitted Matte-Graphite Head Plate + Monogram + Pill + Upper Bridge Optics */}
        <g filter="url(#usbPlateRelief)">
          <path
            d="M 41.2 26.8 L 138.8 26.8 L 151.2 36.5 L 151.2 52.5 L 141 59 L 141 79 L 151.2 85.5 L 151.2 134.5 L 137.2 145 L 137.2 168 L 151.2 177.5 L 148.2 313.5 L 120 313.5 L 120 299 L 113 291 L 113 226 L 115 223 L 115 159 A 25 25 0 0 0 65 159 L 65 223 L 67 226 L 67 289 L 60 298 L 60 313.5 L 31.8 313.5 L 28.8 177.5 L 42.8 168 L 42.8 145 L 28.8 134.5 L 28.8 85.5 L 39 79 L 39 59 L 28.8 52.5 L 28.8 36.5 Z"
            fill="url(#usbMatteBlack)"
            filter="url(#usbMatteGrain)"
            stroke="#3e4249"
            strokeWidth={1.2}
            strokeLinejoin="round"
          />
          <path
            d="M 42.2 28.6 L 137.8 28.6 L 149.4 37.5 L 149.4 51.5 L 139.2 58 L 139.2 80 L 149.4 86.5 L 149.4 133.5 L 135.4 144.2 L 135.4 169 L 149.4 178.5 L 146.4 311.8 L 121.8 311.8 L 121.8 298 L 114.8 290 L 114.8 225 L 116.8 222 L 116.8 159 A 26.8 26.8 0 0 0 63.2 159 L 63.2 222 L 65.2 225 L 65.2 288 L 58.2 297 L 58.2 311.8 L 33.6 311.8 L 30.6 178.5 L 44.6 169 L 44.6 144.2 L 30.6 133.5 L 30.6 86.5 L 40.8 80 L 40.8 58 L 30.6 51.5 L 30.6 37.5 Z"
            fill="none"
            stroke="#525761"
            strokeWidth={0.85}
            opacity={0.58}
            strokeLinejoin="round"
          />
        </g>

        <g>
          <rect x={62} y={58} width={56} height={66} rx={5} fill="#17191c" stroke="#363a40" strokeWidth={1.2} />
          <rect x={65} y={61} width={50} height={60} rx={3} fill="#121417" stroke="#08090b" strokeWidth={1.5} />
          <g fill="none" stroke="#383c43" strokeWidth={4.4} strokeLinecap="square" strokeLinejoin="miter">
            <path d="M 71 79 L 71 113 L 109 113 L 109 68 L 90 68 L 85 73 L 98 87 L 98 99 L 91 99 L 80 86 L 75 91 L 75 106 L 98 106" />
            <path d="M 71 67 L 76.5 67 L 94 86.5" />
            <line x1={98} y1={99} x2={109} y2={99} />
          </g>
          <g fill="none" stroke="#1e2024" strokeWidth={1.7} strokeLinecap="square" strokeLinejoin="miter">
            <path d="M 71 79 L 71 113 L 109 113 L 109 68 L 90 68 L 85 73 L 98 87 L 98 99 L 91 99 L 80 86 L 75 91 L 75 106 L 98 106" />
            <path d="M 71 67 L 76.5 67 L 94 86.5" />
          </g>
        </g>

        <g>
          <path d="M 68 160 A 22 22 0 0 1 112 160 L 112 213 Q 112 225 100 225 L 80 225 Q 68 225 68 213 Z" fill="#08090a" stroke="#2e3034" strokeWidth={1.4} />
          <path d="M 72 160 A 18 18 0 0 1 108 160 L 108 212 Q 108 221.5 98.5 221.5 L 81.5 221.5 Q 72 221.5 72 212 Z" fill="#190406" stroke={neonDeep} strokeWidth={1.2} />
          <path
            d="M 74.5 160 A 15.5 15.5 0 0 1 105.5 160 L 105.5 211 Q 105.5 219 97.5 219 L 82.5 219 Q 74.5 219 74.5 211 Z"
            fill={pillFill}
            filter={isAct ? 'url(#usbNeonGlow)' : undefined}
          />
          <path
            d="M 77 160 A 13 13 0 0 1 103 160 L 103 210 Q 103 216.5 96.5 216.5 L 83.5 216.5 Q 77 216.5 77 210 Z"
            fill="none"
            stroke={neonBright}
            strokeWidth={1.0}
            opacity={isAct ? 0.55 : 0.22}
          />
        </g>

        <g>
          <g clipPath={`url(#${uid}-upperBridge)`}>
            <rect x={71} y={230} width={5.5} height={66} fill={useGreen ? 'url(#usbGlassLeftBevelGreen)' : 'url(#usbGlassLeftBevel)'} opacity={0.72} />
            <rect x={103.5} y={230} width={5.5} height={66} fill={useGreen ? 'url(#usbGlassRightBevelGreen)' : 'url(#usbGlassRightBevel)'} opacity={0.65} />
            <polygon points="71,230 109,230 88,298 63,298" fill="#ffffff" opacity={0.09} />
          </g>
          <path d={UPPER_BRIDGE_PATH} fill="none" stroke={useGreen ? '#167540' : '#851420'} strokeWidth={1.15} strokeLinejoin="round" />
          <path d={UPPER_BRIDGE_PATH} fill="none" stroke={useGreen ? 'rgba(130,255,185,0.38)' : 'rgba(255,135,150,0.48)'} strokeWidth={0.85} strokeLinejoin="round" />
          <line x1={73} y1={230.8} x2={107} y2={230.8} stroke="#ffffff" strokeWidth={1.05} opacity={0.58} />
        </g>

        {/* Top Brushed Stainless Steel U-Frame & Tapered Feet */}
        <path
          d="M 14 128 L 36.8 147 L 36.8 166 L 14 184.5 L 12 183 L 33.8 164.8 L 33.8 148.2 L 12 129.5 Z"
          fill={useGreen ? 'url(#usbPinchGlowGreen)' : 'url(#usbPinchGlowRed)'}
          opacity={isAct ? 0.9 : isExit ? 0.8 : 0.35}
        />
        <path
          d="M 166 128 L 143.2 147 L 143.2 166 L 166 184.5 L 168 183 L 146.2 164.8 L 146.2 148.2 L 168 129.5 Z"
          fill={useGreen ? 'url(#usbPinchGlowGreen)' : 'url(#usbPinchGlowRed)'}
          opacity={isAct ? 0.9 : isExit ? 0.8 : 0.35}
        />

        <g clipPath={`url(#${uid}-steelU)`}>
          <rect x={6} y={6} width={38} height={298} fill={steelV} filter="url(#usbSteelBrushV)" />
          <rect x={136} y={6} width={38} height={298} fill={steelV} filter="url(#usbSteelBrushV)" />
          <polygon points="28,6 152,6 139,27 41,27" fill={steelH} filter="url(#usbSteelBrushH)" />
          <polygon points="6,6 28,6 41,27 28,37 6,28" fill="url(#usbSteelCorner)" filter="url(#usbSteelBrushV)" />
          <polygon points="174,6 152,6 139,27 152,37 174,28" fill="url(#usbSteelCorner)" filter="url(#usbSteelBrushV)" />
          <line x1={8} y1={123.5} x2={28} y2={135.2} stroke="#dce0e5" strokeWidth={0.85} opacity={0.48} />
          <line x1={8} y1={188.5} x2={28} y2={176.8} stroke="#dce0e5" strokeWidth={0.85} opacity={0.48} />
          <line x1={172} y1={123.5} x2={152} y2={135.2} stroke="#dce0e5" strokeWidth={0.85} opacity={0.48} />
          <line x1={172} y1={188.5} x2={152} y2={176.8} stroke="#dce0e5" strokeWidth={0.85} opacity={0.48} />
          <line x1={8} y1={122.4} x2={28} y2={134.2} stroke="#26282b" strokeWidth={0.8} opacity={0.42} />
          <line x1={8} y1={189.6} x2={28} y2={177.8} stroke="#26282b" strokeWidth={0.8} opacity={0.42} />
          <line x1={172} y1={122.4} x2={152} y2={134.2} stroke="#26282b" strokeWidth={0.8} opacity={0.42} />
          <line x1={172} y1={189.6} x2={152} y2={177.8} stroke="#26282b" strokeWidth={0.8} opacity={0.42} />
          <line x1={28} y1={8} x2={41} y2={26} stroke="#2c2e31" strokeWidth={1.15} opacity={0.68} />
          <line x1={8} y1={28} x2={28} y2={36} stroke="#ffffff" strokeWidth={1.15} opacity={0.72} />
          <line x1={152} y1={8} x2={139} y2={26} stroke="#2c2e31" strokeWidth={1.15} opacity={0.68} />
          <line x1={172} y1={28} x2={152} y2={36} stroke="#ffffff" strokeWidth={1.15} opacity={0.72} />
        </g>
        <path d={STEEL_U_PATH} fill="none" stroke="#3c3e42" strokeWidth={0.95} strokeLinejoin="miter" />
        <path d="M 28.5 9.5 L 151.5 9.5 M 41 25.5 L 139 25.5" stroke="#ffffff" strokeWidth={1.15} opacity={0.78} />
        <line x1={9.2} y1={28.5} x2={28.5} y2={9.2} stroke="#ffffff" strokeWidth={1.1} opacity={0.75} />
        <line x1={170.8} y1={28.5} x2={151.5} y2={9.2} stroke="#ffffff" strokeWidth={1.1} opacity={0.75} />
        <path d="M 9.4 29 L 9.4 123 L 37.2 146.8 L 37.2 166.2 L 9.4 189 L 15.3 300" fill="none" stroke="#eef0f3" strokeWidth={0.9} opacity={0.54} />
        <path d="M 170.6 29 L 170.6 123 L 142.8 146.8 L 142.8 166.2 L 170.6 189 L 164.7 300" fill="none" stroke="#eef0f3" strokeWidth={0.9} opacity={0.54} />
        <path d="M 27.5 135 L 41.2 145.6 L 41.2 167.4 L 27.5 177" fill="none" stroke="#d4d8de" strokeWidth={0.8} opacity={0.45} />
        <path d="M 152.5 135 L 138.8 145.6 L 138.8 167.4 L 152.5 177" fill="none" stroke="#d4d8de" strokeWidth={0.8} opacity={0.45} />
        <polygon points="28,54 38,60 38,78 28,84" fill="url(#usbSteelCorner)" stroke="#e2e4e8" strokeWidth={1.15} strokeLinejoin="miter" />
        <polygon points="152,54 142,60 142,78 152,84" fill="url(#usbSteelCorner)" stroke="#e2e4e8" strokeWidth={1.15} strokeLinejoin="miter" />
        <path d="M 14 302.5 L 31 302.5 L 31 311 L 26.5 315 L 18 315 L 14 311 Z" fill="url(#usbSteelCorner)" stroke="#2c2e31" strokeWidth={0.95} strokeLinejoin="miter" />
        <path d="M 166 302.5 L 149 302.5 L 149 311 L 153.5 315 L 162 315 L 166 311 Z" fill="url(#usbSteelCorner)" stroke="#2c2e31" strokeWidth={0.95} strokeLinejoin="miter" />
        <line x1={18.2} y1={313.6} x2={26.5} y2={313.6} stroke="#d8dade" strokeWidth={0.95} opacity={0.72} />
        <line x1={153.5} y1={313.6} x2={161.8} y2={313.6} stroke="#d8dade" strokeWidth={0.95} opacity={0.72} />
      </svg>
    </>
  );
};
