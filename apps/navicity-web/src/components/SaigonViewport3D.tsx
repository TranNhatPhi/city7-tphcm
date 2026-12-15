"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type {
  BuildingFootprintDto,
  CameraFlyTarget,
  LayerVisibility,
  LandmarkDto,
  ParkPolygonDto,
  RoadClass,
  RoadSegmentDto,
  SaigonWebScene,
  SignalSnapshotDto,
  TreePointDto,
  VehicleAgentDto,
} from "@/types/navicity";

interface SaigonViewport3DProps {
  sceneData: SaigonWebScene | null;
  vehiclesRef: React.MutableRefObject<VehicleAgentDto[]>;
  signalsRef: React.MutableRefObject<SignalSnapshotDto[]>;
  secondsOfDayRef: React.MutableRefObject<number>;
  layers: LayerVisibility;
  flyTarget: CameraFlyTarget | null;
  onFpsSample: (fps: number) => void;
  onSelectPoint: (pt: { x: number; z: number; cx: number; cz: number }) => void;
}

const ROAD_COLORS: Record<RoadClass, number> = {
  C0Arterial: 0x3b485c,
  C1UrbanStreet: 0x4b5b72,
  C2CarAlley: 0x0ea5e9,
  C3BikeAlley: 0xf59e0b,
  C4MicroAlley: 0xa855f7,
};

/**
 * Generates procedural Saigon facade diffuse & glowing night-window emissive textures
 * on an offscreen Canvas (tiled cleanly by 3.3m floor height & 12m facade bays).
 */
function createSaigonFacadeTextures(): {
  diffuse: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
} {
  const size = 256;
  const diffCanvas = document.createElement("canvas");
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dctx = diffCanvas.getContext("2d")!;

  const emCanvas = document.createElement("canvas");
  emCanvas.width = size;
  emCanvas.height = size;
  const ectx = emCanvas.getContext("2d")!;

  // Base neutral light plaster/glass (multiplied by per-building vertexColor!)
  dctx.fillStyle = "#e5e7eb";
  dctx.fillRect(0, 0, size, size);

  ectx.fillStyle = "#000000";
  ectx.fillRect(0, 0, size, size);

  // 4 floors vertically x 4 window bays horizontally per tile (13.2m high x 12m wide)
  const rows = 4;
  const cols = 4;
  const cellH = size / rows;
  const cellW = size / cols;

  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let r = 0; r < rows; r++) {
    // Horizontal floor slab / balcony ledge shadow
    dctx.fillStyle = "rgba(30, 41, 59, 0.22)";
    dctx.fillRect(0, r * cellH, size, 6);

    for (let c = 0; c < cols; c++) {
      const wx = c * cellW + 9;
      const wy = r * cellH + 13;
      const ww = cellW - 18;
      const wh = cellH - 24;

      // Subtle dark reflective window pane in daylight
      dctx.fillStyle = "rgba(22, 34, 52, 0.56)";
      dctx.fillRect(wx, wy, ww, wh);

      // Subtle vertical mullion highlight
      dctx.fillStyle = "rgba(255, 255, 255, 0.14)";
      dctx.fillRect(wx + ww * 0.48, wy, 2, wh);

      // Night window illumination (warm Saigon residential gold + cool office cyan)
      const p = rand();
      if (p > 0.34) {
        ectx.fillStyle = p > 0.78 ? "#7dd3fc" : p > 0.52 ? "#ffd479" : "#fbbf24";
        ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }
    }
  }

  const diffuse = new THREE.CanvasTexture(diffCanvas);
  diffuse.wrapS = THREE.RepeatWrapping;
  diffuse.wrapT = THREE.RepeatWrapping;
  diffuse.colorSpace = THREE.SRGBColorSpace;
  diffuse.anisotropy = 4;

  const emissive = new THREE.CanvasTexture(emCanvas);
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.RepeatWrapping;
  emissive.colorSpace = THREE.SRGBColorSpace;

  return { diffuse, emissive };
}

/**
 * Direct ultra-fast `Float32Array` prism builder for 3,000 to 40,000+ real OSM buildings.
 * Produces TWO GPU draw calls total:
 *  - `wallsMesh`: Facade walls with true metric UVs + glowing night-window `emissiveMap`
 *  - `roofsMesh`: Distinct Saigon rooftops (`mái tôn`, `mái ngói`, concrete tower slabs)
 */
