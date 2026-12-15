import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type CharacterId = "minh" | "khang" | "long";

export interface SaigonCharacterProfile {
  id: CharacterId;
  name: string;
  fullName: string;
  title: string;
  district: string;
  accentHex: string;
  portraitUrl: string;
  skinHex: string;
  skinShadowHex: string;
  hairHex: number;
  hairStyle: "executive" | "fade" | "messy";
  jacketHex: string;
  jacketTrimHex: string;
  shirtHex: string;
  tieHex: string | null;
  pantsHex: number;
  shoesHex: number;
  hasSunglasses: boolean;
  hasStubble: boolean;
  hasChain: boolean;
  bikeHex: number;
  bikeTrimHex: number;
}

export const SAIGON_CHARACTERS: Record<CharacterId, SaigonCharacterProfile> = {
  minh: {
    id: "minh",
    name: "MINH",
    fullName: "Trần Quang Minh",
    title: "Doanh nhân Quận 1",
    district: "Bến Nghé · Bitexco",
    accentHex: "#38bdf8",
    portraitUrl: "/characters/minh.jpg",
    skinHex: "#d9a47c",
    skinShadowHex: "#ad734d",
    hairHex: 0x161412,
    hairStyle: "executive",
    jacketHex: "#1f2937",
    jacketTrimHex: "#111827",
    shirtHex: "#f1f5f9",
    tieHex: "#0f172a",
    pantsHex: 0x161e2b,
    shoesHex: 0x141414,
    hasSunglasses: true,
    hasStubble: true,
    hasChain: false,
    bikeHex: 0x1e293b,
    bikeTrimHex: 0x38bdf8,
  },
  khang: {
    id: "khang",
    name: "KHANG",
    fullName: "Nguyễn Hoàng Khang",
    title: "Tay lái đường phố",
    district: "Quận 3 · Hẻm thông",
    accentHex: "#10b981",
    portraitUrl: "/characters/khang.jpg",
    skinHex: "#dfac82",
    skinShadowHex: "#b57d55",
    hairHex: 0x12100f,
    hairStyle: "fade",
    jacketHex: "#166534",
    jacketTrimHex: "#18181b",
    shirtHex: "#f8fafc",
    tieHex: null,
    pantsHex: 0x1e293b,
    shoesHex: 0xe2e8f0,
    hasSunglasses: false,
    hasStubble: false,
    hasChain: true,
    bikeHex: 0x059669,
    bikeTrimHex: 0xfacc15,
  },
  long: {
    id: "long",
    name: "LONG",
    fullName: "Lê Văn Long",
    title: "Phong trần Sông Sài Gòn",
    district: "Bình Thạnh · Cầu Ba Son",
    accentHex: "#f59e0b",
    portraitUrl: "/characters/long.jpg",
    skinHex: "#ce966d",
    skinShadowHex: "#9b6440",
    hairHex: 0x1a1512,
    hairStyle: "messy",
    jacketHex: "#8c724c",
    jacketTrimHex: "#624e31",
    shirtHex: "#4d5d46",
    tieHex: null,
    pantsHex: 0x262626,
    shoesHex: 0x3f2818,
    hasSunglasses: false,
    hasStubble: true,
    hasChain: true,
    bikeHex: 0xb91c1c,
    bikeTrimHex: 0xf59e0b,
  },
};

export interface SaigonPlayerRig {
  root: THREE.Group;
  headlight: THREE.PointLight;
  applyProfile: (id: CharacterId) => void;
  loadCustomGlb: (url: string) => Promise<void>;
  clearCustomGlb: () => void;
  updateAnimation: (
    mode: "motorbike" | "walk",
    speedMps: number,
    steerInput: number,
    dt: number,
    timeSec: number
  ) => void;
}

/**
 * Generates an organic sculpted human cranium + jawline + cheekbones + nose + brow ridge + lips.
 * Oriented facing +Z so spherical UV u=0.25 aligns directly with the front of the face!
 */
function buildSculptedHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.118, 40, 32);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Normalized coordinates in [-1, 1]
    const nx = x / 0.118;
    const ny = y / 0.118;
    const nz = z / 0.118;

    // 1. Real adult male cranial proportions (taller oval, deeper cranium front-to-back)
    x *= 0.85;
    y *= 1.18;
    z *= 1.02;

    // 2. Sculpted masculine jawline & tapered chin (y < -0.05)
    if (ny < 0) {
      const jawT = Math.min(1, -ny);
      // Narrow cheek-to-chin smoothly
      x *= 1.0 - jawT * jawT * 0.34;
      // Forward sculpted chin prominence at bottom front
      if (nz > 0.15 && ny < -0.55) {
        const chinBell = Math.exp(-Math.pow(nx / 0.38, 2)) * Math.exp(-Math.pow((ny + 0.82) / 0.25, 2));
        z += chinBell * 0.017;
      }
      // Subtle jaw corner (gonion)
      const jawCorner = Math.exp(-Math.pow((Math.abs(nx) - 0.72) / 0.22, 2)) * Math.exp(-Math.pow((ny + 0.45) / 0.22, 2));
      x += Math.sign(nx) * jawCorner * 0.008;
    }

    // 3. Back of skull (occipital curve)
    if (nz < -0.2 && ny > -0.25) {
      const occ = Math.exp(-Math.pow((ny - 0.15) / 0.55, 2)) * Math.max(0, -nz - 0.2);
      z -= occ * 0.018;
    }

    // 4. Front facial anatomy (nz > 0.25)
    if (nz > 0.25) {
      // Subtle brow ridge
      const brow = Math.exp(-Math.pow((ny - 0.24) / 0.12, 2)) * Math.exp(-Math.pow(nx / 0.62, 2));
      z += brow * 0.009;

      // Subtle recessed eye sockets
      const eyeSocketL =
        Math.exp(-Math.pow((nx + 0.32) / 0.18, 2)) * Math.exp(-Math.pow((ny - 0.07) / 0.12, 2));
      const eyeSocketR =
        Math.exp(-Math.pow((nx - 0.32) / 0.18, 2)) * Math.exp(-Math.pow((ny - 0.07) / 0.12, 2));
      z -= (eyeSocketL + eyeSocketR) * 0.011;

      // Zygomatic cheekbones
      const cheekL =
        Math.exp(-Math.pow((nx + 0.52) / 0.24, 2)) * Math.exp(-Math.pow((ny + 0.1) / 0.18, 2));
      const cheekR =
        Math.exp(-Math.pow((nx - 0.52) / 0.24, 2)) * Math.exp(-Math.pow((ny + 0.1) / 0.18, 2));
      z += (cheekL + cheekR) * 0.009;
      x += (cheekR - cheekL) * 0.006;

      // Sculpted straight Vietnamese nasal bridge + rounded nose tip + subtle nostrils
      const noseBridge =
        Math.exp(-Math.pow(nx / 0.11, 2)) *
        Math.exp(-Math.pow((ny + 0.06) / 0.22, 2)) *
        (ny > -0.26 && ny < 0.18 ? 1 : 0.2);
      const noseTip =
        Math.exp(-Math.pow(nx / 0.13, 2)) * Math.exp(-Math.pow((ny + 0.2) / 0.09, 2));
      const nostrils =
        Math.exp(-Math.pow((Math.abs(nx) - 0.13) / 0.06, 2)) *
        Math.exp(-Math.pow((ny + 0.23) / 0.06, 2));
      z += noseBridge * 0.018 + noseTip * 0.019 + nostrils * 0.008;

      // Sculpted upper & lower lips
      const upperLip =
        Math.exp(-Math.pow(nx / 0.22, 2)) * Math.exp(-Math.pow((ny + 0.39) / 0.055, 2));
      const lowerLip =
        Math.exp(-Math.pow(nx / 0.2, 2)) * Math.exp(-Math.pow((ny + 0.47) / 0.055, 2));
      const lipPart =
        Math.exp(-Math.pow(nx / 0.22, 2)) * Math.exp(-Math.pow((ny + 0.43) / 0.022, 2));
      z += upperLip * 0.011 + lowerLip * 0.01 - lipPart * 0.005;
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a 512x512 painted realistic PBR facial texture mapped to Three.js SphereGeometry UVs.
 * Note: On SphereGeometry, +Z faces u = 0.25 (x = 128 in 512px texture).
 */
function buildHumanFaceTexture(p: SaigonCharacterProfile): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  // Base warm natural Vietnamese skin tone
  ctx.fillStyle = p.skinHex;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical skin lighting / subsurface warmth gradient
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0, "rgba(255, 240, 224, 0.14)");
  baseGrad.addColorStop(0.55, "rgba(255, 215, 195, 0.05)");
  baseGrad.addColorStop(1, "rgba(75, 42, 24, 0.26)");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // +Z front face center in SphereGeometry UV is u = 0.25 -> cx = 256
  const cx = w * 0.25;
  const cy = h * 0.5;

  // Natural rosy cheek warmth & forehead highlight
  const drawRadial = (x: number, y: number, r: number, color: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };

  drawRadial(cx, cy - 62, 60, "rgba(255, 236, 218, 0.22)"); // Forehead highlight
  drawRadial(cx - 60, cy + 20, 42, "rgba(205, 108, 92, 0.14)"); // Left cheek flush
  drawRadial(cx + 60, cy + 20, 42, "rgba(205, 108, 92, 0.14)"); // Right cheek flush
  drawRadial(cx, cy + 32, 24, "rgba(255, 234, 214, 0.18)"); // Nose tip highlight
  drawRadial(cx, cy + 48, 24, "rgba(92, 52, 32, 0.2)"); // Under-nose shadow

  // Subtle realistic orbital shadow around eyes (aligned to nx = ±0.32 -> ±48px)
  drawRadial(cx - 48, cy - 12, 28, "rgba(85, 48, 30, 0.24)");
  drawRadial(cx + 48, cy - 12, 28, "rgba(85, 48, 30, 0.24)");

  // Natural beard stubble / masculine jaw shadow for Minh & Long
  if (p.hasStubble) {
    const beardGrad = ctx.createRadialGradient(cx, cy + 106, 20, cx, cy + 94, 118);
    beardGrad.addColorStop(0, "rgba(32, 24, 18, 0.42)");
    beardGrad.addColorStop(0.7, "rgba(42, 32, 24, 0.24)");
    beardGrad.addColorStop(1, "rgba(42, 32, 24, 0)");
    ctx.fillStyle = beardGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 98, 104, 72, 0, 0, Math.PI * 2);
    ctx.fill();

    // Fine realistic stubble pores
    ctx.fillStyle = "rgba(24, 18, 14, 0.24)";
    let seed = p.id === "minh" ? 77 : 199;
    for (let s = 0; s < 550; s++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const sx = cx + ((seed / 0xffffffff) - 0.5) * 165;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const sy = cy + 56 + (seed / 0xffffffff) * 95;
      const dx = (sx - cx) / 90;
      const dy = (sy - (cy + 98)) / 56;
      if (dx * dx + dy * dy < 1) {
        ctx.fillRect(sx, sy, 1.8, 1.8);
      }
    }
  }

  // Sculpted natural Vietnamese almond eyes (left & right)
  const drawRealisticEye = (ex: number, ey: number, side: -1 | 1) => {
    // Upper eyelid crease
    ctx.strokeStyle = "rgba(75, 42, 24, 0.45)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(ex - 20, ey - 5);
    ctx.quadraticCurveTo(ex, ey - 16, ex + 20, ey - 4);
    ctx.stroke();

    // Soft off-white sclera (realistic almond shape, never cartoon bright white!)
    ctx.fillStyle = "#ece7e1";
    ctx.beginPath();
    ctx.moveTo(ex - 18, ey + 1);
    ctx.quadraticCurveTo(ex, ey - 11, ex + 18, ey + 1);
    ctx.quadraticCurveTo(ex, ey + 9, ex - 18, ey + 1);
    ctx.closePath();
    ctx.fill();

    // Rich dark brown Vietnamese iris
    ctx.fillStyle = "#2b1b12";
    ctx.beginPath();
    ctx.arc(ex, ey, 7.6, 0, Math.PI * 2);
    ctx.fill();

    // Deep pupil
    ctx.fillStyle = "#080605";
    ctx.beginPath();
    ctx.arc(ex, ey, 4.0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp specular corneal catchlight
    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
    ctx.beginPath();
    ctx.arc(ex - 2.4, ey - 2.4, 2.0, 0, Math.PI * 2);
    ctx.fill();

    // Upper lash line
    ctx.strokeStyle = "#16110e";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(ex - 19, ey + 1);
    ctx.quadraticCurveTo(ex, ey - 12, ex + 19, ey + 1);
    ctx.stroke();

    // Natural feathered eyebrows
    ctx.fillStyle = "#191411";
    ctx.beginPath();
    ctx.moveTo(ex - 22 * side, ey - 22);
    ctx.quadraticCurveTo(ex, ey - 31, ex + 24 * side, ey - 19);
    ctx.quadraticCurveTo(ex, ey - 22, ex - 22 * side, ey - 14);
    ctx.closePath();
    ctx.fill();
  };

  drawRealisticEye(cx - 48, cy - 12, -1);
  drawRealisticEye(cx + 48, cy - 12, 1);

  // Subtle nostrils aligned to sculpted nose (ny = -0.23 -> cy + 42)
  ctx.fillStyle = "rgba(65, 34, 20, 0.55)";
  ctx.beginPath();
  ctx.ellipse(cx - 11, cy + 42, 5.5, 3.2, 0.2, 0, Math.PI * 2);
  ctx.ellipse(cx + 11, cy + 42, 5.5, 3.2, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // Realistic lips aligned to sculpted mouth (ny = -0.43 -> cy + 73)
  ctx.fillStyle = "rgba(156, 86, 74, 0.72)";
  ctx.beginPath();
  ctx.moveTo(cx - 30, cy + 73);
  ctx.quadraticCurveTo(cx - 9, cy + 65, cx, cy + 68);
  ctx.quadraticCurveTo(cx + 9, cy + 65, cx + 30, cy + 73);
  ctx.quadraticCurveTo(cx, cy + 85, cx - 30, cy + 73);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(72, 34, 26, 0.72)";
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(cx - 29, cy + 73);
  ctx.quadraticCurveTo(cx, cy + 76, cx + 29, cy + 73);
  ctx.stroke();

  // Subtle lower lip catchlight
  ctx.fillStyle = "rgba(255, 224, 210, 0.25)";
  ctx.beginPath();
  ctx.ellipse(cx, cy + 78, 14, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Back & top hairline fade so hair blends naturally into scalp
  ctx.fillStyle = "rgba(22, 18, 16, 0.88)";
  ctx.fillRect(0, 0, w, 128);
  const sideFade = ctx.createLinearGradient(0, 120, 0, 280);
  sideFade.addColorStop(0, "rgba(22, 18, 16, 0.85)");
  sideFade.addColorStop(1, "rgba(22, 18, 16, 0)");
  ctx.fillStyle = sideFade;
  ctx.fillRect(w * 0.45, 118, w * 0.55, 170);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates an anatomical V-taper human male torso (pectorals, ribcage, tapered waist, spine curve).
 */
function buildAnatomicalTorsoGeometry(): THREE.BufferGeometry {
  // Lathe profile from pelvis top (y=0) to collarbone/neck base (y=0.56)
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.165, 0.03),
    new THREE.Vector2(0.162, 0.1), // Waist
    new THREE.Vector2(0.175, 0.2), // Lower ribs
    new THREE.Vector2(0.205, 0.34), // Chest / lats
    new THREE.Vector2(0.222, 0.46), // Upper chest / broad shoulders
    new THREE.Vector2(0.185, 0.535), // Trapezius slope
    new THREE.Vector2(0.085, 0.565), // Neck base
    new THREE.Vector2(0.01, 0.57),
  ];
  // phiStart = -PI puts seam cleanly on center back (-Z) and u = 0.5 directly on front chest (+Z)!
  const geo = new THREE.LatheGeometry(pts, 32, -Math.PI, Math.PI * 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    // Human torso is wider left-right (X) and shallower front-back (Z)
    x *= 1.08;
    z *= 0.64;

    // Subtle masculine pectoral fullness on front (+Z) and lumbar arch on back (-Z)
    if (z > 0 && y > 0.28 && y < 0.5) {
      const pec = Math.exp(-Math.pow((y - 0.39) / 0.11, 2));
      z += pec * 0.024;
    }
    if (z < 0 && y > 0.08 && y < 0.32) {
      const lumbar = Math.exp(-Math.pow((y - 0.17) / 0.11, 2));
      z += lumbar * 0.016; // Natural slight inward lower-back curve
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates tailored high-res PBR clothing texture (suit lapels/shirt/tie, bomber jacket, or khaki field jacket).
 * Mapped onto LatheGeometry where +Z front is at u = 0.25!
 */
function buildOutfitTexture(p: SaigonCharacterProfile): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  // Base jacket color
  ctx.fillStyle = p.jacketHex;
  ctx.fillRect(0, 0, w, h);

  // Realistic woven fabric grain & subtle torso shading
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "rgba(255,255,255,0.08)");
  shade.addColorStop(0.65, "rgba(0,0,0,0)");
  shade.addColorStop(1, "rgba(0,0,0,0.28)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical cloth weave lines
  ctx.fillStyle = "rgba(255,255,255,0.025)";
  for (let x = 0; x < w; x += 6) {
    ctx.fillRect(x, 0, 2, h);
  }

  // Front center of LatheGeometry (phiStart = -PI) is at u = 0.5 -> cx = w * 0.5!
  const cx = w * 0.5;

  // Inner shirt opening (V-neck for Minh suit, open zip front for Khang & Long)
  ctx.fillStyle = p.shirtHex;
  if (p.id === "minh") {
    // Crisp suit V-opening showing white dress shirt
    ctx.beginPath();
    ctx.moveTo(cx - 56, 0);
    ctx.lineTo(cx + 56, 0);
    ctx.lineTo(cx + 14, 290);
    ctx.lineTo(cx - 14, 290);
    ctx.closePath();
    ctx.fill();

    // Tailored dark suit lapels with crisp highlight edge
    ctx.fillStyle = p.jacketTrimHex;
    ctx.beginPath();
    ctx.moveTo(cx - 56, 0);
    ctx.lineTo(cx - 98, 42);
    ctx.lineTo(cx - 72, 130);
    ctx.lineTo(cx - 14, 290);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + 56, 0);
    ctx.lineTo(cx + 98, 42);
    ctx.lineTo(cx + 72, 130);
    ctx.lineTo(cx + 14, 290);
    ctx.closePath();
    ctx.fill();

    // Silk necktie with knot & shadow
    if (p.tieHex) {
      ctx.fillStyle = p.tieHex;
      ctx.beginPath();
      ctx.moveTo(cx - 14, 18);
      ctx.lineTo(cx + 14, 18);
      ctx.lineTo(cx + 10, 56);
      ctx.lineTo(cx + 18, 250);
      ctx.lineTo(cx, 286);
      ctx.lineTo(cx - 18, 250);
      ctx.lineTo(cx - 10, 56);
      ctx.closePath();
      ctx.fill();
    }

    // Suit buttons & crisp white pocket square
    ctx.fillStyle = "#090d16";
    ctx.beginPath();
    ctx.arc(cx, 330, 8, 0, Math.PI * 2);
    ctx.arc(cx, 410, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(cx + 58, 175, 42, 12);
  } else if (p.id === "khang") {
    // Open green bomber jacket over crisp white tee
    ctx.fillRect(cx - 54, 0, 108, h);

    // Metallic silver zipper edges
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(cx - 58, 0, 6, h);
    ctx.fillRect(cx + 52, 0, 6, h);

    // Ribbed dark bomber hem & collar band
    ctx.fillStyle = p.jacketTrimHex;
    ctx.fillRect(0, h - 54, w, 54);
    ctx.fillRect(0, 0, w, 34);
    ctx.fillStyle = p.shirtHex;
    ctx.fillRect(cx - 48, 0, 96, 36);

    // Subtle silver chain necklace across white tee
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx, 24, 34, 0.25, Math.PI - 0.25);
    ctx.stroke();

    // Diagonal bomber pockets
    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx - 95, 290);
    ctx.lineTo(cx - 125, 395);
    ctx.moveTo(cx + 95, 290);
    ctx.lineTo(cx + 125, 395);
    ctx.stroke();
  } else {
    // Long: Rugged open khaki utility field jacket over olive crew tee
    ctx.fillRect(cx - 52, 0, 104, h);

    // Button placket & rugged seam stitching
    ctx.fillStyle = p.jacketTrimHex;
    ctx.fillRect(cx - 64, 0, 14, h);
    ctx.fillRect(cx + 50, 0, 14, h);

    // Two buttoned chest utility pockets
    const drawPocket = (px: number, py: number) => {
      ctx.fillStyle = "rgba(0,0,0,0.16)";
      ctx.fillRect(px - 34, py, 68, 84);
      ctx.strokeStyle = p.jacketTrimHex;
      ctx.lineWidth = 4;
      ctx.strokeRect(px - 34, py, 68, 84);
      // Pocket flap
      ctx.fillStyle = p.jacketTrimHex;
      ctx.fillRect(px - 36, py, 72, 24);
      ctx.fillStyle = "#1c1917";
      ctx.beginPath();
      ctx.arc(px, py + 14, 5, 0, Math.PI * 2);
      ctx.fill();
    };
    drawPocket(cx - 102, 160);
    drawPocket(cx + 102, 160);
  }

  // Back center seam lines (at u = 0 / 1)
  ctx.fillStyle = "rgba(0,0,0,0.2)";
  ctx.fillRect(0, 0, 3, h);
  ctx.fillRect(w - 3, 0, 3, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates an organic tapered anatomical limb segment (bicep, forearm, thigh, or calf).
 */
function buildTaperedLimbGeometry(
  topRadius: number,
  midRadius: number,
  botRadius: number,
  length: number
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.004, -length),
    new THREE.Vector2(botRadius, -length + 0.015),
    new THREE.Vector2(botRadius * 1.06, -length * 0.72),
    new THREE.Vector2(midRadius, -length * 0.42),
    new THREE.Vector2(topRadius * 1.03, -length * 0.14),
    new THREE.Vector2(topRadius, -0.015),
    new THREE.Vector2(0.004, 0),
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a realistic anatomical sculpted hand (palm + thumb + curved fingers).
 */
function buildSculptedHand(skinMat: THREE.Material): THREE.Group {
  const hand = new THREE.Group();
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 12), skinMat);
  palm.scale.set(0.85, 1.15, 0.55);
  palm.position.y = -0.03;
  hand.add(palm);

  const fingers = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.055, 6, 12), skinMat);
  fingers.scale.set(1.18, 1.0, 0.58);
  fingers.position.set(0, -0.082, 0.006);
  fingers.rotation.x = 0.12;
  hand.add(fingers);

  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.032, 6, 8), skinMat);
  thumb.position.set(0.034, -0.042, 0.022);
  thumb.rotation.set(0.35, 0, -0.45);
  hand.add(thumb);
  return hand;
}

