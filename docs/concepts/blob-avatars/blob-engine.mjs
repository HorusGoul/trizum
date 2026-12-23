// Shared v2 Graphic Blob Avatar Engine — clean simple shapes, basic gradients by default,
// optional graphic skins, expressive eye pairs (no forced cute mouths), and crisp accessories.

export const SILHOUETTES = {
  orb: { label: "Orb", hatY: 16, eyeY: 48, extraY: 64 },
  pebble: { label: "Pebble", hatY: 18, eyeY: 50, extraY: 65 },
  pill: { label: "Pill", hatY: 12, eyeY: 43, extraY: 60 },
  amoeba: { label: "Amoeba", hatY: 18, eyeY: 50, extraY: 65 },
  arch: { label: "Arch", hatY: 15, eyeY: 47, extraY: 64 },
  squircle: { label: "Squircle", hatY: 16, eyeY: 48, extraY: 64 },
};

// Default basic 2-stop modern gradients (clean, no noise/texture)
export const COLORS = {
  cobalt: { label: "Cobalt", c1: "#60A5FA", c2: "#2563EB", angle: 140, ink: "#09090B" },
  coral: { label: "Coral", c1: "#FB7185", c2: "#F97316", angle: 135, ink: "#09090B" },
  mint: { label: "Mint", c1: "#34D399", c2: "#0D9488", angle: 145, ink: "#09090B" },
  violet: { label: "Violet", c1: "#C084FC", c2: "#6D28D9", angle: 140, ink: "#09090B" },
  amber: { label: "Amber", c1: "#FCD34D", c2: "#EA580C", angle: 135, ink: "#09090B" },
  cyan: { label: "Cyan", c1: "#38BDF8", c2: "#0284C7", angle: 145, ink: "#09090B" },
  lime: { label: "Lime", c1: "#BEF264", c2: "#16A34A", angle: 140, ink: "#09090B" },
  slate: { label: "Slate", c1: "#CBD5E1", c2: "#475569", angle: 145, ink: "#09090B" },
};

// Optional graphic skins (default = "none", pure basic gradient)
export const SKINS = {
  none: { label: "Gradient" },
  stripes: { label: "Stripes" },
  dots: { label: "Halftone" },
  check: { label: "Checker" },
  topo: { label: "Topo" },
  chrome: { label: "Chrome" },
  split: { label: "Duotone" },
  grid: { label: "Grid" },
};

// Simple expressive eye pairs — no forced mouth or kawaii shines
export const EYES = {
  pills: { label: "Pills" },
  classic: { label: "Classic" },
  sly: { label: "Deadpan" },
  wide: { label: "Wide" },
  focused: { label: "Focused" },
  googly: { label: "Googly" },
  happy: { label: "Happy" },
};

export const HATS = {
  none: { label: "None" },
  cap: { label: "Cap" },
  beanie: { label: "Beanie" },
  bucket: { label: "Bucket" },
  crown: { label: "Crown" },
  horns: { label: "Horns" },
  sprout: { label: "Sprout" },
};

export const GLASSES = {
  none: { label: "None" },
  shades: { label: "Shades" },
  visor: { label: "Visor" },
  round: { label: "Wire" },
  pixel: { label: "Pixel" },
  monocle: { label: "Monocle" },
  heart: { label: "Hearts" },
};

export const EXTRAS = {
  none: { label: "None" },
  headphones: { label: "Cans" },
  mustache: { label: "Stache" },
  bandaid: { label: "Patch" },
  piercing: { label: "Hoop" },
  bowtie: { label: "Bowtie" },
  blush: { label: "Blush" },
};

let uidCounter = 0;

// Smooth closed Catmull-Rom spline through N polar points -> SVG cubic Bezier path
function closedSplinePath(pts) {
  const n = pts.length;
  let d = "";

  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;

    if (i === 0) d += `M ${p1[0].toFixed(2)},${p1[1].toFixed(2)} `;
    d += `C ${cp1x.toFixed(2)},${cp1y.toFixed(2)} ${cp2x.toFixed(2)},${cp2y.toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)} `;
  }

  return d + "Z";
}