function buildFastSaigonBuildings(
  buildings: BuildingFootprintDto[],
  landmarks: LandmarkDto[],
  facadeTex: { diffuse: THREE.CanvasTexture; emissive: THREE.CanvasTexture }
): { wallsMesh: THREE.Mesh; roofsMesh: THREE.Mesh; wallMat: THREE.MeshStandardMaterial } | null {
  const heroSkip = landmarks.filter(
    (l) => l.id === "bitexco" || l.id === "landmark-81" || l.id === "ba-son-bridge"
  );

  // Dynamic growable JS arrays packed once into Float32Arrays (runs < 250ms even for 30,000 buildings)
  const wPos: number[] = [];
  const wNorm: number[] = [];
  const wUv: number[] = [];
  const wCol: number[] = [];

  const rPos: number[] = [];
  const rNorm: number[] = [];
  const rCol: number[] = [];

  const wallColor = new THREE.Color();
  const roofColor = new THREE.Color();
  const contour: THREE.Vector2[] = [];

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const ring = b.ring_xz;
    const n = ring.length;
    if (n < 3) continue;

    // Avoid colliding with custom Bitexco / Landmark 81 / Ba Son pylon silhouettes
    let skip = false;
    for (let h = 0; h < heroSkip.length; h++) {
      const hm = heroSkip[h];
      if (Math.hypot(b.centroid_xz[0] - hm.x, b.centroid_xz[1] - hm.z) < 32) {
        skip = true;
        break;
      }
    }
    if (skip) continue;

    wallColor.set(b.color_hex);
    const boost = Math.min(0.1, b.height_m * 0.001);
    wallColor.offsetHSL(0, 0, boost);

    roofColor.set(b.roof_hex || b.color_hex);

    // Ensure counter-clockwise winding in (x, -z) for consistent outward wall normals
    let signedArea = 0;
    for (let j = 0; j < n; j++) {
      const [x0, z0] = ring[j];
      const [x1, z1] = ring[(j + 1) % n];
      signedArea += x0 * -z1 - x1 * -z0;
    }
    const ccw = signedArea >= 0;

    // 1. Extrude vertical facade wall quads with metric UVs (1 tile = 12m wide x 13.2m = 4 floors)
    let perim = 0;
    const h = b.height_m;
    const vTop = h / 13.2;

    for (let j = 0; j < n; j++) {
      const i0 = ccw ? j : n - 1 - j;
      const i1 = ccw ? (j + 1) % n : (n - 1 - ((j + 1) % n));
      const [x0, z0] = ring[i0];
      const [x1, z1] = ring[i1];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.2) continue;

      // Outward normal for CCW ring in (x, -z) -> (dz, 0, -dx) normalized
      const nx = -dz / segLen;
      const nz = dx / segLen;

      const u0 = perim / 12.0;
      perim += segLen;
      const u1 = perim / 12.0;

      // Triangle 1: (x0,0,z0) -> (x1,0,z1) -> (x1,h,z1)
      // Triangle 2: (x0,0,z0) -> (x1,h,z1) -> (x0,h,z0)
      wPos.push(
        x0, 0, z0, x1, 0, z1, x1, h, z1,
        x0, 0, z0, x1, h, z1, x0, h, z0
      );
      wNorm.push(
        nx, 0, nz, nx, 0, nz, nx, 0, nz,
        nx, 0, nz, nx, 0, nz, nx, 0, nz
      );
      wUv.push(u0, 0, u1, 0, u1, vTop, u0, 0, u1, vTop, u0, vTop);
      for (let k = 0; k < 6; k++) {
        wCol.push(wallColor.r, wallColor.g, wallColor.b);
      }
    }

    // 2. Triangulate authentic rooftop cap (mái tôn / mái ngói / concrete slab)
    contour.length = 0;
    for (let j = 0; j < n; j++) {
      const idx = ccw ? j : n - 1 - j;
      contour.push(new THREE.Vector2(ring[idx][0], -ring[idx][1]));
    }
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    for (let f = 0; f < faces.length; f++) {
      const [a, bIdx, c] = faces[f];
      const pa = contour[a];
      const pb = contour[bIdx];
      const pc = contour[c];
      // Map (x, -z) back to (x, h, z) facing +Y
      rPos.push(pa.x, h, -pa.y, pb.x, h, -pb.y, pc.x, h, -pc.y);
      rNorm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      rCol.push(
        roofColor.r, roofColor.g, roofColor.b,
        roofColor.r, roofColor.g, roofColor.b,
        roofColor.r, roofColor.g, roofColor.b
      );
    }
  }

  if (wPos.length === 0) return null;

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute("position", new THREE.Float32BufferAttribute(wPos, 3));
  wallGeo.setAttribute("normal", new THREE.Float32BufferAttribute(wNorm, 3));
  wallGeo.setAttribute("uv", new THREE.Float32BufferAttribute(wUv, 2));
  wallGeo.setAttribute("color", new THREE.Float32BufferAttribute(wCol, 3));
  wallGeo.computeBoundingSphere();

  const wallMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: facadeTex.diffuse,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: facadeTex.emissive,
    emissiveIntensity: 0.0, // Driven smoothly by Rust SimClock (glows brightly at night!)
    roughness: 0.72,
    metalness: 0.18,
  });
  const wallsMesh = new THREE.Mesh(wallGeo, wallMat);
  wallsMesh.castShadow = true;
  wallsMesh.receiveShadow = true;

  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute("position", new THREE.Float32BufferAttribute(rPos, 3));
  roofGeo.setAttribute("normal", new THREE.Float32BufferAttribute(rNorm, 3));
  roofGeo.setAttribute("color", new THREE.Float32BufferAttribute(rCol, 3));
  roofGeo.computeBoundingSphere();

  const roofMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.14,
  });
  const roofsMesh = new THREE.Mesh(roofGeo, roofMat);
  roofsMesh.castShadow = true;
  roofsMesh.receiveShadow = true;

  return { wallsMesh, roofsMesh, wallMat };
}