/**
 * Builds a realistic sculpted shoe / sneaker (curved upper, rounded toe box, sole, heel).
 */
function buildSculptedShoe(shoesMat: THREE.Material, soleMat: THREE.Material): THREE.Group {
  const shoe = new THREE.Group();

  const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.155, 8, 14), soleMat);
  sole.rotation.x = Math.PI / 2;
  sole.scale.set(1.02, 1.0, 0.42);
  sole.position.set(0, -0.022, 0.045);
  shoe.add(sole);

  const upper = new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 12), shoesMat);
  upper.scale.set(0.84, 0.72, 1.88);
  upper.position.set(0, 0.005, 0.042);
  upper.castShadow = true;
  shoe.add(upper);

  const ankleCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.054, 0.06, 14), shoesMat);
  ankleCollar.position.set(0, 0.038, -0.018);
  shoe.add(ankleCollar);

  return shoe;
}

/**
 * Builds 3 distinct organic sculpted hairstyles (Minh slicked-back, Khang high-fade, Long wind-swept).
 */
function buildHairStyleGroups(hairMat: THREE.Material) {
  // 1. Minh: Slicked-back executive side part
  const executive = new THREE.Group();
  const execCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.115, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  execCap.scale.set(0.89, 1.15, 1.08);
  execCap.position.set(0, 0.015, -0.008);
  const execWave = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.11, 8, 14), hairMat);
  execWave.rotation.set(0.28, 0.18, Math.PI / 2);
  execWave.position.set(0.012, 0.115, 0.038);
  const execBack = new THREE.Mesh(new THREE.SphereGeometry(0.104, 18, 14), hairMat);
  execBack.scale.set(0.86, 0.92, 0.72);
  execBack.position.set(0, 0.02, -0.058);
  executive.add(execCap, execWave, execBack);

  // 2. Khang: Modern high-fade textured Saigon undercut
  const fade = new THREE.Group();
  const fadeTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.112, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.44),
    hairMat
  );
  fadeTop.scale.set(0.88, 1.24, 1.12);
  fadeTop.position.set(0, 0.025, 0.004);
  const quiff = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 12), hairMat);
  quiff.scale.set(1.38, 0.68, 1.15);
  quiff.position.set(0, 0.125, 0.056);
  quiff.rotation.x = -0.25;
  fade.add(fadeTop, quiff);

  // 3. Long: Rugged wind-swept mid-length hair
  const messy = new THREE.Group();
  const messyCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.118, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.62),
    hairMat
  );
  messyCrown.scale.set(0.92, 1.18, 1.12);
  messyCrown.position.set(0, 0.014, -0.01);
  const messyNape = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.075, 8, 14), hairMat);
  messyNape.scale.set(1.06, 1.0, 0.62);
  messyNape.position.set(0, -0.01, -0.072);
  const fringeL = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.06, 6, 10), hairMat);
  fringeL.position.set(-0.048, 0.095, 0.074);
  fringeL.rotation.set(0.4, 0, 0.45);
  const fringeR = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.06, 6, 10), hairMat);
  fringeR.position.set(0.052, 0.1, 0.07);
  fringeR.rotation.set(0.4, 0, -0.35);
  messy.add(messyCrown, messyNape, fringeL, fringeR);

  return { executive, fade, messy };
}