// Compute organic animated silhouette path for each simple blob shape
function getSilhouettePath(silhouetteKey, t, phase, staticMode) {
  const w = staticMode ? 0 : 1;

  const cx = 50,
    cy = 53;

  if (silhouetteKey === "orb") {
    const n = 8;
    const pts = [];

    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;

      const dr =
        w *
        (Math.sin(t * 2.1 + phase + i * 1.7) * 1.45 +
          Math.cos(t * 1.4 + phase * 0.7 - i * 1.1) * 0.9);

      const r = 34.5 + dr;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }

    return closedSplinePath(pts);
  }

  if (silhouetteKey === "pebble") {
    // Smooth asymmetric river pebble (slightly wider at bottom, gentle organic shift)
    const base = [
      [50, 19],
      [73, 25],
      [84, 46],
      [83, 70],
      [68, 86],
      [48, 87],
      [28, 84],
      [16, 67],
      [18, 42],
      [30, 23],
    ];

    const pts = base.map(([x, y], i) => [
      x + w * Math.sin(t * 1.9 + phase + i * 1.3) * 1.3,
      y + w * Math.cos(t * 1.6 + phase + i * 1.1) * 1.2,
    ]);

    return closedSplinePath(pts);
  }

  if (silhouetteKey === "pill") {
    // Clean tall rounded capsule-blob with soft breathing walls
    const bow = w * Math.sin(t * 2.2 + phase) * 1.6;

    const pts = [
      [50, 13],
      [70, 17],
      [77 + bow, 38],
      [77 - bow * 0.6, 66],
      [70, 84],
      [50, 88],
      [30, 84],
      [23 + bow * 0.6, 66],
      [23 - bow, 38],
      [30, 17],
    ];

    return closedSplinePath(pts);
  }

  if (silhouetteKey === "amoeba") {
    // Classic playful organic undulating blob
    const n = 9;
    const pts = [];

    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;

      const lobe =
        Math.sin(a * 3 + 0.5 + (staticMode ? 0 : t * 0.65 + phase)) * 4.4 +
        Math.cos(a * 2 - 0.8 - (staticMode ? 0 : t * 0.9 + phase)) * 2.6;

      const r = 33.5 + lobe;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }

    return closedSplinePath(pts);
  }

  if (silhouetteKey === "arch") {
    // Bold Bauhaus arch / dome blob with soft organic base
    const sway = w * Math.sin(t * 2.0 + phase) * 1.4;

    const pts = [
      [50 + sway * 0.4, 16],
      [72 + sway * 0.3, 24],
      [81, 46],
      [82, 74],
      [74, 86],
      [50, 87],
      [26, 86],
      [18, 74],
      [19, 46],
      [28 + sway * 0.3, 24],
    ];

    return closedSplinePath(pts);
  }

  // squircle
  const n = 12;
  const pts = [];

  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;

    const ca = Math.cos(a),
      sa = Math.sin(a);

    const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.72);
    const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.72);
    const wobble = w * Math.sin(t * 2.0 + phase + i * 1.4) * 1.1;
    pts.push([cx + sx * (35 + wobble), cy + sy * (34 + wobble)]);
  }

  return closedSplinePath(pts);
}