/**
 * Direct `Float32Array` road & alley ribbon builder (1 draw call for up to 20,000 segments +
 * white dashed center lane markings on major C0/C1 boulevards!).
 */
function buildFastRoadsMesh(roads: RoadSegmentDto[]): THREE.Mesh | null {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  const stripeCol = new THREE.Color(0xe2e8f0);

  const pushQuad = (
    x0: number, z0: number, x1: number, z1: number,
    halfW: number, y: number, color: THREE.Color
  ) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.6) return;
    const px = (-dz / len) * halfW;
    const pz = (dx / len) * halfW;
    const ax = x0 - px, az = z0 - pz;
    const bx = x0 + px, bz = z0 + pz;
    const cx = x1 + px, cz = z1 + pz;
    const dx2 = x1 - px, dz2 = z1 - pz;

    pos.push(ax, y, az, bx, y, bz, cx, y, cz, ax, y, az, cx, y, cz, dx2, y, dz2);
    for (let k = 0; k < 6; k++) {
      norm.push(0, 1, 0);
      col.push(color.r, color.g, color.b);
    }
  };

  for (let i = 0; i < roads.length; i++) {
    const road = roads[i];
    const pts = road.points_xz;
    if (pts.length < 2) continue;

    const y = road.is_bridge
      ? 6.2
      : road.road_class === "C0Arterial"
        ? 0.42
        : road.road_class === "C1UrbanStreet"
          ? 0.36
          : road.road_class === "C2CarAlley"
            ? 0.31
            : 0.26;
    const halfW = Math.max(0.75, road.width_m * 0.44);
    c.setHex(ROAD_COLORS[road.road_class] ?? 0x475569);

    for (let j = 0; j < pts.length - 1; j++) {
      const [x0, z0] = pts[j];
      const [x1, z1] = pts[j + 1];
      pushQuad(x0, z0, x1, z1, halfW, y, c);

      // Subtle white center-line lane marking on C0/C1 boulevards
      if (road.road_class === "C0Arterial" || road.road_class === "C1UrbanStreet") {
        pushQuad(x0, z0, x1, z1, 0.22, y + 0.04, stripeCol);
      }
    }
  }

  if (pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** Builds all extracted OSM parks & green spaces into 1 single tropical grass mesh. */
function buildFastParksMesh(parks: ParkPolygonDto[]): THREE.Mesh | null {
  const pos: number[] = [];
  const norm: number[] = [];
  const contour: THREE.Vector2[] = [];

  for (let i = 0; i < parks.length; i++) {
    const pts = parks[i].points_xz;
    if (pts.length < 3) continue;
    contour.length = 0;
    for (let j = 0; j < pts.length; j++) {
      contour.push(new THREE.Vector2(pts[j][0], -pts[j][1]));
    }
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    for (let f = 0; f < faces.length; f++) {
      const [a, b, c] = faces[f];
      pos.push(
        contour[a].x, 0.16, -contour[a].y,
        contour[b].x, 0.16, -contour[b].y,
        contour[c].x, 0.16, -contour[c].y
      );
      norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    }
  }

  if (pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({
    color: 0x2d6a42,
    roughness: 0.94,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** Renders up to 10,000 Saigon tropical trees in 2 GPU draw calls (`trunks` + `canopies`). */
function buildInstancedTreesGroup(trees: TreePointDto[]): THREE.Group {
  const group = new THREE.Group();
  if (trees.length === 0) return group;

  const trunkMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.28, 0.42, 1, 5),
    new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.95 }),
    trees.length
  );
  const canopyMesh = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }),
    trees.length
  );
  canopyMesh.castShadow = true;
  canopyMesh.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const greens = [0x2e7d32, 0x388e3c, 0x2b6e38, 0x439c47, 0x256d3b];
  const col = new THREE.Color();

  for (let i = 0; i < trees.length; i++) {
    const t = trees[i];
    const trunkH = t.height_m * 0.45;
    dummy.position.set(t.x, trunkH * 0.5, t.z);
    dummy.scale.set(1, trunkH, 1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, trunkH + t.crown_radius_m * 0.65, t.z);
    dummy.scale.set(t.crown_radius_m, t.crown_radius_m * 0.88, t.crown_radius_m);
    dummy.rotation.set(0, (i * 1.13) % 6.28, 0);
    dummy.updateMatrix();
    canopyMesh.setMatrixAt(i, dummy.matrix);

    col.setHex(greens[i % greens.length]);
    canopyMesh.setColorAt(i, col);
  }

  trunkMesh.instanceMatrix.needsUpdate = true;
  canopyMesh.instanceMatrix.needsUpdate = true;
  if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;

  group.add(trunkMesh, canopyMesh);
  return group;
}