/**
 * Constructs an anatomical organic 3D human character (Minh / Khang / Long) + detailed Saigon motorbike (`NV-59D`),
 * plus live `GLTFLoader` + `AnimationMixer` support for custom realistic `.glb` character models!
 */
export function createSaigonPlayerRig(initialId: CharacterId = "minh"): SaigonPlayerRig {
  const root = new THREE.Group();

  // Pre-bake high-res 512p/1024p PBR face & outfit textures for instant zero-hitch switching!
  const faceTextures: Record<CharacterId, THREE.CanvasTexture> = {
    minh: buildHumanFaceTexture(SAIGON_CHARACTERS.minh),
    khang: buildHumanFaceTexture(SAIGON_CHARACTERS.khang),
    long: buildHumanFaceTexture(SAIGON_CHARACTERS.long),
  };
  const outfitTextures: Record<CharacterId, THREE.CanvasTexture> = {
    minh: buildOutfitTexture(SAIGON_CHARACTERS.minh),
    khang: buildOutfitTexture(SAIGON_CHARACTERS.khang),
    long: buildOutfitTexture(SAIGON_CHARACTERS.long),
  };

  // Shared PBR materials
  const skinMat = new THREE.MeshStandardMaterial({ roughness: 0.58, metalness: 0.02 });
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTextures[initialId],
    roughness: 0.52,
    metalness: 0.02,
  });
  const torsoMat = new THREE.MeshStandardMaterial({
    map: outfitTextures[initialId],
    roughness: 0.72,
    metalness: 0.05,
  });
  const sleeveMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.06 });
  const hairMat = new THREE.MeshStandardMaterial({ roughness: 0.68, metalness: 0.12 });
  const pantsMat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.04 });
  const shoesMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.12 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
  const bikeBodyMat = new THREE.MeshStandardMaterial({ roughness: 0.24, metalness: 0.52 });
  const bikeTrimMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.4 });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    roughness: 0.18,
    metalness: 0.9,
  });
  const goldFrameMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.25,
    metalness: 0.88,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.92 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.72 });
  const glassShadeMat = new THREE.MeshStandardMaterial({
    color: 0x090e1a,
    roughness: 0.08,
    metalness: 0.92,
  });

  // =========================================================================
  // 1. ANATOMICAL ORGANIC 3D HUMAN (1.78m realistic proportions, smooth sculpted mesh)
  // =========================================================================
  const characterRoot = new THREE.Group();
  const proceduralBody = new THREE.Group();
  characterRoot.add(proceduralBody);

  // Optional custom .glb character slot (loaded via GLTFLoader + AnimationMixer!)
  const customGlbSlot = new THREE.Group();
  customGlbSlot.visible = false;
  characterRoot.add(customGlbSlot);
  let glbMixer: THREE.AnimationMixer | null = null;
  let glbActions: {
    idle?: THREE.AnimationAction;
    walk?: THREE.AnimationAction;
    run?: THREE.AnimationAction;
  } = {};
  let glbActiveAction: THREE.AnimationAction | null = null;

  const hips = new THREE.Group();
  hips.position.set(0, 0.96, 0);
  proceduralBody.add(hips);

  // Anatomical rounded pelvis + leather belt & metallic buckle
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.165, 22, 16), pantsMat);
  pelvis.scale.set(1.08, 0.68, 0.76);
  pelvis.position.set(0, -0.02, 0);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.024, 10, 26), leatherMat);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.12, 0.72, 1);
  belt.position.set(0, 0.045, 0);
  hips.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.044, 0.022), chromeMat);
  buckle.position.set(0, 0.045, 0.125);
  hips.add(buckle);

  // Anatomical V-taper sculpted torso
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.03, 0);
  hips.add(torsoPivot);

  const torsoMesh = new THREE.Mesh(buildAnatomicalTorsoGeometry(), torsoMat);
  torsoMesh.castShadow = true;
  torsoPivot.add(torsoMesh);

  // Sculpted 3D jacket collar wrapping smoothly around the neck base
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.086, 0.024, 10, 22, Math.PI * 1.45),
    sleeveMat
  );
  collar.rotation.set(Math.PI / 2 + 0.16, 0, Math.PI * 0.78);
  collar.position.set(0, 0.545, -0.008);
  torsoPivot.add(collar);

  // Smooth anatomical Neck + Sculpted Craniofacial Head + Ears + Hairstyles + Aviators + Helmet
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.555, 0.005);
  torsoPivot.add(headPivot);

  const neckGeo = new THREE.CylinderGeometry(0.054, 0.068, 0.125, 18);
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.set(0, 0.045, -0.006);
  neck.castShadow = true;
  headPivot.add(neck);

  const headMesh = new THREE.Mesh(buildSculptedHeadGeometry(), faceMat);
  headMesh.position.set(0, 0.205, 0.012);
  headMesh.castShadow = true;
  headPivot.add(headMesh);

  // Sculpted anatomical ears on left & right temples
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.009, 8, 14), skinMat);
    ear.scale.set(0.62, 1.32, 0.7);
    ear.rotation.y = side * 1.28;
    ear.position.set(side * 0.098, 0.2, -0.004);
    headPivot.add(ear);
  }

  // 3 distinct organic sculpted hair groups
  const hairContainer = new THREE.Group();
  hairContainer.position.set(0, 0.205, 0.012);
  const hairGroups = buildHairStyleGroups(hairMat);
  hairContainer.add(hairGroups.executive, hairGroups.fade, hairGroups.messy);
  headPivot.add(hairContainer);

  // Realistic Curved Aviator Sunglasses (Minh)
  const sunglassesGroup = new THREE.Group();
  sunglassesGroup.position.set(0, 0.214, 0.12);
  for (const side of [-1, 1]) {
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.036, 16, 12), glassShadeMat);
    lens.scale.set(1.12, 0.88, 0.26);
    lens.position.set(side * 0.044, -0.004, 0.004);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.0032, 8, 20), goldFrameMat);
    rim.scale.set(1.12, 0.88, 1);
    rim.position.set(side * 0.044, -0.004, 0.008);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.125, 6), goldFrameMat);
    arm.rotation.x = Math.PI / 2;
    arm.position.set(side * 0.088, 0.004, -0.056);
    sunglassesGroup.add(lens, rim, arm);
  }
  const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.055, 6), goldFrameMat);
  topBar.rotation.z = Math.PI / 2;
  topBar.position.set(0, 0.022, 0.01);
  const noseBridge = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0026, 0.0026, 0.026, 6),
    goldFrameMat
  );
  noseBridge.rotation.z = Math.PI / 2;
  noseBridge.position.set(0, 0.004, 0.01);
  sunglassesGroup.add(topBar, noseBridge);
  headPivot.add(sunglassesGroup);

  // Mandatory Vietnamese 3/4 Safety Helmet (Luật TTATGTĐB 2024 — auto-worn on motorbike!)
  const helmetGroup = new THREE.Group();
  helmetGroup.position.set(0, 0.215, 0.01);
  const helmetShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.158, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.66),
    bikeBodyMat
  );
  helmetShell.scale.set(0.95, 1.04, 1.06);
  helmetShell.castShadow = true;
  const helmetVisor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.154, 0.156, 0.088, 20, 1, true, -Math.PI * 0.34, Math.PI * 0.68),
    glassShadeMat
  );
  helmetVisor.position.set(0, -0.01, 0.014);
  const helmetTrim = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.014, 8, 24), leatherMat);
  helmetTrim.rotation.x = Math.PI / 2;
  helmetTrim.scale.set(0.95, 1.05, 1);
  helmetTrim.position.set(0, -0.072, 0);
  helmetGroup.add(helmetShell, helmetVisor, helmetTrim);
  helmetGroup.visible = false;
  headPivot.add(helmetGroup);

  // Articulated Anatomical Left & Right Arms (Deltoid cap -> Bicep -> Elbow -> Forearm -> Sculpted Hand)
  const upperArmGeo = buildTaperedLimbGeometry(0.062, 0.056, 0.048, 0.295);
  const forearmGeo = buildTaperedLimbGeometry(0.048, 0.045, 0.036, 0.27);
  const makeArm = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.24, 0.47, 0);

    // Rounded anatomical shoulder deltoid cap
    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 14), sleeveMat);
    deltoid.scale.set(1.05, 1.1, 0.96);
    deltoid.castShadow = true;
    pivot.add(deltoid);

    const upper = new THREE.Mesh(upperArmGeo, sleeveMat);
    upper.castShadow = true;
    pivot.add(upper);

    const forearmPivot = new THREE.Group();
    forearmPivot.position.y = -0.295;

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), sleeveMat);
    forearmPivot.add(elbow);

    const forearm = new THREE.Mesh(forearmGeo, sleeveMat);
    forearm.castShadow = true;
    forearmPivot.add(forearm);

    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.029, 0.035, 12), skinMat);
    wrist.position.y = -0.275;
    forearmPivot.add(wrist);

    const hand = buildSculptedHand(skinMat);
    hand.position.y = -0.285;
    if (side === -1) hand.scale.x = -1; // Mirror thumb accurately for left vs right hand!
    forearmPivot.add(hand);

    pivot.add(forearmPivot);
    torsoPivot.add(pivot);
    return { pivot, forearmPivot };
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Articulated Anatomical Left & Right Legs (Hip cap -> Thigh -> Knee -> Calf -> Sculpted Shoe)
  const thighGeo = buildTaperedLimbGeometry(0.088, 0.078, 0.062, 0.435);
  const calfGeo = buildTaperedLimbGeometry(0.062, 0.056, 0.046, 0.43);
  const makeLeg = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.105, -0.05, 0);

    const hipJoint = new THREE.Mesh(new THREE.SphereGeometry(0.088, 16, 14), pantsMat);
    pivot.add(hipJoint);

    const thigh = new THREE.Mesh(thighGeo, pantsMat);
    thigh.castShadow = true;
    pivot.add(thigh);

    const kneePivot = new THREE.Group();
    kneePivot.position.y = -0.435;

    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 12), pantsMat);
    kneePivot.add(kneeCap);

    const shin = new THREE.Mesh(calfGeo, pantsMat);
    shin.castShadow = true;
    kneePivot.add(shin);

    const shoe = buildSculptedShoe(shoesMat, soleMat);
    shoe.position.set(0, -0.445, 0.012);
    kneePivot.add(shoe);

    pivot.add(kneePivot);
    hips.add(pivot);
    return { pivot, kneePivot };
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  root.add(characterRoot);

  // =========================================================================
  // 2. DETAILED 3D SAIGON MOTORBIKE (SH / Exciter Sport Silhouette + NV-59D)
  // =========================================================================
  const bikeRoot = new THREE.Group();

  const makeWheel = () => {
    const wheel = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.095, 10, 20), tireMat);
    tire.rotation.y = Math.PI / 2;
    tire.castShadow = true;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.025, 8, 16), chromeMat);
    rim.rotation.y = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 10), chromeMat);
    hub.rotation.z = Math.PI / 2;
    wheel.add(tire, rim, hub);
    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.46, 0.03), chromeMat);
      spoke.rotation.x = (s * Math.PI) / 5;
      wheel.add(spoke);
    }
    return wheel;
  };

  const rearWheel = makeWheel();
  rearWheel.position.set(0, 0.34, -0.78);
  bikeRoot.add(rearWheel);

  const steerPivot = new THREE.Group();
  steerPivot.position.set(0, 0.72, 0.62);
  bikeRoot.add(steerPivot);

  const frontWheel = makeWheel();
  frontWheel.position.set(0, -0.38, 0.18);
  steerPivot.add(frontWheel);

  for (const side of [-1, 1]) {
    const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.022, 0.65, 8), chromeMat);
    fork.position.set(side * 0.13, -0.1, 0.11);
    fork.rotation.x = -0.3;
    steerPivot.add(fork);
  }

  const frontFairing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.34), bikeBodyMat);
  frontFairing.position.set(0, 0.14, 0.14);
  frontFairing.rotation.x = -0.25;
  frontFairing.castShadow = true;
  steerPivot.add(frontFairing);

  const windscreen = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, 0.04), glassShadeMat);
  windscreen.position.set(0, 0.44, 0.08);
  windscreen.rotation.x = -0.45;
  steerPivot.add(windscreen);

  const headlightBulb = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.12, 0.08),
    new THREE.MeshBasicMaterial({ color: 0xfef9c3 })
  );
  headlightBulb.position.set(0, 0.15, 0.32);
  steerPivot.add(headlightBulb);

  const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.74, 8), chromeMat);
  handlebar.rotation.z = Math.PI / 2;
  handlebar.position.set(0, 0.36, -0.04);
  steerPivot.add(handlebar);

  for (const side of [-1, 1]) {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.14, 8), leatherMat);
    grip.rotation.z = Math.PI / 2;
    grip.position.set(side * 0.34, 0.36, -0.04);
    const mirrorStem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 6), chromeMat);
    mirrorStem.position.set(side * 0.26, 0.44, -0.02);
    mirrorStem.rotation.z = -side * 0.35;
    const mirrorHead = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.065, 0.03), leatherMat);
    mirrorHead.position.set(side * 0.31, 0.52, -0.02);
    steerPivot.add(grip, mirrorStem, mirrorHead);
  }

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 1.38), bikeBodyMat);
  chassis.position.set(0, 0.56, -0.08);
  chassis.castShadow = true;
  bikeRoot.add(chassis);

  const sideTrimL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 1.12), bikeTrimMat);
  sideTrimL.position.set(-0.22, 0.62, -0.15);
  const sideTrimR = sideTrimL.clone();
  sideTrimR.position.x = 0.22;
  bikeRoot.add(sideTrimL, sideTrimR);

  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.88), leatherMat);
  saddle.position.set(0, 0.79, -0.32);
  saddle.castShadow = true;
  bikeRoot.add(saddle);

  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.76, 10), chromeMat);
  exhaust.rotation.x = Math.PI / 2 + 0.14;
  exhaust.position.set(-0.26, 0.44, -0.66);
  bikeRoot.add(exhaust);

  const taillight = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.11, 0.06),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  taillight.position.set(0, 0.72, -0.88);
  bikeRoot.add(taillight);

  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.15, 0.02),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 })
  );
  plate.position.set(0, 0.55, -0.94);
  plate.rotation.x = -0.25;
  bikeRoot.add(plate);

  const headlight = new THREE.PointLight(0xfffbeb, 0, 38, 1.5);
  headlight.position.set(0, 1.1, 2.2);
  bikeRoot.add(headlight);

  root.add(bikeRoot);

  // =========================================================================
  // 3. PROFILE SWAPPER, CUSTOM .GLB LOADER & PROCEDURAL GAIT CONTROLLER
  // =========================================================================
  const applyProfile = (id: CharacterId) => {
    const p = SAIGON_CHARACTERS[id];
    skinMat.color.set(p.skinHex);
    faceMat.map = faceTextures[id];
    faceMat.needsUpdate = true;
    torsoMat.map = outfitTextures[id];
    torsoMat.needsUpdate = true;
    sleeveMat.color.set(p.jacketHex);
    hairMat.color.setHex(p.hairHex);
    pantsMat.color.setHex(p.pantsHex);
    shoesMat.color.setHex(p.shoesHex);
    bikeBodyMat.color.setHex(p.bikeHex);
    bikeTrimMat.color.setHex(p.bikeTrimHex);

    hairGroups.executive.visible = p.hairStyle === "executive";
    hairGroups.fade.visible = p.hairStyle === "fade";
    hairGroups.messy.visible = p.hairStyle === "messy";
    sunglassesGroup.visible = p.hasSunglasses;
  };
  applyProfile(initialId);

  const gltfLoader = new GLTFLoader();
  const clearCustomGlb = () => {
    while (customGlbSlot.children.length > 0) {
      customGlbSlot.remove(customGlbSlot.children[0]);
    }
    glbMixer = null;
    glbActions = {};
    glbActiveAction = null;
    customGlbSlot.visible = false;
    proceduralBody.visible = true;
  };

  const loadCustomGlb = async (url: string) => {
    const gltf = await gltfLoader.loadAsync(url);
    clearCustomGlb();

    const model = gltf.scene;
    model.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    // Auto-normalize height to realistic 1.78m adult human standing at y=0
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);
    if (size.y > 0.05) {
      const scale = 1.78 / size.y;
      model.scale.setScalar(scale);
      const scaledBox = new THREE.Box3().setFromObject(model);
      model.position.y -= scaledBox.min.y;
    }

    customGlbSlot.add(model);
    customGlbSlot.visible = true;
    proceduralBody.visible = false;

    if (gltf.animations && gltf.animations.length > 0) {
      glbMixer = new THREE.AnimationMixer(model);
      for (const clip of gltf.animations) {
        const lower = clip.name.toLowerCase();
        const act = glbMixer.clipAction(clip);
        if (lower.includes("idle") && !glbActions.idle) glbActions.idle = act;
        else if (lower.includes("walk") && !glbActions.walk) glbActions.walk = act;
        else if (lower.includes("run") && !glbActions.run) glbActions.run = act;
      }
      if (!glbActions.idle) glbActions.idle = glbMixer.clipAction(gltf.animations[0]);
      if (!glbActions.walk) glbActions.walk = glbActions.idle;
      if (!glbActions.run) glbActions.run = glbActions.walk;
      glbActiveAction = glbActions.idle;
      glbActiveAction.play();
    }
  };

  let walkPhase = 0;
  let wheelSpin = 0;

  const updateAnimation = (
    mode: "motorbike" | "walk",
    speedMps: number,
    steerInput: number,
    dt: number,
    timeSec: number
  ) => {
    if (glbMixer) {
      const absSpd = Math.abs(speedMps);
      const target =
        mode === "motorbike" || absSpd < 0.25
          ? glbActions.idle
          : absSpd > 5.0
            ? glbActions.run
            : glbActions.walk;
      if (target && target !== glbActiveAction) {
        target.reset().fadeIn(0.22).play();
        glbActiveAction?.fadeOut(0.22);
        glbActiveAction = target;
      }
      glbMixer.update(dt);
    }

    if (mode === "motorbike") {
      bikeRoot.visible = true;
      helmetGroup.visible = true;
      hairContainer.visible = false;

      wheelSpin += (speedMps * dt) / 0.34;
      frontWheel.rotation.x = wheelSpin;
      rearWheel.rotation.x = wheelSpin;

      const targetSteer = steerInput * 0.38;
      steerPivot.rotation.y += (targetSteer - steerPivot.rotation.y) * Math.min(1, dt * 10);

      characterRoot.position.set(0, 0.14, -0.34);
      hips.position.y = 0.94;
      torsoPivot.rotation.set(0.24, steerPivot.rotation.y * 0.25, 0);
      headPivot.rotation.set(-0.16, steerPivot.rotation.y * 0.45, 0);

      leftArm.pivot.rotation.set(-1.12, 0.14, 0.12);
      leftArm.forearmPivot.rotation.set(-0.22, 0, 0);
      rightArm.pivot.rotation.set(-1.12, -0.14, -0.12);
      rightArm.forearmPivot.rotation.set(-0.22, 0, 0);

      leftLeg.pivot.rotation.set(-0.85, 0, -0.26);
      leftLeg.kneePivot.rotation.set(0.95, 0, 0);
      rightLeg.pivot.rotation.set(-0.85, 0, 0.26);
      rightLeg.kneePivot.rotation.set(0.95, 0, 0);
    } else {
      bikeRoot.visible = false;
      helmetGroup.visible = false;
      hairContainer.visible = true;
      characterRoot.position.set(0, 0, 0);

      const absSpd = Math.abs(speedMps);
      if (absSpd > 0.25) {
        walkPhase += absSpd * dt * 2.55;
        const amp = Math.min(0.76, absSpd * 0.135);
        const swing = Math.sin(walkPhase) * amp;
        const bob = Math.abs(Math.cos(walkPhase)) * Math.min(0.075, absSpd * 0.014);

        hips.position.y = 0.96 + bob;
        torsoPivot.rotation.set(Math.min(0.14, absSpd * 0.025), -swing * 0.18, 0);
        headPivot.rotation.set(0, swing * 0.08, 0);

        leftLeg.pivot.rotation.set(swing, 0, 0);
        leftLeg.kneePivot.rotation.set(Math.max(0, -swing * 0.95), 0, 0);
        rightLeg.pivot.rotation.set(-swing, 0, 0);
        rightLeg.kneePivot.rotation.set(Math.max(0, swing * 0.95), 0, 0);

        leftArm.pivot.rotation.set(-swing * 0.85, 0, 0.08);
        leftArm.forearmPivot.rotation.set(-Math.abs(swing) * 0.45 - 0.14, 0, 0);
        rightArm.pivot.rotation.set(swing * 0.85, 0, -0.08);
        rightArm.forearmPivot.rotation.set(-Math.abs(swing) * 0.45 - 0.14, 0, 0);
      } else {
        // Natural relaxed idle breathing & gentle head glance
        const breath = Math.sin(timeSec * 2.0) * 0.012;
        hips.position.y = 0.96 + breath;
        torsoPivot.rotation.set(0, Math.sin(timeSec * 0.65) * 0.04, 0);
        headPivot.rotation.set(0, Math.sin(timeSec * 0.45) * 0.09, 0);

        leftLeg.pivot.rotation.set(0, 0, -0.035);
        leftLeg.kneePivot.rotation.set(0.03, 0, 0);
        rightLeg.pivot.rotation.set(0, 0, 0.035);
        rightLeg.kneePivot.rotation.set(0.03, 0, 0);

        leftArm.pivot.rotation.set(0.04, 0, 0.085);
        leftArm.forearmPivot.rotation.set(-0.14, 0, 0);
        rightArm.pivot.rotation.set(-0.03, 0, -0.085);
        rightArm.forearmPivot.rotation.set(-0.14, 0, 0);
      }
    }
  };

  return {
    root,
    headlight,
    applyProfile,
    loadCustomGlb,
    clearCustomGlb,
    updateAnimation,
  };
}