function renderSkinOverlay(skinKey, t, id) {
  if (!skinKey || skinKey === "none") return "";

  if (skinKey === "stripes") {
    return `
      <g opacity="0.24" transform="rotate(-24 50 50)">
        <rect x="-10" y="6"  width="130" height="9" fill="#09090B"/>
        <rect x="-10" y="26" width="130" height="9" fill="#09090B"/>
        <rect x="-10" y="46" width="130" height="9" fill="#09090B"/>
        <rect x="-10" y="66" width="130" height="9" fill="#09090B"/>
        <rect x="-10" y="86" width="130" height="9" fill="#09090B"/>
      </g>`;
  }

  if (skinKey === "dots") {
    let circles = "";

    for (let y = 16; y <= 88; y += 13) {
      for (let x = 14; x <= 88; x += 13) {
        const ox = ((y / 13) % 2) * 6.5;
        circles += `<circle cx="${x + ox}" cy="${y}" r="2.7" fill="#09090B"/>`;
      }
    }

    return `<g opacity="0.22">${circles}</g>`;
  }

  if (skinKey === "check") {
    let rects = "";
    const s = 14;

    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        if ((r + c) % 2 === 0) {
          rects += `<rect x="${8 + c * s}" y="${8 + r * s}" width="${s}" height="${s}" fill="#09090B"/>`;
        }
      }
    }

    return `<g opacity="0.2">${rects}</g>`;
  }

  if (skinKey === "topo") {
    return `
      <g fill="none" stroke="#FFFFFF" stroke-width="1.6" opacity="0.26">
        <path d="M 10,32 Q 36,18 62,32 T 96,26"/>
        <path d="M 8,48 Q 34,34 60,48 T 96,42"/>
        <path d="M 8,65 Q 38,52 64,66 T 96,60"/>
        <path d="M 12,80 Q 42,68 68,81 T 94,76"/>
      </g>`;
  }

  if (skinKey === "chrome") {
    const shift = Math.sin(t * 1.8) * 14;

    return `
      <defs>
        <linearGradient id="${id}-chr" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#F8FAFC"/>
          <stop offset="28%" stop-color="#94A3B8"/>
          <stop offset="48%" stop-color="#1E293B"/>
          <stop offset="62%" stop-color="#E2E8F0"/>
          <stop offset="82%" stop-color="#64748B"/>
          <stop offset="100%" stop-color="#F1F5F9"/>
        </linearGradient>
      </defs>
      <rect x="-20" y="-20" width="140" height="140" fill="url(#${id}-chr)"/>
      <rect x="${(26 + shift).toFixed(1)}" y="-10" width="14" height="120" fill="#FFFFFF" opacity="0.32" transform="rotate(24 50 50)"/>`;
  }

  if (skinKey === "split") {
    return `<path d="M 54,0 L 105,0 L 105,105 L 34,105 Z" fill="#09090B" opacity="0.24"/>`;
  }

  if (skinKey === "grid") {
    let lines = "";

    for (let i = 16; i <= 88; i += 12) {
      lines += `<line x1="${i}" y1="0" x2="${i}" y2="100"/><line x1="0" y1="${i}" x2="100" y2="${i}"/>`;
    }

    return `<g stroke="#FFFFFF" stroke-width="1.1" opacity="0.22">${lines}</g>`;
  }

  return "";
}