function buildHeroLandmarkGroup(lm: LandmarkDto): THREE.Group {
  const group = new THREE.Group();
  group.position.set(lm.x, 0, lm.z);

  if (lm.id === "bitexco") {
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0x4da6d6,
      metalness: 0.6,
      roughness: 0.18,
      emissive: 0x0e3a5c,
      emissiveIntensity: 0.55,
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(15, 24, lm.height_m, 16), towerMat);
    body.position.y = lm.height_m * 0.5;
    body.castShadow = true;
    group.add(body);

    const helipadArm = new THREE.Mesh(
      new THREE.BoxGeometry(24, 3, 14),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.6, roughness: 0.3 })
    );
    helipadArm.position.set(18, 191, 0);
    group.add(helipadArm);

    const helipadDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(11, 11, 2.2, 24),
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.4,
        roughness: 0.35,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.35,
      })
    );
    helipadDisc.position.set(28, 192.5, 0);
    group.add(helipadDisc);
  } else if (lm.id === "landmark-81") {
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      metalness: 0.62,
      roughness: 0.18,
      emissive: 0x0e3a5c,
      emissiveIntensity: 0.62,
    });
    const tiers = [
      { w: 56, h: 160, ox: 0, oz: 0 },
      { w: 42, h: 255, ox: 3, oz: -2 },
      { w: 28, h: 345, ox: -2, oz: 2 },
      { w: 16, h: 410, ox: 0, oz: 0 },
    ];
    for (const t of tiers) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(t.w, t.h, t.w), glassMat);
      mesh.position.set(t.ox, t.h * 0.5, t.oz);
      mesh.castShadow = true;
      group.add(mesh);
    }
    const spire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.6, 3.2, 60, 8),
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.85,
      })
    );
    spire.position.y = 431;
    group.add(spire);
  } else if (lm.id === "ba-son-bridge") {
    const pylon = new THREE.Mesh(
      new THREE.BoxGeometry(10, lm.height_m, 14),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.25 })
    );
    pylon.position.set(0, lm.height_m * 0.5, 0);
    pylon.rotation.z = -0.18;
    pylon.castShadow = true;
    group.add(pylon);

    const cableMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.72 });
    for (let i = 1; i <= 8; i++) {
      const topY = 48 + i * 7.5;
      const span = 25 + i * 24;
      group.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-topY * 0.16, topY, 0),
            new THREE.Vector3(-span, 12, 0),
          ]),
          cableMat
        )
      );
      group.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-topY * 0.16, topY, 0),
            new THREE.Vector3(span, 12, 0),
          ]),
          cableMat
        )
      );
    }
  }

  const r = Math.max(26, Math.max(lm.width_m, lm.depth_m) * 0.58);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(r, r + 4.5, 36),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 1.2;
  group.add(ring);

  return group;
}