function renderEyes(eyeKey, eyeY, gazeX, gazeY, blinkAmt) {
  const gx = Math.max(-3.6, Math.min(3.6, gazeX));
  const gy = Math.max(-3.0, Math.min(3.0, gazeY));

  const lx = 38.5,
    rx = 61.5;

  const openY = Math.max(0.08, 1 - blinkAmt * 0.92);

  if (eyeKey === "pills") {
    // Ultra-clean minimalist vertical pill eyes — iconic, deadpan, zero clutter
    return `
      <g transform="translate(${(gx * 0.95).toFixed(1)},${(gy * 0.85).toFixed(1)})">
        <g transform="translate(${lx},${eyeY}) scale(1,${openY.toFixed(2)})">
          <rect x="-3.4" y="-6.6" width="6.8" height="13.2" rx="3.4" fill="#09090B"/>
        </g>
        <g transform="translate(${rx},${eyeY}) scale(1,${openY.toFixed(2)})">
          <rect x="-3.4" y="-6.6" width="6.8" height="13.2" rx="3.4" fill="#09090B"/>
        </g>
      </g>`;
  }

  if (eyeKey === "sly") {
    // Cool half-lidded deadpan eyes — crisp bottom semicircle + flat lid bar
    return `
      <g>
        <g transform="translate(${lx},${eyeY}) scale(1,${openY.toFixed(2)})">
          <path d="M -6.6,-1.2 L 6.6,-1.2 A 6.6,6.6 0 0 1 -6.6,-1.2 Z" fill="#FFFFFF"/>
          <circle cx="${(gx * 0.55).toFixed(1)}" cy="${(1.4 + gy * 0.35).toFixed(1)}" r="2.7" fill="#09090B"/>
          <line x1="-7.2" y1="-1.2" x2="7.2" y2="-1.2" stroke="#09090B" stroke-width="2.6" stroke-linecap="round"/>
        </g>
        <g transform="translate(${rx},${eyeY}) scale(1,${openY.toFixed(2)})">
          <path d="M -6.6,-1.2 L 6.6,-1.2 A 6.6,6.6 0 0 1 -6.6,-1.2 Z" fill="#FFFFFF"/>
          <circle cx="${(gx * 0.55).toFixed(1)}" cy="${(1.4 + gy * 0.35).toFixed(1)}" r="2.7" fill="#09090B"/>
          <line x1="-7.2" y1="-1.2" x2="7.2" y2="-1.2" stroke="#09090B" stroke-width="2.6" stroke-linecap="round"/>
        </g>
      </g>`;
  }

  if (eyeKey === "focused") {
    // Angled minimal eyes (slightly mischievous / locked-in)
    return `
      <g transform="translate(${(gx * 0.7).toFixed(1)},${(gy * 0.6).toFixed(1)})">
        <g transform="translate(${lx},${eyeY}) scale(1,${openY.toFixed(2)})">
          <circle cx="0" cy="1" r="6.0" fill="#FFFFFF"/>
          <circle cx="${(gx * 0.45).toFixed(1)}" cy="${(1.2 + gy * 0.4).toFixed(1)}" r="3.2" fill="#09090B"/>
          <line x1="-7.2" y1="-5.2" x2="6.5" y2="-2.2" stroke="#09090B" stroke-width="3.2" stroke-linecap="round"/>
        </g>
        <g transform="translate(${rx},${eyeY}) scale(1,${openY.toFixed(2)})">
          <circle cx="0" cy="1" r="6.0" fill="#FFFFFF"/>
          <circle cx="${(gx * 0.45).toFixed(1)}" cy="${(1.2 + gy * 0.4).toFixed(1)}" r="3.2" fill="#09090B"/>
          <line x1="-6.5" y1="-2.2" x2="7.2" y2="-5.2" stroke="#09090B" stroke-width="3.2" stroke-linecap="round"/>
        </g>
      </g>`;
  }

  if (eyeKey === "wide") {
    // Bold geometric saucer eyes with sharp pupils (no anime catchlights)
    return `
      <g>
        <g transform="translate(${lx},${eyeY}) scale(1,${openY.toFixed(2)})">
          <circle cx="0" cy="0" r="8.2" fill="#FFFFFF"/>
          <circle cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="4.1" fill="#09090B"/>
        </g>
        <g transform="translate(${rx},${eyeY}) scale(1,${openY.toFixed(2)})">
          <circle cx="0" cy="0" r="8.2" fill="#FFFFFF"/>
          <circle cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="4.1" fill="#09090B"/>
        </g>
      </g>`;
  }

  if (eyeKey === "googly") {
    return `
      <g>
        <g transform="translate(${lx - 0.5},${eyeY + 0.5}) scale(1,${openY.toFixed(2)})">
          <circle cx="0" cy="0" r="8.2" fill="#FFFFFF"/>
          <circle cx="${(gx * 1.0 - 1.2).toFixed(1)}" cy="${(gy * 0.9 + 1.0).toFixed(1)}" r="3.6" fill="#09090B"/>
        </g>
        <g transform="translate(${rx + 0.5},${eyeY - 1.5}) scale(1,${openY.toFixed(2)})">
          <circle cx="0" cy="0" r="6.0" fill="#FFFFFF"/>
          <circle cx="${(gx * 0.8 + 1.1).toFixed(1)}" cy="${(gy * 0.8 - 0.9).toFixed(1)}" r="2.8" fill="#09090B"/>
        </g>
      </g>`;
  }

  if (eyeKey === "happy") {
    // Opt-in cheerful arcs
    return `
      <g stroke="#09090B" stroke-width="3.4" stroke-linecap="round" fill="none" transform="translate(${(gx * 0.5).toFixed(1)},${(gy * 0.4).toFixed(1)})">
        <path d="M ${lx - 5.5},${eyeY + 2} Q ${lx},${eyeY - 6} ${lx + 5.5},${eyeY + 2}"/>
        <path d="M ${rx - 5.5},${eyeY + 2} Q ${rx},${eyeY - 6} ${rx + 5.5},${eyeY + 2}"/>
      </g>`;
  }

  // classic: clean white rounds + crisp dark tracking pupils
  return `
    <g>
      <g transform="translate(${lx},${eyeY}) scale(1,${openY.toFixed(2)})">
        <circle cx="0" cy="0" r="6.4" fill="#FFFFFF"/>
        <circle cx="${(gx * 0.8).toFixed(1)}" cy="${(gy * 0.8).toFixed(1)}" r="3.6" fill="#09090B"/>
      </g>
      <g transform="translate(${rx},${eyeY}) scale(1,${openY.toFixed(2)})">
        <circle cx="0" cy="0" r="6.4" fill="#FFFFFF"/>
        <circle cx="${(gx * 0.8).toFixed(1)}" cy="${(gy * 0.8).toFixed(1)}" r="3.6" fill="#09090B"/>
      </g>
    </g>`;
}

function renderGlasses(type, eyeY, gazeX) {
  if (!type || type === "none") return "";
  const ox = (gazeX * 0.35).toFixed(1);

  if (type === "shades") {
    return `
      <g transform="translate(${ox},0)">
        <rect x="23" y="${eyeY - 6.5}" width="24" height="13.5" rx="4" fill="#09090B"/>
        <rect x="53" y="${eyeY - 6.5}" width="24" height="13.5" rx="4" fill="#09090B"/>
        <rect x="46" y="${eyeY - 3.5}" width="8" height="3.2" fill="#09090B"/>
        <path d="M 27,${eyeY - 4} L 33,${eyeY - 4} L 29,${eyeY + 4} L 26,${eyeY + 4} Z" fill="rgba(255,255,255,0.2)"/>
        <path d="M 57,${eyeY - 4} L 63,${eyeY - 4} L 59,${eyeY + 4} L 56,${eyeY + 4} Z" fill="rgba(255,255,255,0.2)"/>
      </g>`;
  }

  if (type === "visor") {
    return `
      <g transform="translate(${ox},0)">
        <rect x="20" y="${eyeY - 6.5}" width="60" height="13" rx="6.5" fill="#09090B"/>
        <rect x="23" y="${eyeY - 4}" width="54" height="8" rx="4" fill="#38BDF8" opacity="0.88"/>
        <path d="M 28,${eyeY - 3.5} L 42,${eyeY - 3.5} L 36,${eyeY + 3.5} L 25,${eyeY + 3.5} Z" fill="#FFFFFF" opacity="0.45"/>
      </g>`;
  }

  if (type === "round") {
    return `
      <g transform="translate(${ox},0)" stroke="#18181B" stroke-width="2.4" fill="rgba(255,255,255,0.1)">
        <circle cx="38.5" cy="${eyeY}" r="9.6"/>
        <circle cx="61.5" cy="${eyeY}" r="9.6"/>
        <line x1="48.1" y1="${eyeY}" x2="51.9" y2="${eyeY}"/>
        <line x1="28.9" y1="${eyeY}" x2="21.5" y2="${eyeY - 1.5}"/>
        <line x1="71.1" y1="${eyeY}" x2="78.5" y2="${eyeY - 1.5}"/>
      </g>`;
  }

  if (type === "pixel") {
    return `
      <g transform="translate(${ox},0)" fill="#09090B">
        <rect x="22" y="${eyeY - 5}" width="56" height="3.8"/>
        <rect x="25" y="${eyeY - 1.2}" width="21" height="7"/>
        <rect x="54" y="${eyeY - 1.2}" width="21" height="7"/>
        <rect x="28" y="${eyeY}" width="4" height="2.2" fill="#FFFFFF"/>
        <rect x="57" y="${eyeY}" width="4" height="2.2" fill="#FFFFFF"/>
      </g>`;
  }

  if (type === "monocle") {
    return `
      <g transform="translate(${ox},0)">
        <circle cx="61.5" cy="${eyeY}" r="10" stroke="#FACC15" stroke-width="2.4" fill="rgba(250,204,21,0.12)"/>
        <path d="M 71.5,${eyeY + 2} Q 75,${eyeY + 14} 71,${eyeY + 24}" stroke="#FACC15" stroke-width="1.6" stroke-dasharray="2.5 2.5" fill="none"/>
      </g>`;
  }

  if (type === "heart") {
    return `
      <g transform="translate(${ox},0)" stroke="#18181B" stroke-width="2.3" fill="rgba(255,255,255,0.28)">
        <path d="M 38.5,${eyeY + 7.5} C 27.5,${eyeY + 1} 27.5,${eyeY - 8.5} 34,${eyeY - 7.5} C 36.5,${eyeY - 7} 38.5,${eyeY - 4} 38.5,${eyeY - 4} C 38.5,${eyeY - 4} 40.5,${eyeY - 7} 43,${eyeY - 7.5} C 49.5,${eyeY - 8.5} 49.5,${eyeY + 1} 38.5,${eyeY + 7.5} Z"/>
        <path d="M 61.5,${eyeY + 7.5} C 50.5,${eyeY + 1} 50.5,${eyeY - 8.5} 57,${eyeY - 7.5} C 59.5,${eyeY - 7} 61.5,${eyeY - 4} 61.5,${eyeY - 4} C 61.5,${eyeY - 4} 63.5,${eyeY - 7} 66,${eyeY - 7.5} C 72.5,${eyeY - 8.5} 72.5,${eyeY + 1} 61.5,${eyeY + 7.5} Z"/>
        <line x1="48" y1="${eyeY - 3}" x2="52" y2="${eyeY - 3}"/>
      </g>`;
  }

  return "";
}