export default function SaigonViewport3D({
  sceneData,
  vehiclesRef,
  signalsRef,
  secondsOfDayRef,
  layers,
  flyTarget,
  onFpsSample,
  onSelectPoint,
}: SaigonViewport3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const layersRef = useRef(layers);
  layersRef.current = layers;

  const groupsRef = useRef<{
    chunkGrid?: THREE.Group;
    roads?: THREE.Group;
    buildings?: THREE.Group;
    nature?: THREE.Group;
    waterways?: THREE.Group;
    traffic?: THREE.Group;
    signals?: THREE.Group;
  }>({});

  const flyAnimRef = useRef<{
    active: boolean;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endTarget: THREE.Vector3;
    progress: number;
  } | null>(null);

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  useEffect(() => {
    if (!flyTarget || !cameraRef.current || !controlsRef.current) return;
    flyAnimRef.current = {
      active: true,
      startPos: cameraRef.current.position.clone(),
      endPos: new THREE.Vector3(flyTarget.x, flyTarget.y, flyTarget.z),
      startTarget: controlsRef.current.target.clone(),
      endTarget: new THREE.Vector3(flyTarget.lookX, flyTarget.lookY, flyTarget.lookZ),
      progress: 0,
    };
  }, [flyTarget]);

  useEffect(() => {
    const g = groupsRef.current;
    if (g.chunkGrid) g.chunkGrid.visible = layers.chunkGrid;
    if (g.roads) g.roads.visible = layers.roadHierarchy;
    if (g.buildings) g.buildings.visible = layers.buildings;
    if (g.nature) g.nature.visible = layers.nature;
    if (g.waterways) g.waterways.visible = layers.waterways;
    if (g.traffic) g.traffic.visible = layers.traffic;
    if (g.signals) g.signals.visible = layers.signals;
  }, [layers]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8ec5ea);
    scene.fog = new THREE.FogExp2(0x9ecae8, 0.00012);

    const camera = new THREE.PerspectiveCamera(52, width / height, 1.5, 22000);
    camera.position.set(-280, 320, 480);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.minDistance = 20;
    controls.maxDistance = 8500;
    controls.target.set(360, 18, -220);
    controls.update();
    controlsRef.current = controls;

    // Tropical Saigon lighting rig synced to Rust SimClock
    const hemiLight = new THREE.HemisphereLight(0xcbe8ff, 0x475569, 0.95);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff5e0, 2.25);
    sunLight.position.set(550, 950, 380);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 50;
    sunLight.shadow.camera.far = 5500;
    const shadowBound = 2200;
    sunLight.shadow.camera.left = -shadowBound;
    sunLight.shadow.camera.right = shadowBound;
    sunLight.shadow.camera.top = shadowBound;
    sunLight.shadow.camera.bottom = -shadowBound;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    // Brighter warm-slate Saigon urban ground base (adapts cleanly from day to night)
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x333c48,
      roughness: 0.92,
      metalness: 0.04,
    });
    const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(18000, 18000), groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = -0.15;
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    const chunkGridGroup = new THREE.Group();
    const grid = new THREE.GridHelper(10240, 40, 0x38bdf8, 0x475569); // 256m x 256m UTM chunks!
    grid.position.y = 0.1;
    const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material];
    for (const m of gridMats) {
      m.transparent = true;
      m.opacity = 0.24;
    }
    chunkGridGroup.add(grid);
    chunkGridGroup.visible = layersRef.current.chunkGrid;
    scene.add(chunkGridGroup);

    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(8, 13, 28),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide })
    );
    reticle.rotation.x = -Math.PI / 2;
    reticle.position.y = 1.0;
    reticle.visible = false;
    scene.add(reticle);

    const waterwaysGroup = new THREE.Group();
    const natureGroup = new THREE.Group();
    const roadsGroup = new THREE.Group();
    const buildingsGroup = new THREE.Group();
    const signalsGroup = new THREE.Group();
    const trafficGroup = new THREE.Group();

    waterwaysGroup.visible = layersRef.current.waterways;
    natureGroup.visible = layersRef.current.nature;
    roadsGroup.visible = layersRef.current.roadHierarchy;
    buildingsGroup.visible = layersRef.current.buildings;
    signalsGroup.visible = layersRef.current.signals;
    trafficGroup.visible = layersRef.current.traffic;

    scene.add(waterwaysGroup, natureGroup, roadsGroup, buildingsGroup, signalsGroup, trafficGroup);
    groupsRef.current = {
      chunkGrid: chunkGridGroup,
      roads: roadsGroup,
      buildings: buildingsGroup,
      nature: natureGroup,
      waterways: waterwaysGroup,
      traffic: trafficGroup,
      signals: signalsGroup,
    };

    const facadeTex = createSaigonFacadeTextures();
    let buildingWallMat: THREE.MeshStandardMaterial | null = null;

    if (sceneData) {
      // 1. Waterways (Saigon River, Nhieu Loc - Thi Nghe Canal, Ben Nghe Canal)
      const waterMat = new THREE.MeshStandardMaterial({
        color: 0x166078,
        roughness: 0.18,
        metalness: 0.45,
      });
      for (const river of sceneData.waterways) {
        if (river.points_xz.length < 3) continue;
        try {
          const shape = new THREE.Shape();
          river.points_xz.forEach(([x, z], idx) => {
            if (idx === 0) shape.moveTo(x, -z);
            else shape.lineTo(x, -z);
          });
          shape.closePath();
          const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), waterMat);
          mesh.rotation.x = -Math.PI / 2;
          mesh.position.y = 0.08;
          mesh.receiveShadow = true;
          waterwaysGroup.add(mesh);
        } catch {
          // ignore degenerate water ring
        }
      }

      // 2. Real OSM Parks & Instanced Tropical Trees
      const parksMesh = buildFastParksMesh(sceneData.parks || []);
      if (parksMesh) natureGroup.add(parksMesh);
      if (sceneData.trees && sceneData.trees.length > 0) {
        natureGroup.add(buildInstancedTreesGroup(sceneData.trees));
      }

      // 3. ALL Real OSM Roads & Saigon Alleys (1 GPU draw call!)
      const mergedRoads = buildFastRoadsMesh(sceneData.roads);
      if (mergedRoads) roadsGroup.add(mergedRoads);

      // 4. ALL Real OSM Buildings with Facades, Night Windows & Saigon Roofs (2 GPU draw calls!)
      const built = buildFastSaigonBuildings(sceneData.buildings, sceneData.landmarks, facadeTex);
      if (built) {
        buildingsGroup.add(built.wallsMesh, built.roofsMesh);
        buildingWallMat = built.wallMat;
      }

      // 5. Hero Saigon skyline landmarks & beacon rings
      for (const lm of sceneData.landmarks) {
        buildingsGroup.add(buildHeroLandmarkGroup(lm));
      }
    }

    // 6. Real OSM Traffic Signals (Instanced Poles + Glowing Green / Yellow / Red Signal Heads!)
    const MAX_SIGNALS = 1500;
    const poleMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.22, 0.28, 7.2, 5),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.5 }),
      MAX_SIGNALS
    );
    const orbGeo = new THREE.SphereGeometry(1.35, 8, 8);
    const greenOrbMesh = new THREE.InstancedMesh(
      orbGeo,
      new THREE.MeshBasicMaterial({ color: 0x22c55e }),
      MAX_SIGNALS
    );
    const yellowOrbMesh = new THREE.InstancedMesh(
      orbGeo,
      new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
      MAX_SIGNALS
    );
    const redOrbMesh = new THREE.InstancedMesh(
      orbGeo,
      new THREE.MeshBasicMaterial({ color: 0xef4444 }),
      MAX_SIGNALS
    );
    poleMesh.count = 0;
    greenOrbMesh.count = 0;
    yellowOrbMesh.count = 0;
    redOrbMesh.count = 0;
    signalsGroup.add(poleMesh, greenOrbMesh, yellowOrbMesh, redOrbMesh);

    // 7. Instanced Graph-Routed Saigon Traffic (up to 2,000 motorbikes + 500 cars + 120 buses!)
    const MAX_BIKES = 2000;
    const MAX_CARS = 500;
    const MAX_BUSES = 120;

    const bikeMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.15, 1.4, 2.3),
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.72,
        roughness: 0.3,
      }),
      MAX_BIKES
    );
    const carMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(2.2, 1.6, 4.6),
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.4,
      }),
      MAX_CARS
    );
    const busMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(2.7, 3.2, 10.5),
      new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x16a34a,
        emissiveIntensity: 0.5,
        roughness: 0.4,
      }),
      MAX_BUSES
    );
    bikeMesh.count = 0;
    carMesh.count = 0;
    busMesh.count = 0;
    trafficGroup.add(bikeMesh, carMesh, busMesh);

    const pressedKeys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      pressedKeys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => pressedKeys.delete(e.code);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    const raycaster = new THREE.Raycaster();
    const pointerDownPos = { x: 0, y: 0 };
    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos.x = e.clientX;
      pointerDownPos.y = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(groundMesh);
      if (hits.length > 0) {
        const p = hits[0].point;
        reticle.position.set(p.x, 1.0, p.z);
        reticle.visible = true;
        onSelectPoint({
          x: p.x,
          z: p.z,
          cx: Math.floor(p.x / 256),
          cz: Math.floor(p.z / 256),
        });
      }
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    let animId = 0;
    let lastTime = performance.now();
    let frameCount = 0;
    let fpsTimer = lastTime;
    const dummy = new THREE.Object3D();
    const fwd = new THREE.Vector3();
    const right = new THREE.Vector3();

    const skyDay = new THREE.Color(0x82c7f7);
    const skySunset = new THREE.Color(0xd97856);
    const skyNight = new THREE.Color(0x070e1f);
    const groundDay = new THREE.Color(0x3a4452);
    const groundNight = new THREE.Color(0x131a26);
    const curSky = new THREE.Color();

    const animate = (now: number) => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;

      frameCount++;
      if (now - fpsTimer >= 500) {
        onFpsSample((frameCount * 1000) / (now - fpsTimer));
        frameCount = 0;
        fpsTimer = now;
      }

      const fly = flyAnimRef.current;
      if (fly && fly.active) {
        fly.progress = Math.min(1, fly.progress + dt * 1.45);
        const ease = 1 - Math.pow(1 - fly.progress, 3);
        camera.position.lerpVectors(fly.startPos, fly.endPos, ease);
        controls.target.lerpVectors(fly.startTarget, fly.endTarget, ease);
        if (fly.progress >= 1) fly.active = false;
      }

      const moveSpeed = (pressedKeys.has("ShiftLeft") ? 650 : 190) * dt;
      if (pressedKeys.size > 0) {
        camera.getWorldDirection(fwd);
        fwd.y = 0;
        if (fwd.lengthSq() > 0) fwd.normalize();
        right.crossVectors(fwd, THREE.Object3D.DEFAULT_UP).normalize();

        const delta = new THREE.Vector3();
        if (pressedKeys.has("KeyW")) delta.addScaledVector(fwd, moveSpeed);
        if (pressedKeys.has("KeyS")) delta.addScaledVector(fwd, -moveSpeed);
        if (pressedKeys.has("KeyD")) delta.addScaledVector(right, moveSpeed);
        if (pressedKeys.has("KeyA")) delta.addScaledVector(right, -moveSpeed);
        if (pressedKeys.has("KeyE")) delta.y += moveSpeed * 0.7;
        if (pressedKeys.has("KeyQ")) delta.y -= moveSpeed * 0.7;
        if (delta.lengthSq() > 0) {
          camera.position.add(delta);
          controls.target.add(delta);
        }
      }

      controls.update();

      // Dynamic 24-hour Saigon tropical sunlight + automatic night window glow!
      const hour = (secondsOfDayRef.current / 3600) % 24;
      const sunAngle = ((hour - 6) / 12) * Math.PI;
      const sunElev = Math.sin(sunAngle);
      sunLight.position.set(Math.cos(sunAngle) * 1400, Math.max(100, sunElev * 1500), 420);

      let nightFactor = 0;
      if (sunElev > 0.25) {
        curSky.copy(skyDay);
        sunLight.intensity = 2.0 + sunElev * 0.65;
        sunLight.color.setHex(0xfff7e6);
        hemiLight.intensity = 0.98;
        nightFactor = 0.0;
      } else if (sunElev > -0.1) {
        const t = (sunElev + 0.1) / 0.35;
        curSky.lerpColors(skyNight, skySunset, t);
        sunLight.intensity = Math.max(0.3, t * 1.7);
        sunLight.color.setHex(0xffb074);
        hemiLight.intensity = 0.42 + t * 0.45;
        nightFactor = 1.0 - t;
      } else {
        curSky.copy(skyNight);
        sunLight.intensity = 0.38;
        sunLight.color.setHex(0x6495ed);
        hemiLight.intensity = 0.36;
        nightFactor = 1.0;
      }

      scene.background = curSky;
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(curSky);
      }
      groundMat.color.lerpColors(groundDay, groundNight, nightFactor);
      if (buildingWallMat) {
        buildingWallMat.emissiveIntensity = nightFactor * 1.55;
      }

      // Live Red/Yellow/Green Traffic Signals update
      const sigs = signalsRef.current;
      let pi = 0;
      let gi = 0;
      let yi = 0;
      let ri = 0;
      for (let i = 0; i < sigs.length && pi < MAX_SIGNALS; i++) {
        const s = sigs[i];
        dummy.position.set(s.x, 3.6, s.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleMesh.setMatrixAt(pi++, dummy.matrix);

        dummy.position.set(s.x, 7.6, s.z);
        dummy.updateMatrix();
        if (s.light === 0 && gi < MAX_SIGNALS) {
          greenOrbMesh.setMatrixAt(gi++, dummy.matrix);
        } else if (s.light === 1 && yi < MAX_SIGNALS) {
          yellowOrbMesh.setMatrixAt(yi++, dummy.matrix);
        } else if (ri < MAX_SIGNALS) {
          redOrbMesh.setMatrixAt(ri++, dummy.matrix);
        }
      }
      poleMesh.count = pi;
      greenOrbMesh.count = gi;
      yellowOrbMesh.count = yi;
      redOrbMesh.count = ri;
      if (pi > 0) poleMesh.instanceMatrix.needsUpdate = true;
      if (gi > 0) greenOrbMesh.instanceMatrix.needsUpdate = true;
      if (yi > 0) yellowOrbMesh.instanceMatrix.needsUpdate = true;
      if (ri > 0) redOrbMesh.instanceMatrix.needsUpdate = true;

      // Live Graph-Routed Saigon Vehicles update
      const vehicles = vehiclesRef.current;
      let bi = 0;
      let ci = 0;
      let bu = 0;
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        dummy.position.set(v.x, v.kind === "bus" ? 2.1 : 1.2, v.z);
        dummy.rotation.set(0, v.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        if (v.kind === "motorbike" && bi < MAX_BIKES) {
          bikeMesh.setMatrixAt(bi++, dummy.matrix);
        } else if (v.kind === "car" && ci < MAX_CARS) {
          carMesh.setMatrixAt(ci++, dummy.matrix);
        } else if (v.kind === "bus" && bu < MAX_BUSES) {
          busMesh.setMatrixAt(bu++, dummy.matrix);
        }
      }
      bikeMesh.count = bi;
      carMesh.count = ci;
      busMesh.count = bu;
      if (bi > 0) bikeMesh.instanceMatrix.needsUpdate = true;
      if (ci > 0) carMesh.instanceMatrix.needsUpdate = true;
      if (bu > 0) busMesh.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);
    };

    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      facadeTex.diffuse.dispose();
      facadeTex.emissive.dispose();
      controls.dispose();
      renderer.dispose();
    };
  }, [sceneData, vehiclesRef, signalsRef, secondsOfDayRef, onFpsSample, onSelectPoint]);

  return <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />;
}