function renderHat(hat, hatY, t, staticMode) {
  if (!hat || hat === "none") return "";
  const sway = staticMode ? 0 : Math.sin(t * 2.1) * 1.8;

  if (hat === "cap") {
    return `
      <g transform="translate(50,${hatY + 7}) rotate(${(sway * 0.4).toFixed(1)})">
        <path d="M -21,0 C -21,-15 -10,-19 0,-19 C 11,-19 21,-14 21,0 Z" fill="#E4E4E7"/>
        <path d="M -21,-2 L 32,-1 Q 33,4 23,5 L -21,3 Z" fill="#A1A1AA"/>
        <circle cx="0" cy="-19.5" r="2.2" fill="#A1A1AA"/>
      </g>`;
  }

  if (hat === "beanie") {
    return `
      <g transform="translate(50,${hatY + 7}) rotate(${(sway * 0.4).toFixed(1)})">
        <path d="M -22,0 C -21,-17 -11,-20 0,-20 C 11,-20 21,-17 22,0 Z" fill="#52525B"/>
        <rect x="-24" y="-3" width="48" height="9" rx="4.5" fill="#71717A"/>
        <line x1="-10" y1="-3" x2="-10" y2="6" stroke="#3F3F46" stroke-width="1.6" opacity="0.7"/>
        <line x1="0"   y1="-3" x2="0"   y2="6" stroke="#3F3F46" stroke-width="1.6" opacity="0.7"/>
        <line x1="10"  y1="-3" x2="10"  y2="6" stroke="#3F3F46" stroke-width="1.6" opacity="0.7"/>
      </g>`;
  }

  if (hat === "bucket") {
    return `
      <g transform="translate(50,${hatY + 7}) rotate(${(sway * 0.4).toFixed(1)})">
        <path d="M -18,-1 L -14,-15 L 14,-15 L 18,-1 Z" fill="#E4E4E7"/>
        <path d="M -28,4 Q 0,-4 28,4 Q 0,8 -28,4 Z" fill="#A1A1AA"/>
      </g>`;
  }

  if (hat === "crown") {
    return `
      <g transform="translate(54,${hatY + 2}) rotate(${(10 + sway * 0.5).toFixed(1)})">
        <path d="M -13,3 L -15,-10 L -5,-3 L 0,-13 L 5,-3 L 15,-10 L 13,3 Z" fill="#FACC15"/>
      </g>`;
  }

  if (hat === "horns") {
    return `
      <g transform="translate(50,${hatY + 5})">
        <path d="M -15,3 C -23,-2 -24,-12 -16,-15 C -17,-9 -12,-5 -8,-2 Z" fill="#F43F5E"/>
        <path d="M 15,3 C 23,-2 24,-12 16,-15 C 17,-9 12,-5 8,-2 Z" fill="#F43F5E"/>
      </g>`;
  }

  if (hat === "sprout") {
    return `
      <g transform="translate(50,${hatY + 2}) rotate(${(sway * 1.4).toFixed(1)})">
        <path d="M 0,2 Q 1,-8 0,-13" stroke="#16A34A" stroke-width="2.8" stroke-linecap="round" fill="none"/>
        <path d="M 0,-10 C -11,-15 -14,-6 -5,-4 C -2,-3 0,-7 0,-10 Z" fill="#4ADE80"/>
        <path d="M 0,-11 C 11,-17 15,-7 6,-5 C 2,-4 0,-8 0,-11 Z" fill="#22C55E"/>
      </g>`;
  }

  return "";
}

function renderExtras(extra, silhouette) {
  if (!extra || extra === "none") return "";
  const ey = silhouette.extraY;

  if (extra === "headphones") {
    return `
      <g>
        <path d="M 15,50 C 14,13 86,13 85,50" fill="none" stroke="#A1A1AA" stroke-width="4.8" stroke-linecap="round"/>
        <rect x="8"  y="40" width="11" height="23" rx="5.5" fill="#52525B"/>
        <rect x="81" y="40" width="11" height="23" rx="5.5" fill="#52525B"/>
        <rect x="10.5" y="44" width="3.2" height="15" rx="1.6" fill="#E4E4E7"/>
        <rect x="86.3" y="44" width="3.2" height="15" rx="1.6" fill="#E4E4E7"/>
      </g>`;
  }

  if (extra === "mustache") {
    return `
      <path d="M 50,${ey - 2} C 45,-5 38,${ey - 2} 35,${ey + 2} C 41,${ey + 5} 47,${ey + 2} 50,${ey + 1} C 53,${ey + 2} 59,${ey + 5} 65,${ey + 2} C 62,${ey - 2} 55,-5 50,${ey - 2} Z" fill="#18181B" transform="translate(0,0)"/>
      <path d="M 50,${ey - 1} Q 43,${ey - 5} 35,${ey + 2} Q 42,${ey + 5} 50,${ey + 2} Q 58,${ey + 5} 65,${ey + 2} Q 57,${ey - 5} 50,${ey - 1} Z" fill="#18181B"/>`;
  }

  if (extra === "bandaid") {
    return `
      <g transform="translate(71,${ey - 2}) rotate(-22)">
        <rect x="-8" y="-3.5" width="16" height="7" rx="3.2" fill="#FDE68A"/>
        <rect x="-3" y="-3.5" width="6" height="7" fill="#FEF3C7"/>
      </g>`;
  }

  if (extra === "piercing") {
    return `<circle cx="83" cy="${ey - 6}" r="4.8" fill="none" stroke="#E4E4E7" stroke-width="2.4"/>`;
  }

  if (extra === "bowtie") {
    return `
      <g transform="translate(50,${ey + 9})">
        <path d="M -11,-4.5 L 0,0 L -11,4.5 Z M 11,-4.5 L 0,0 L 11,4.5 Z" fill="#18181B"/>
        <circle cx="0" cy="0" r="2.6" fill="#3F3F46"/>
      </g>`;
  }

  if (extra === "blush") {
    return `
      <ellipse cx="27" cy="${ey - 6}" rx="5.8" ry="3.2" fill="#FB7185" opacity="0.52"/>
      <ellipse cx="73" cy="${ey - 6}" rx="5.8" ry="3.2" fill="#FB7185" opacity="0.52"/>`;
  }

  return "";
}

export function createBlobSVG(spec, opts = {}) {
  const {
    t = 0,
    phase = 0,
    gazeX = 0,
    gazeY = 0,
    squish = 0,
    size = "100%",
    staticMode = false,
  } = opts;

  const silhouetteKey = spec.shape || "orb";
  const silhouette = SILHOUETTES[silhouetteKey] || SILHOUETTES.orb;
  const col = COLORS[spec.color] || COLORS.cobalt;
  const skinKey = spec.skin || "none";
  const id = "v2b" + ++uidCounter;

  const path = getSilhouettePath(silhouetteKey, t, phase, staticMode);

  // Subtle elastic squish on interaction + gentle organic vertical float
  const bobY = staticMode ? 0 : Math.sin(t * 2.2 + phase) * 1.4;
  const sx = 1 + squish * 0.14;
  const sy = 1 - squish * 0.12;

  // Natural deterministic blink every ~4.4s
  const period = 4.4;
  const bl = (((t + phase * 1.37) % period) + period) % period;

  const blinkAmt =
    !staticMode && bl > 4.08 && bl < 4.26 ? Math.sin(((bl - 4.08) / 0.18) * Math.PI) : 0;

  // Clean 2-stop directional gradient
  const rad = (col.angle * Math.PI) / 180;
  const x1 = (50 - Math.cos(rad) * 50).toFixed(0) + "%";
  const y1 = (50 - Math.sin(rad) * 50).toFixed(0) + "%";
  const x2 = (50 + Math.cos(rad) * 50).toFixed(0) + "%";
  const y2 = (50 + Math.sin(rad) * 50).toFixed(0) + "%";

  // Clean mustache fix (avoid stray path)
  const extraSvg =
    spec.extra === "mustache"
      ? `<path d="M 50,${silhouette.extraY - 1} Q 43,${silhouette.extraY - 5} 35,${silhouette.extraY + 2} Q 42,${silhouette.extraY + 5} 50,${silhouette.extraY + 2} Q 58,${silhouette.extraY + 5} 65,${silhouette.extraY + 2} Q 57,${silhouette.extraY - 5} 50,${silhouette.extraY - 1} Z" fill="#18181B"/>`
      : renderExtras(spec.extra, silhouette);

  return `
  <svg viewBox="0 0 100 100" width="${size}" height="${size}" style="overflow:visible;display:block">
    <defs>
      <linearGradient id="${id}-g" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">
        <stop offset="0%" stop-color="${col.c1}"/>
        <stop offset="100%" stop-color="${col.c2}"/>
      </linearGradient>
      <clipPath id="${id}-c">
        <path d="${path}"/>
      </clipPath>
    </defs>
    <g transform="translate(50,86) scale(${sx.toFixed(3)},${sy.toFixed(3)}) translate(-50,${(-86 + bobY).toFixed(2)})">
      <path d="${path}" fill="url(#${id}-g)"/>
      <g clip-path="url(#${id}-c)">
        ${renderSkinOverlay(skinKey, t + phase, id)}
      </g>
      ${spec.extra === "headphones" || spec.extra === "blush" ? extraSvg : ""}
      ${renderEyes(spec.eyes || "pills", silhouette.eyeY, gazeX, gazeY, blinkAmt)}
      ${renderGlasses(spec.glasses, silhouette.eyeY, gazeX)}
      ${spec.extra && spec.extra !== "headphones" && spec.extra !== "blush" ? extraSvg : ""}
      ${renderHat(spec.hat, silhouette.hatY, t + phase, staticMode)}
    </g>
  </svg>`;
}
