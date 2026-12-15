"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import {
  createSaigonPlayerRig,
  type CharacterId,
  type SaigonPlayerRig,
} from "./SaigonCharacterRig";
import {
  createSaigonCarGarageRig,
  SAIGON_VEHICLE_SPECS,
  type SaigonCarRig,
} from "./SaigonVehicleGarage";
import { stepVehicleHandling, type HandlingState } from "./SaigonHandling";
import { CrowdSim } from "@/crowd/crowdSim";
import { PART_HEIGHTS, partTransform } from "@/crowd/pose";
import { SidewalkNetwork } from "@/crowd/sidewalkNetwork";
import { PATROL_ARCHETYPE, type CrowdPose, type RenderPed } from "@/crowd/types";
import type {
  BuildingFootprintDto,
  CameraFlyTarget,
  CongestionSegmentDto,
  ControlMode,
  LayerVisibility,
  LandmarkDto,
  NearbyInteractable,
  ParkPolygonDto,
  PedestrianSnapshotDto,
  PlayerHudTelemetry,
  RoadClass,
  RoadClosureZoneDto,
  RoadSegmentDto,
  SaigonWebScene,
  SidewalkStallDto,
  SignalSnapshotDto,
  TrafficViolationEvent,
  TreePointDto,
  VehicleAgentDto,
  VehicleId,
  WeatherStateDto,
  WebChunkPayloadDto,
} from "@/types/navicity";

interface SaigonViewport3DProps {
  apiBase: string;
  sceneData: SaigonWebScene | null;
  vehiclesRef: React.MutableRefObject<VehicleAgentDto[]>;
  signalsRef: React.MutableRefObject<SignalSnapshotDto[]>;
  pedestriansRef: React.MutableRefObject<PedestrianSnapshotDto[]>;
  stallsRef: React.MutableRefObject<SidewalkStallDto[]>;
  heatmapRef: React.MutableRefObject<CongestionSegmentDto[]>;
  closuresRef: React.MutableRefObject<RoadClosureZoneDto[]>;
  weatherRef: React.MutableRefObject<WeatherStateDto>;
  secondsOfDayRef: React.MutableRefObject<number>;
  layers: LayerVisibility;
  controlMode: ControlMode;
  characterId: CharacterId;
  customGlbUrl: string | null;
  vehicleId: VehicleId;
  speedLimiterVn: boolean;
  closureToolActive: boolean;
  flyTarget: CameraFlyTarget | null;
  missionWaypoint: { x: number; z: number; color: string } | null;
  gpsRoutePoints: [number, number][] | null;
  playerTeleport: { x: number; z: number; yaw: number; nonce: number } | null;
  nitroRefillNonce: number;
  onFpsSample: (fps: number) => void;
  onPlayerTelemetry: (t: PlayerHudTelemetry) => void;
  onTrafficViolation: (ev: TrafficViolationEvent) => void;
  onReachWaypoint: () => void;
  onNearbyInteractable: (item: NearbyInteractable | null) => void;
  onStreamStats?: (stats: { loaded: number; total: number }) => void;
  onSelectPoint: (pt: { x: number; z: number; cx: number; cz: number }) => void;
  onPlaceRoadClosure: (x: number, z: number) => void;
}

const ROAD_COLORS: Record<RoadClass, number> = {
  C0Arterial: 0x334155, // Major Saigon asphalt boulevard
  C1UrbanStreet: 0x3f4e63, // Urban asphalt street
  C2CarAlley: 0x526071, // Wide concrete/asphalt car alley (Hẻm xe hơi)
  C3BikeAlley: 0x6b675f, // Warm Saigon concrete motorbike alley (Hẻm thông)
  C4MicroAlley: 0x8792a2, // Clean pedestrian / park walkway stone
};

interface BuildingPolyCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  ring: [number, number][];
}

function pointInRing(px: number, pz: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distSqPointToSegment(
  px: number,
  pz: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number
): number {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) return (px - x0) * (px - x0) + (pz - z0) * (pz - z0);
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / lenSq));
  const cx = x0 + t * dx;
  const cz = z0 + t * dz;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

/**
 * Fast 32m broadphase spatial hash + EXACT narrowphase 2D polygon collision.
 * Eliminates invisible AABB corners on angled Saigon buildings (like Chợ Bến Thành)
 * so motorbikes ride cleanly right alongside real walls & through narrow diagonal hẻm!
 */
class BuildingColliderGrid {
  private cells = new Map<string, BuildingPolyCollider[]>();
  private cellSize = 32;

  constructor(buildings: BuildingFootprintDto[]) {
    this.addBuildings(buildings);
  }

  addBuildings(buildings: BuildingFootprintDto[]): void {
    for (let i = 0; i < buildings.length; i++) {
      const ring = buildings[i].ring_xz;
      if (ring.length < 3) continue;
      let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
      for (let j = 0; j < ring.length; j++) {
        const [x, z] = ring[j];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      const poly: BuildingPolyCollider = { minX, maxX, minZ, maxZ, ring };
      const cx0 = Math.floor(minX / this.cellSize);
      const cx1 = Math.floor(maxX / this.cellSize);
      const cz0 = Math.floor(minZ / this.cellSize);
      const cz1 = Math.floor(maxZ / this.cellSize);
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const key = `${cx},${cz}`;
          let arr = this.cells.get(key);
          if (!arr) {
            arr = [];
            this.cells.set(key, arr);
          }
          arr.push(poly);
        }
      }
    }
  }

  collides(x: number, z: number, radius: number): boolean {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    const rSq = radius * radius;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const arr = this.cells.get(`${cx + dx},${cz + dz}`);
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const b = arr[i];
          if (
            x + radius < b.minX ||
            x - radius > b.maxX ||
            z + radius < b.minZ ||
            z - radius > b.maxZ
          ) {
            continue;
          }
          if (pointInRing(x, z, b.ring)) return true;
          const ring = b.ring;
          for (let j = 0; j < ring.length; j++) {
            const [x0, z0] = ring[j];
            const [x1, z1] = ring[(j + 1) % ring.length];
            if (distSqPointToSegment(x, z, x0, z0, x1, z1) < rSq) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }
}

/** Finds a guaranteed collision-free road centerline near Ben Thanh Market to spawn the player. */
function findSafeRoadSpawn(
  roads: RoadSegmentDto[],
  colliders: BuildingColliderGrid
): { x: number; z: number; yaw: number } {
  let best = { x: 85, z: 45, yaw: 0.72, dist: Infinity };
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    if (r.is_bridge || (r.road_class !== "C0Arterial" && r.road_class !== "C1UrbanStreet")) {
      continue;
    }
    for (let j = 0; j < r.points_xz.length - 1; j++) {
      const [x0, z0] = r.points_xz[j];
      const [x1, z1] = r.points_xz[j + 1];
      const mx = (x0 + x1) * 0.5;
      const mz = (z0 + z1) * 0.5;
      const d = Math.hypot(mx - 60, mz - 20);
      if (d < best.dist && !colliders.collides(mx, mz, 2.5)) {
        best = { x: mx, z: mz, yaw: Math.atan2(x1 - x0, z1 - z0), dist: d };
      }
    }
  }
  return { x: best.x, z: best.z, yaw: best.yaw };
}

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

  dctx.fillStyle = "#e5e7eb";
  dctx.fillRect(0, 0, size, size);
  ectx.fillStyle = "#000000";
  ectx.fillRect(0, 0, size, size);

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
    dctx.fillStyle = "rgba(30, 41, 59, 0.22)";
    dctx.fillRect(0, r * cellH, size, 6);
    for (let c = 0; c < cols; c++) {
      const wx = c * cellW + 9;
      const wy = r * cellH + 13;
      const ww = cellW - 18;
      const wh = cellH - 24;

      dctx.fillStyle = "rgba(22, 34, 52, 0.56)";
      dctx.fillRect(wx, wy, ww, wh);
      dctx.fillStyle = "rgba(255, 255, 255, 0.14)";
      dctx.fillRect(wx + ww * 0.48, wy, 2, wh);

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

function buildFastSaigonBuildings(
  buildings: BuildingFootprintDto[],
  landmarks: LandmarkDto[],
  facadeTex: { diffuse: THREE.CanvasTexture; emissive: THREE.CanvasTexture },
  sharedWallMat?: THREE.MeshStandardMaterial,
  sharedRoofMat?: THREE.MeshStandardMaterial
): {
  wallsMesh: THREE.Mesh;
  roofsMesh: THREE.Mesh;
  wallMat: THREE.MeshStandardMaterial;
  roofMat: THREE.MeshStandardMaterial;
} | null {
  const heroSkip = landmarks.filter(
    (l) => l.id === "bitexco" || l.id === "landmark-81" || l.id === "ba-son-bridge"
  );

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
    wallColor.offsetHSL(0, 0, Math.min(0.1, b.height_m * 0.001));
    roofColor.set(b.roof_hex || b.color_hex);

    let signedArea = 0;
    for (let j = 0; j < n; j++) {
      const [x0, z0] = ring[j];
      const [x1, z1] = ring[(j + 1) % n];
      signedArea += x0 * -z1 - x1 * -z0;
    }
    const ccw = signedArea >= 0;

    let perim = 0;
    const h = b.height_m;
    const vTop = h / 13.2;

    for (let j = 0; j < n; j++) {
      const i0 = ccw ? j : n - 1 - j;
      const i1 = ccw ? (j + 1) % n : n - 1 - ((j + 1) % n);
      const [x0, z0] = ring[i0];
      const [x1, z1] = ring[i1];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.2) continue;

      const nx = -dz / segLen;
      const nz = dx / segLen;
      const u0 = perim / 12.0;
      perim += segLen;
      const u1 = perim / 12.0;

      wPos.push(
        x0, 0, z0, x1, 0, z1, x1, h, z1,
        x0, 0, z0, x1, h, z1, x0, h, z0
      );
      wNorm.push(
        nx, 0, nz, nx, 0, nz, nx, 0, nz,
        nx, 0, nz, nx, 0, nz, nx, 0, nz
      );
      wUv.push(u0, 0, u1, 0, u1, vTop, u0, 0, u1, vTop, u0, vTop);
      for (let k = 0; k < 6; k++) wCol.push(wallColor.r, wallColor.g, wallColor.b);
    }

    contour.length = 0;
    for (let j = 0; j < n; j++) {
      const idx = ccw ? j : n - 1 - j;
      contour.push(new THREE.Vector2(ring[idx][0], -ring[idx][1]));
    }
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    for (let f = 0; f < faces.length; f++) {
      const [a, bIdx, c] = faces[f];
      const pa = contour[a],
        pb = contour[bIdx],
        pc = contour[c];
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

  const wallMat =
    sharedWallMat ??
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: facadeTex.diffuse,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: facadeTex.emissive,
      emissiveIntensity: 0.0,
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

  const roofMat =
    sharedRoofMat ??
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.14 });
  const roofsMesh = new THREE.Mesh(roofGeo, roofMat);
  roofsMesh.castShadow = true;
  roofsMesh.receiveShadow = true;

  return { wallsMesh, roofsMesh, wallMat, roofMat };
}

function buildFastRoadsMesh(
  roads: RoadSegmentDto[],
  sharedMat?: THREE.MeshStandardMaterial
): { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial } | null {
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
            : road.road_class === "C3BikeAlley"
              ? 0.27
              : 0.23;
    const halfW = Math.max(0.75, road.width_m * 0.44);
    c.setHex(ROAD_COLORS[road.road_class] ?? 0x475569);

    for (let j = 0; j < pts.length - 1; j++) {
      const [x0, z0] = pts[j];
      const [x1, z1] = pts[j + 1];
      pushQuad(x0, z0, x1, z1, halfW, y, c);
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

  const mat =
    sharedMat ??
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86, // Dynamically drops to 0.12 when road_wetness -> 1.0!
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return { mesh, mat };
}

/**
 * Generates authentic glowing Vietnamese storefront neon signboard textures (PHỞ BÒ, CÀ PHÊ, CƠM TẤM, BÁNH MÌ).
 */
function createSaigonShopSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#b91c1c";
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = "#facc15";
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 500, 116);

  ctx.fillStyle = "#fef08a";
  ctx.font = "900 44px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("PHỞ · CÀ PHÊ · BÁNH MÌ", 256, 54);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 22px sans-serif";
  ctx.fillText("SÀI GÒN — MỞ CỬA 24H", 256, 98);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds intersection zebra crosswalks & night-glowing boulevard streetlamps across major TP.HCM streets.
 */
function buildSaigonStreetRealismGroup(
  roads: RoadSegmentDto[],
  signals: { x: number; z: number }[]
): { group: THREE.Group; lampBulbMat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();

  // 1. Zebra Crosswalks at signalized OSM intersections (4 crisp white stripes per intersection)
  const MAX_STRIPES = Math.min(signals.length, 900) * 4;
  if (MAX_STRIPES > 0) {
    const cwMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.65, 0.06, 4.4),
      new THREE.MeshBasicMaterial({ color: 0xf1f5f9 }),
      MAX_STRIPES
    );
    let idx = 0;
    for (let i = 0; i < Math.min(signals.length, 900); i++) {
      const s = signals[i];
      for (let b = 0; b < 4; b++) {
        dummy.position.set(s.x - 1.9 + b * 1.25, 0.48, s.z + 5.2);
        dummy.rotation.set(0, (i % 2) * (Math.PI / 2), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        cwMesh.setMatrixAt(idx++, dummy.matrix);
      }
    }
    cwMesh.count = idx;
    cwMesh.instanceMatrix.needsUpdate = true;
    cwMesh.frustumCulled = false;
    group.add(cwMesh);
  }

  // 2. Night-glowing Boulevard Streetlamps along major C0/C1 streets (up to 1,400 lamps)
  const lampPts: [number, number][] = [];
  for (let i = 0; i < roads.length && lampPts.length < 1400; i++) {
    const r = roads[i];
    if (r.is_bridge || (r.road_class !== "C0Arterial" && r.road_class !== "C1UrbanStreet")) continue;
    for (let j = 0; j < r.points_xz.length - 1 && lampPts.length < 1400; j++) {
      const [x0, z0] = r.points_xz[j];
      const [x1, z1] = r.points_xz[j + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 34) continue;
      const steps = Math.floor(len / 52);
      const dx = (x1 - x0) / len;
      const dz = (z1 - z0) / len;
      const off = r.width_m * 0.48 + 0.8;
      for (let k = 1; k <= steps && lampPts.length < 1400; k++) {
        const t = k * 52;
        const side = (k + i) % 2 === 0 ? 1 : -1;
        lampPts.push([x0 + dx * t - dz * off * side, z0 + dz * t + dx * off * side]);
      }
    }
  }

  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfbbf24,
    emissiveIntensity: 0.0,
    roughness: 0.2,
  });

  if (lampPts.length > 0) {
    const poleMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.11, 0.16, 7.6, 5),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.6 }),
      lampPts.length
    );
    const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 6, 6), lampBulbMat, lampPts.length);
    for (let i = 0; i < lampPts.length; i++) {
      const [lx, lz] = lampPts[i];
      dummy.position.set(lx, 3.8, lz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(lx, 7.75, lz);
      dummy.updateMatrix();
      bulbMesh.setMatrixAt(i, dummy.matrix);
    }
    poleMesh.instanceMatrix.needsUpdate = true;
    bulbMesh.instanceMatrix.needsUpdate = true;
    poleMesh.frustumCulled = bulbMesh.frustumCulled = false;
    group.add(poleMesh, bulbMesh);
  }

  return { group, lampBulbMat };
}

/**
 * Mounts glowing Vietnamese shopfront neon signs onto shophouse facades inside a streamed 256m chunk.
 */
function buildChunkShopSignsMesh(
  buildings: BuildingFootprintDto[],
  signMat: THREE.MeshStandardMaterial
): THREE.InstancedMesh | null {
  const candidates: { x: number; z: number; yaw: number; width: number }[] = [];
  for (let i = 0; i < buildings.length && candidates.length < 36; i++) {
    const b = buildings[i];
    if (b.height_m < 6.5 || b.height_m > 26 || b.ring_xz.length < 3) continue;
    if (b.osm_id % 4 !== 0) continue;
    const [x0, z0] = b.ring_xz[0];
    const [x1, z1] = b.ring_xz[1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 4.5 || len > 18) continue;
    candidates.push({
      x: (x0 + x1) * 0.5,
      z: (z0 + z1) * 0.5,
      yaw: -Math.atan2(z1 - z0, x1 - x0),
      width: Math.min(5.2, len * 0.72),
    });
  }
  if (candidates.length === 0) return null;
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1.15, 0.16), signMat, candidates.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    dummy.position.set(c.x, 3.65, c.z);
    dummy.rotation.set(0, c.yaw, 0);
    dummy.scale.set(c.width, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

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

  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0x2d6a42, roughness: 0.94, side: THREE.DoubleSide })
  );
  mesh.receiveShadow = true;
  return mesh;
}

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
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(15, 24, lm.height_m, 16),
      new THREE.MeshStandardMaterial({
        color: 0x4da6d6,
        metalness: 0.6,
        roughness: 0.18,
        emissive: 0x0e3a5c,
        emissiveIntensity: 0.55,
      })
    );
    body.position.y = lm.height_m * 0.5;
    body.castShadow = true;
    group.add(body);

    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(24, 3, 14),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.6, roughness: 0.3 })
    );
    arm.position.set(18, 191, 0);
    group.add(arm);

    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(11, 11, 2.2, 24),
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.4,
        roughness: 0.35,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.35,
      })
    );
    disc.position.set(28, 192.5, 0);
    group.add(disc);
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
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x38bdf8, emissiveIntensity: 0.85 })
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
  apiBase,
  sceneData,
  vehiclesRef,
  signalsRef,
  pedestriansRef,
  stallsRef,
  heatmapRef,
  closuresRef,
  weatherRef,
  secondsOfDayRef,
  layers,
  controlMode,
  characterId,
  customGlbUrl,
  vehicleId,
  speedLimiterVn,
  closureToolActive,
  flyTarget,
  missionWaypoint,
  gpsRoutePoints,
  playerTeleport,
  nitroRefillNonce,
  onFpsSample,
  onPlayerTelemetry,
  onTrafficViolation,
  onReachWaypoint,
  onNearbyInteractable,
  onStreamStats,
  onSelectPoint,
  onPlaceRoadClosure,
}: SaigonViewport3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const layersRef = useRef(layers);
  layersRef.current = layers;

  const controlModeRef = useRef(controlMode);
  controlModeRef.current = controlMode;

  const characterIdRef = useRef<CharacterId>(characterId);
  characterIdRef.current = characterId;
  const playerRigRef = useRef<SaigonPlayerRig | null>(null);

  const vehicleIdRef = useRef<VehicleId>(vehicleId);
  vehicleIdRef.current = vehicleId;
  const carGarageRef = useRef<SaigonCarRig | null>(null);

  const speedLimiterRef = useRef(speedLimiterVn);
  speedLimiterRef.current = speedLimiterVn;
  const onViolationRef = useRef(onTrafficViolation);
  onViolationRef.current = onTrafficViolation;
  const missionWaypointRef = useRef(missionWaypoint);
  missionWaypointRef.current = missionWaypoint;
  const gpsRouteRef = useRef<[number, number][] | null>(gpsRoutePoints);
  gpsRouteRef.current = gpsRoutePoints;
  const gpsRouteVersionRef = useRef(0);
  useEffect(() => {
    gpsRouteVersionRef.current += 1;
  }, [gpsRoutePoints]);
  const onReachWaypointRef = useRef(onReachWaypoint);
  onReachWaypointRef.current = onReachWaypoint;
  const onNearbyRef = useRef(onNearbyInteractable);
  onNearbyRef.current = onNearbyInteractable;
  const onStreamStatsRef = useRef(onStreamStats);
  onStreamStatsRef.current = onStreamStats;

  useEffect(() => {
    if (!playerTeleport) return;
    playerStateRef.current.x = playerTeleport.x;
    playerStateRef.current.z = playerTeleport.z;
    playerStateRef.current.yaw = playerTeleport.yaw;
    playerStateRef.current.vx = 0;
    playerStateRef.current.vz = 0;
    playerStateRef.current.speed = 0;
  }, [playerTeleport]);

  useEffect(() => {
    if (nitroRefillNonce > 0) {
      playerStateRef.current.nitro = 100;
    }
  }, [nitroRefillNonce]);

  const closureToolRef = useRef(closureToolActive);
  closureToolRef.current = closureToolActive;

  // Instantly swap 3D character outfit & motorbike color when user picks Minh / Khang / Long
  useEffect(() => {
    playerRigRef.current?.applyProfile(characterId);
  }, [characterId]);

  useEffect(() => {
    if (!playerRigRef.current) return;
    if (customGlbUrl) {
      playerRigRef.current.loadCustomGlb(customGlbUrl).catch(() => {
        playerRigRef.current?.clearCustomGlb();
      });
    } else {
      playerRigRef.current.clearCustomGlb();
    }
  }, [customGlbUrl]);

  useEffect(() => {
    carGarageRef.current?.setActiveCar(vehicleId);
  }, [vehicleId]);

  const groupsRef = useRef<{
    chunkGrid?: THREE.Group;
    roads?: THREE.Group;
    buildings?: THREE.Group;
    nature?: THREE.Group;
    waterways?: THREE.Group;
    traffic?: THREE.Group;
    signals?: THREE.Group;
    npcs?: THREE.Group;
    heatmap?: THREE.Group;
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
  const playerStateRef = useRef<
    HandlingState & {
      x: number;
      z: number;
      lean: number;
      nitro: number;
    }
  >({
    x: 42, // Starts right on Le Loi Boulevard next to Ben Thanh Market!
    z: -48,
    yaw: 0.72,
    vx: 0,
    vz: 0,
    speed: 0,
    pitch: 0,
    roll: 0,
    lean: 0,
    gear: 1,
    rpm: 0.16,
    isDrifting: false,
    driftIntensity: 0,
    nitro: 100,
  });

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
    if (g.npcs) g.npcs.visible = layers.npcsAndStalls;
    if (g.heatmap) g.heatmap.visible = layers.congestionHeatmap;
  }, [layers]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8ec5ea);
    scene.fog = new THREE.FogExp2(0x9ecae8, 0.00012);

    const camera = new THREE.PerspectiveCamera(52, width / height, 0.8, 22000);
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

    // RAGE-Inspired Selective HDR Bloom Post-Processing Pipeline (Glows Saigon night skyline, taillights & neon signs!)
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.12, 0.55, 0.85);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.minDistance = 8;
    controls.maxDistance = 8500;
    controls.target.set(360, 18, -220);
    controls.update();
    controlsRef.current = controls;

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
    const grid = new THREE.GridHelper(10240, 40, 0x38bdf8, 0x475569);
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
    const npcsGroup = new THREE.Group();
    const heatmapGroup = new THREE.Group();
    const closuresGroup = new THREE.Group();

    waterwaysGroup.visible = layersRef.current.waterways;
    natureGroup.visible = layersRef.current.nature;
    roadsGroup.visible = layersRef.current.roadHierarchy;
    buildingsGroup.visible = layersRef.current.buildings;
    signalsGroup.visible = layersRef.current.signals;
    trafficGroup.visible = layersRef.current.traffic;
    npcsGroup.visible = layersRef.current.npcsAndStalls;
    heatmapGroup.visible = layersRef.current.congestionHeatmap;

    scene.add(
      waterwaysGroup,
      natureGroup,
      roadsGroup,
      buildingsGroup,
      signalsGroup,
      trafficGroup,
      npcsGroup,
      heatmapGroup,
      closuresGroup
    );

    groupsRef.current = {
      chunkGrid: chunkGridGroup,
      roads: roadsGroup,
      buildings: buildingsGroup,
      nature: natureGroup,
      waterways: waterwaysGroup,
      traffic: trafficGroup,
      signals: signalsGroup,
      npcs: npcsGroup,
      heatmap: heatmapGroup,
    };

    const facadeTex = createSaigonFacadeTextures();
    const shopSignTex = createSaigonShopSignTexture();
    const sharedWallMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: facadeTex.diffuse,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: facadeTex.emissive,
      emissiveIntensity: 0.0,
      roughness: 0.72,
      metalness: 0.18,
    });
    const sharedRoofMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.14,
    });
    const sharedRoadsMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    const shopSignMat = new THREE.MeshStandardMaterial({
      map: shopSignTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: shopSignTex,
      emissiveIntensity: 0.25,
      roughness: 0.35,
    });

    const buildingWallMat: THREE.MeshStandardMaterial = sharedWallMat;
    const roadsMat: THREE.MeshStandardMaterial = sharedRoadsMat;
    let lampBulbMat: THREE.MeshStandardMaterial | null = null;
    let colliderGrid: BuildingColliderGrid | null = null;

    // Phase 11: Live 256m x 256m Spatial Chunk Streamer + GPU LRU Evictor (V2 8-district TP.HCM!)
    const streamedChunks = new Map<
      string,
      { cx: number; cz: number; bldgGroup: THREE.Group; roadGroup: THREE.Group; natureGroup: THREE.Group }
    >();
    const pendingChunkKeys = new Set<string>();
    const availableChunkSet = new Set<string>();
    let disposed = false;

    // Local player-centred crowd (src/crowd): sidewalk lanes come from base roads + streamed chunk alleys
    const sidewalks = new SidewalkNetwork();
    const crowd = new CrowdSim(sidewalks, 1);
    let crowdActive = false;
    let crowdPeds: RenderPed[] = [];
    (window as unknown as Record<string, unknown>).__crowdDebug = { sidewalks, crowd }; // TEMP DEBUG

    if (sceneData) {
      if (sceneData.available_chunks) {
        for (const [cx, cz] of sceneData.available_chunks) {
          availableChunkSet.add(`${cx}_${cz}`);
        }
      }
      colliderGrid = new BuildingColliderGrid(sceneData.buildings);
      sidewalks.addRoads("base", sceneData.roads);
      // Place player cleanly on a verified road centerline near Ben Thanh Market!
      const safeSpawn = findSafeRoadSpawn(sceneData.roads, colliderGrid);
      playerStateRef.current.x = safeSpawn.x;
      playerStateRef.current.z = safeSpawn.z;
      playerStateRef.current.yaw = safeSpawn.yaw;
      playerStateRef.current.speed = 0;

      const waterMat = new THREE.MeshStandardMaterial({
        color: 0x166078,
        roughness: 0.16,
        metalness: 0.5,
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
          // ignore degenerate ring
        }
      }

      const parksMesh = buildFastParksMesh(sceneData.parks || []);
      if (parksMesh) natureGroup.add(parksMesh);
      if (sceneData.trees && sceneData.trees.length > 0) {
        natureGroup.add(buildInstancedTreesGroup(sceneData.trees));
      }

      const builtRoads = buildFastRoadsMesh(sceneData.roads, sharedRoadsMat);
      if (builtRoads) {
        roadsGroup.add(builtRoads.mesh);
      }

      // Saigon Street Realism: Zebra Crosswalks + Night-Glowing Boulevard Streetlamps!
      const realism = buildSaigonStreetRealismGroup(sceneData.roads, sceneData.traffic_signals || []);
      roadsGroup.add(realism.group);
      lampBulbMat = realism.lampBulbMat;

      // HLOD Distant Skyline Towers (permanent across all 8 districts!)
      const builtBldgs = buildFastSaigonBuildings(
        sceneData.buildings,
        sceneData.landmarks,
        facadeTex,
        sharedWallMat,
        sharedRoofMat
      );
      if (builtBldgs) {
        buildingsGroup.add(builtBldgs.wallsMesh, builtBldgs.roofsMesh);
      }

      for (const lm of sceneData.landmarks) {
        buildingsGroup.add(buildHeroLandmarkGroup(lm));
      }
    }

    const disposeGroupGeometries = (g: THREE.Group) => {
      g.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
    };

    let lastStreamCenter = "";
    const updateChunkStreaming = (worldX: number, worldZ: number) => {
      if (!sceneData?.streaming_enabled || availableChunkSet.size === 0 || disposed) return;
      const cx0 = Math.floor(worldX / 256);
      const cz0 = Math.floor(worldZ / 256);
      const centerKey = `${cx0}_${cz0}`;
      if (centerKey === lastStreamCenter) return;
      lastStreamCenter = centerKey;

      const LOAD_RADIUS = 5; // 2.8km x 2.8km high-detail ring around player/camera
      const EVICT_RADIUS = 8; // LRU GPU disposal beyond 4.3km

      // 1. Evict distant chunks & free GPU buffers
      let evicted = false;
      for (const [key, entry] of streamedChunks.entries()) {
        if (Math.max(Math.abs(entry.cx - cx0), Math.abs(entry.cz - cz0)) > EVICT_RADIUS) {
          buildingsGroup.remove(entry.bldgGroup);
          roadsGroup.remove(entry.roadGroup);
          natureGroup.remove(entry.natureGroup);
          disposeGroupGeometries(entry.bldgGroup);
          disposeGroupGeometries(entry.roadGroup);
          disposeGroupGeometries(entry.natureGroup);
          streamedChunks.delete(key);
          sidewalks.removeSource(`chunk:${key}`);
          evicted = true;
        }
      }

      // 2. Collect missing nearby chunks sorted by distance from player/camera
      const missing: { key: string; dist: number }[] = [];
      for (let dx = -LOAD_RADIUS; dx <= LOAD_RADIUS; dx++) {
        for (let dz = -LOAD_RADIUS; dz <= LOAD_RADIUS; dz++) {
          const key = `${cx0 + dx}_${cz0 + dz}`;
          if (
            availableChunkSet.has(key) &&
            !streamedChunks.has(key) &&
            !pendingChunkKeys.has(key)
          ) {
            missing.push({ key, dist: dx * dx + dz * dz });
          }
        }
      }
      missing.sort((a, b) => a.dist - b.dist);

      if (evicted && missing.length === 0) {
        onStreamStatsRef.current?.({
          loaded: streamedChunks.size,
          total: availableChunkSet.size,
        });
      }

      // Fetch in clean batches of 24 chunks from Rust spatial RAM arena
      for (let i = 0; i < missing.length; i += 24) {
        const batch = missing.slice(i, i + 24).map((m) => m.key);
        for (const k of batch) pendingChunkKeys.add(k);
        fetch(`${apiBase}/api/chunks?keys=${encodeURIComponent(batch.join(","))}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((json: { chunks?: WebChunkPayloadDto[] } | null) => {
            if (disposed || !json?.chunks) return;
            for (const ch of json.chunks) {
              const key = `${ch.cx}_${ch.cz}`;
              pendingChunkKeys.delete(key);
              if (streamedChunks.has(key)) continue;

              const bldgGroup = new THREE.Group();
              const roadGroup = new THREE.Group();
              const natGroup = new THREE.Group();

              if (ch.buildings.length > 0) {
                colliderGrid?.addBuildings(ch.buildings);
                const built = buildFastSaigonBuildings(
                  ch.buildings,
                  sceneData.landmarks,
                  facadeTex,
                  sharedWallMat,
                  sharedRoofMat
                );
                if (built) bldgGroup.add(built.wallsMesh, built.roofsMesh);
                const signs = buildChunkShopSignsMesh(ch.buildings, shopSignMat);
                if (signs) bldgGroup.add(signs);
              }
              if (ch.alleys.length > 0) {
                sidewalks.addRoads(`chunk:${key}`, ch.alleys);
                const alleys = buildFastRoadsMesh(ch.alleys, sharedRoadsMat);
                if (alleys) roadGroup.add(alleys.mesh);
              }
              if (ch.trees.length > 0) {
                natGroup.add(buildInstancedTreesGroup(ch.trees));
              }

              buildingsGroup.add(bldgGroup);
              roadsGroup.add(roadGroup);
              natureGroup.add(natGroup);
              streamedChunks.set(key, {
                cx: ch.cx,
                cz: ch.cz,
                bldgGroup,
                roadGroup,
                natureGroup: natGroup,
              });
            }
            onStreamStatsRef.current?.({
              loaded: streamedChunks.size,
              total: availableChunkSet.size,
            });
          })
          .catch(() => {
            for (const k of batch) pendingChunkKeys.delete(k);
          });
      }
    };
    // Immediately stream Ben Thanh District 1 core chunks on mount!
    updateChunkStreaming(0, 0);

    // Phase 5: 3D Saigon Tropical Rain Streak System (3,500 falling rain lines in 1 draw call!)
    const RAIN_COUNT = 3500;
    const rainPositions = new Float32Array(RAIN_COUNT * 6);
    const rainVelocities = new Float32Array(RAIN_COUNT);
    const RAIN_SPAN = 380;
    const RAIN_HEIGHT = 220;
    for (let i = 0; i < RAIN_COUNT; i++) {
      const rx = (Math.random() - 0.5) * RAIN_SPAN;
      const ry = Math.random() * RAIN_HEIGHT;
      const rz = (Math.random() - 0.5) * RAIN_SPAN;
      rainPositions[i * 6] = rx;
      rainPositions[i * 6 + 1] = ry;
      rainPositions[i * 6 + 2] = rz;
      rainPositions[i * 6 + 3] = rx - 0.6;
      rainPositions[i * 6 + 4] = ry - 6.5;
      rainPositions[i * 6 + 5] = rz - 0.3;
      rainVelocities[i] = 75 + Math.random() * 45;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xcbe8ff,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const rainLines = new THREE.LineSegments(rainGeo, rainMat);
    rainLines.frustumCulled = false;
    scene.add(rainLines);

    // Phase 6: Articulated GTA 5-Style 3D Saigon Protagonist + Motorbike & Supercar/Sedan/CSGT Garage
    const playerAvatar = createSaigonPlayerRig(characterIdRef.current);
    playerAvatar.root.visible = false;
    playerRigRef.current = playerAvatar;
    scene.add(playerAvatar.root);

    const carGarage = createSaigonCarGarageRig();
    carGarage.root.visible = false;
    carGarage.setActiveCar(vehicleIdRef.current);
    carGarageRef.current = carGarage;
    scene.add(carGarage.root);

    // Phase 10: GTA-Style 3D Glowing Mission Checkpoint Corona & Sky Light Beam!
    const missionBeacon = new THREE.Group();
    const beaconRingMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    const beaconRing = new THREE.Mesh(new THREE.RingGeometry(4.2, 5.8, 32), beaconRingMat);
    beaconRing.rotation.x = -Math.PI / 2;
    beaconRing.position.y = 0.7;
    const beaconBeamMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beaconBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 4.6, 180, 20, 1, true),
      beaconBeamMat
    );
    beaconBeam.position.y = 90.5;
    const beaconDiamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(2.4, 0),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    beaconDiamond.position.y = 8.5;
    missionBeacon.add(beaconRing, beaconBeam, beaconDiamond);
    missionBeacon.visible = false;
    scene.add(missionBeacon);

    // Phase 4/8: Real OSM Traffic Signals (Instanced Poles + Glowing Green / Yellow / Red Orbs)
    const MAX_SIGNALS = 1500;
    const poleMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.22, 0.28, 7.2, 5),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.5 }),
      MAX_SIGNALS
    );
    const orbGeo = new THREE.SphereGeometry(1.35, 8, 8);
    const greenOrbMesh = new THREE.InstancedMesh(orbGeo, new THREE.MeshBasicMaterial({ color: 0x22c55e }), MAX_SIGNALS);
    const yellowOrbMesh = new THREE.InstancedMesh(orbGeo, new THREE.MeshBasicMaterial({ color: 0xfacc15 }), MAX_SIGNALS);
    const redOrbMesh = new THREE.InstancedMesh(orbGeo, new THREE.MeshBasicMaterial({ color: 0xef4444 }), MAX_SIGNALS);
    poleMesh.count = greenOrbMesh.count = yellowOrbMesh.count = redOrbMesh.count = 0;
    poleMesh.frustumCulled =
      greenOrbMesh.frustumCulled =
      yellowOrbMesh.frustumCulled =
      redOrbMesh.frustumCulled =
        false;
    signalsGroup.add(poleMesh, greenOrbMesh, yellowOrbMesh, redOrbMesh);

    // Phase 8: Multi-Part Instanced Graph-Routed Saigon Traffic (Scooters+Riders, Sculpted Cars, Saigon Buses)
    const MAX_BIKES = 2000;
    const MAX_CARS = 500;
    const MAX_BUSES = 120;
    const initColor = new THREE.Color(0xffffff);

    const bikeBodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.32,
      metalness: 0.45,
    });
    const bikeRiderMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
    });
    const carBodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.62,
    });
    const carCabinMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.12,
      metalness: 0.88,
    });
    const carHeadlightMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
    const busBodyMat = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      roughness: 0.38,
      metalness: 0.25,
    });

    const bikeMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.74, 0.78, 1.98), bikeBodyMat, MAX_BIKES);
    const bikeRiderMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.46, 0.92, 0.42), bikeRiderMat, MAX_BIKES);
    const carMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.92, 0.76, 4.45), carBodyMat, MAX_CARS);
    const carCabinMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.56, 0.56, 2.25), carCabinMat, MAX_CARS);
    const carLightsMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.58, 0.18, 0.16), carHeadlightMat, MAX_CARS);
    const busMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.55, 2.95, 10.4), busBodyMat, MAX_BUSES);
    const busWindowMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 1.05, 8.8), carCabinMat, MAX_BUSES);

    bikeMesh.count =
      bikeRiderMesh.count =
      carMesh.count =
      carCabinMesh.count =
      carLightsMesh.count =
      busMesh.count =
      busWindowMesh.count =
        0;
    bikeMesh.setColorAt(0, initColor);
    bikeRiderMesh.setColorAt(0, initColor);
    carMesh.setColorAt(0, initColor);
    bikeMesh.frustumCulled =
      bikeRiderMesh.frustumCulled =
      carMesh.frustumCulled =
      carCabinMesh.frustumCulled =
      carLightsMesh.frustumCulled =
      busMesh.frustumCulled =
      busWindowMesh.frustumCulled =
        false;
    trafficGroup.add(
      bikeMesh,
      bikeRiderMesh,
      carMesh,
      carCabinMesh,
      carLightsMesh,
      busMesh,
      busWindowMesh
    );

    // Phase 7 & 9: Smooth Anatomical Multi-Part Instanced Vietnamese Street NPCs (6 Saigon Archetypes!)
    // Smooth organic Capsules + tapered Torso + oval Heads + Hair + Nón Lá + Shipper Delivery Bags
    const MAX_NPCS = 1000;
    const npcLegsMesh = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.16, 0.56, 6, 10),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
      MAX_NPCS
    );
    const npcTorsoMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.22, 0.17, 0.64, 12),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68 }),
      MAX_NPCS
    );
    const npcHeadMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.135, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xd9a47c, roughness: 0.62 }),
      MAX_NPCS
    );
    const npcNonLaMesh = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.42, 0.26, 14), // Iconic Vietnamese Nón Lá!
      new THREE.MeshStandardMaterial({ color: 0xe6c87a, roughness: 0.85 }),
      MAX_NPCS
    );
    const npcDeliveryMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.42, 0.46, 0.3), // Saigon Tech Shipper insulated thermal bag!
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 }),
      MAX_NPCS
    );
    npcLegsMesh.count =
      npcTorsoMesh.count =
      npcHeadMesh.count =
      npcNonLaMesh.count =
      npcDeliveryMesh.count =
        0;
    npcLegsMesh.setColorAt(0, initColor);
    npcTorsoMesh.setColorAt(0, initColor);
    npcDeliveryMesh.setColorAt(0, initColor);
    npcLegsMesh.frustumCulled =
      npcTorsoMesh.frustumCulled =
      npcHeadMesh.frustumCulled =
      npcNonLaMesh.frustumCulled =
      npcDeliveryMesh.frustumCulled =
        false;

    const MAX_STALLS = 300;
    const stallMesh = new THREE.InstancedMesh(
      new THREE.ConeGeometry(2.6, 1.6, 6), // Colorful Saigon sidewalk café umbrella / awning!
      new THREE.MeshStandardMaterial({
        color: 0xffedd5,
        emissive: 0xf97316,
        emissiveIntensity: 0.75,
        roughness: 0.6,
      }),
      MAX_STALLS
    );
    stallMesh.count = 0;
    stallMesh.frustumCulled = false;

    // Iconic Saigon Sidewalk Plastic Stools ("Ghế nhựa cóc" blue & red) around open sidewalk stalls!
    const MAX_STOOLS = MAX_STALLS * 4;
    const plasticStoolMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.24, 0.28, 0.44, 8),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }),
      MAX_STOOLS
    );
    plasticStoolMesh.count = 0;
    plasticStoolMesh.setColorAt(0, initColor);
    plasticStoolMesh.frustumCulled = false;

    npcsGroup.add(
      npcLegsMesh,
      npcTorsoMesh,
      npcHeadMesh,
      npcNonLaMesh,
      npcDeliveryMesh,
      stallMesh,
      plasticStoolMesh
    );

    // RAGE-Inspired Distant City Light Quads (3,200 sparkling 32x32 glow sprites across all 8 TP.HCM districts!)
    const lightCanvas = document.createElement("canvas");
    lightCanvas.width = 32;
    lightCanvas.height = 32;
    const lctx = lightCanvas.getContext("2d")!;
    const lg = lctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    lg.addColorStop(0, "rgba(255,255,255,1)");
    lg.addColorStop(0.35, "rgba(255,244,214,0.75)");
    lg.addColorStop(1, "rgba(255,200,120,0)");
    lctx.fillStyle = lg;
    lctx.fillRect(0, 0, 32, 32);
    const distantLightTex = new THREE.CanvasTexture(lightCanvas);

    const DISTANT_LIGHTS = 3200;
    const dlPos = new Float32Array(DISTANT_LIGHTS * 3);
    const dlCol = new Float32Array(DISTANT_LIGHTS * 3);
    const dlPalette = [
      new THREE.Color(0xfde68a), // Warm sodium street glow
      new THREE.Color(0xfbbf24), // Saigon amber neon
      new THREE.Color(0x7dd3fc), // Glass office cyan
      new THREE.Color(0xfca5a5), // Ruby taillight / rooftop beacon
      new THREE.Color(0xffffff), // Bright headlight dot
    ];
    let lSeed = 0x5A16_2026;
    const lRand = () => {
      lSeed = (lSeed * 1664525 + 1013904223) >>> 0;
      return lSeed / 0xffffffff;
    };
    for (let i = 0; i < DISTANT_LIGHTS; i++) {
      // Scatter realistically across the 93 km² 8-district TP.HCM footprint (X: -5200..4400, Z: -5400..3400)
      dlPos[i * 3] = -5200 + lRand() * 9600;
      dlPos[i * 3 + 1] = lRand() < 0.72 ? 5 + lRand() * 14 : 20 + lRand() * 88;
      dlPos[i * 3 + 2] = -5400 + lRand() * 8800;
      const c = dlPalette[i % dlPalette.length];
      dlCol[i * 3] = c.r;
      dlCol[i * 3 + 1] = c.g;
      dlCol[i * 3 + 2] = c.b;
    }
    const dlGeo = new THREE.BufferGeometry();
    dlGeo.setAttribute("position", new THREE.BufferAttribute(dlPos, 3));
    dlGeo.setAttribute("color", new THREE.BufferAttribute(dlCol, 3));
    const distantLightsMat = new THREE.PointsMaterial({
      size: 22,
      map: distantLightTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const distantLightsPoints = new THREE.Points(dlGeo, distantLightsMat);
    distantLightsPoints.frustumCulled = false;
    scene.add(distantLightsPoints);

    // GTA V Drift Effects: Persistent Black Asphalt Skidmarks (280 quads) + Billowing Tire Smoke (120 puffs)!
    const MAX_SKIDS = 280;
    const skidMesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.32, 1.35),
      new THREE.MeshBasicMaterial({
        color: 0x090d14,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      }),
      MAX_SKIDS
    );
    skidMesh.count = 0;
    skidMesh.frustumCulled = false;
    scene.add(skidMesh);
    let skidHead = 0;
    let skidCount = 0;

    const MAX_SMOKE = 120;
    const smokeMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.45, 7, 6),
      new THREE.MeshBasicMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
      MAX_SMOKE
    );
    smokeMesh.count = 0;
    smokeMesh.frustumCulled = false;
    scene.add(smokeMesh);
    const smokePool: { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }[] =
      Array.from({ length: MAX_SMOKE }, () => ({ x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, life: 0 }));
    let smokeHead = 0;
    let lastDriftMarkMs = 0;

    // GTA V 3D Glowing Street GPS Turn-by-Turn Route Ribbon!
    const gpsRouteMat = new THREE.LineBasicMaterial({
      color: 0xc084fc, // Iconic GTA V Purple/Violet GPS Route!
      transparent: true,
      opacity: 0.92,
    });
    const gpsRouteGeo = new THREE.BufferGeometry();
    const gpsRouteLine = new THREE.Line(gpsRouteGeo, gpsRouteMat);
    gpsRouteLine.visible = false;
    gpsRouteLine.frustumCulled = false;
    scene.add(gpsRouteLine);
    let renderedGpsVersion = -1;

    // Phase 9: Live Traffic Congestion Heatmap Overlay Ribbons (Green -> Amber -> Crimson)
    const MAX_HEAT = 320;
    const heatMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 0.45, 7.5),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72 }),
      MAX_HEAT
    );
    heatMesh.count = 0;
    heatMesh.setColorAt(0, initColor);
    heatMesh.frustumCulled = false;
    heatmapGroup.add(heatMesh);

    // Urban Planner Road-Closure Hazard Rings
    const MAX_CLOSURES = 32;
    const closureMesh = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.85, 1.0, 32),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
      MAX_CLOSURES
    );
    closureMesh.count = 0;
    closureMesh.frustumCulled = false;
    closuresGroup.add(closureMesh);

    const pressedKeys = new Set<string>();
    const camOrbit = {
      yawOffset: 0,
      pitch: 0.24,
      zoom: 1.0,
      dragging: false,
      lastX: 0,
      lastY: 0,
      lastInteractMs: 0,
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (
        controlModeRef.current !== "observer" &&
        (e.code === "Space" ||
          e.code === "ArrowUp" ||
          e.code === "ArrowDown" ||
          e.code === "ArrowLeft" ||
          e.code === "ArrowRight")
      ) {
        e.preventDefault();
      }
      // GTA 5 'C' shortcut: instant Front-Face / Rear Chase flip!
      if (controlModeRef.current !== "observer" && e.code === "KeyC" && !e.repeat) {
        const norm = Math.atan2(Math.sin(camOrbit.yawOffset), Math.cos(camOrbit.yawOffset));
        camOrbit.yawOffset = Math.abs(norm) > 1.5 ? 0 : Math.PI;
        camOrbit.pitch = Math.abs(norm) > 1.5 ? 0.24 : 0.14;
        camOrbit.lastInteractMs = performance.now();
      }
      pressedKeys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => pressedKeys.delete(e.code);
    const onBlur = () => {
      pressedKeys.clear();
      camOrbit.dragging = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    const raycaster = new THREE.Raycaster();
    const pointerDownPos = { x: 0, y: 0 };
    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos.x = e.clientX;
      pointerDownPos.y = e.clientY;
      if (controlModeRef.current !== "observer" && (e.button === 0 || e.button === 2)) {
        camOrbit.dragging = true;
        camOrbit.lastX = e.clientX;
        camOrbit.lastY = e.clientY;
        camOrbit.lastInteractMs = performance.now();
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!camOrbit.dragging || controlModeRef.current === "observer") return;
      const dx = e.clientX - camOrbit.lastX;
      const dy = e.clientY - camOrbit.lastY;
      camOrbit.lastX = e.clientX;
      camOrbit.lastY = e.clientY;
      camOrbit.yawOffset -= dx * 0.0085;
      camOrbit.pitch = THREE.MathUtils.clamp(camOrbit.pitch + dy * 0.0065, 0.03, 1.15);
      camOrbit.lastInteractMs = performance.now();
    };
    const onPointerUp = (e: PointerEvent) => {
      camOrbit.dragging = false;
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
        if (closureToolRef.current) {
          onPlaceRoadClosure(p.x, p.z);
        } else {
          reticle.position.set(p.x, 1.0, p.z);
          reticle.visible = true;
          onSelectPoint({
            x: p.x,
            z: p.z,
            cx: Math.floor(p.x / 256),
            cz: Math.floor(p.z / 256),
          });
        }
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (controlModeRef.current === "observer") return;
      e.preventDefault();
      camOrbit.zoom = THREE.MathUtils.clamp(camOrbit.zoom + e.deltaY * 0.0008, 0.42, 2.2);
      camOrbit.lastInteractMs = performance.now();
    };
    const onContextMenu = (e: MouseEvent) => {
      if (controlModeRef.current !== "observer") e.preventDefault();
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    renderer.domElement.addEventListener("contextmenu", onContextMenu);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    let animId = 0;
    let lastTime = performance.now();
    let frameCount = 0;
    let fpsTimer = lastTime;
    let playerHudTimer = lastTime;
    let lastRedLightViolationMs = 0;
    let lastViolatedNodeId = -1;
    let lastWaypointHitMs = 0;
    let lastNearbyKey = "";
    const dummy = new THREE.Object3D();
    const renderPeds: (PedestrianSnapshotDto & { pose?: CrowdPose; headYaw?: number })[] = [];
    /** Positions `dummy` for one NPC body part according to its pose (yaw first, then pitch). */
    const placeNpcPart = (
      x: number,
      z: number,
      yaw: number,
      pose: CrowdPose,
      partY: number,
      bobY: number,
      headYaw?: number
    ) => {
      const t = partTransform(x, z, yaw, pose, partY, headYaw);
      dummy.position.set(t.x, t.y + (pose === "walk" ? bobY : 0), t.z);
      dummy.rotation.set(t.pitch, t.yaw, 0, "YXZ");
    };
    const fwd = new THREE.Vector3();
    const right = new THREE.Vector3();
    const tmpCol = new THREE.Color();

    const skyDay = new THREE.Color(0x82c7f7);
    const skyStorm = new THREE.Color(0x3a495c);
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

      const mode = controlModeRef.current;
      const activeVehicle = vehicleIdRef.current;
      const weather = weatherRef.current;
      const rain = weather.rain_intensity;
      const wetness = weather.road_wetness;

      const hour = (secondsOfDayRef.current / 3600) % 24;
      const sunAngle = ((hour - 6) / 12) * Math.PI;
      const sunElev = Math.sin(sunAngle);
      let nightFactor = 0;
      if (sunElev > 0.25) {
        nightFactor = 0.0;
      } else if (sunElev > -0.1) {
        const t = (sunElev + 0.1) / 0.35;
        nightFactor = 1.0 - t;
      } else {
        nightFactor = 1.0;
      }

      // === PHASE 6: PLAYER GTA 5 DRIVING (MOTORBIKE / TURISMO R / SAIGON GT / PATROL) & WALK MODE ===
      controls.enabled = mode === "observer";
      if (mode !== "observer") {
        const ps = playerStateRef.current;
        const isWalking = mode === "walk";
        const isCar = mode === "vehicle" && activeVehicle !== "motorbike";
        const spec = SAIGON_VEHICLE_SPECS[activeVehicle];

        const baseMaxSpeed = isWalking ? 5.6 : spec.maxSpeedMs * (1 - wetness * 0.1);
        // Optional player-enabled urban speed lock: 60 km/h (16.67 m/s)
        const maxSpeed = isWalking
          ? baseMaxSpeed
          : speedLimiterRef.current
            ? Math.min(baseMaxSpeed, 60 / 3.6)
            : baseMaxSpeed;
        const accel = isWalking ? 18.0 : spec.accel;
        const turnRate = isWalking ? 3.2 : spec.turnRate;

        const throttle =
          (pressedKeys.has("KeyW") || pressedKeys.has("ArrowUp") ? 1 : 0) -
          (pressedKeys.has("KeyS") || pressedKeys.has("ArrowDown") ? 1 : 0);
        const steer =
          (pressedKeys.has("KeyA") || pressedKeys.has("ArrowLeft") ? 1 : 0) -
          (pressedKeys.has("KeyD") || pressedKeys.has("ArrowRight") ? 1 : 0);
        const braking = pressedKeys.has("Space");
        const wantsNitro =
          !isWalking &&
          !speedLimiterRef.current &&
          (pressedKeys.has("ShiftLeft") || pressedKeys.has("ShiftRight")) &&
          throttle > 0 &&
          !braking &&
          ps.nitro > 2;

        if (wantsNitro) {
          ps.nitro = Math.max(0, ps.nitro - dt * 28);
        } else {
          ps.nitro = Math.min(100, ps.nitro + dt * 16);
        }

        let nextX = ps.x;
        let nextZ = ps.z;
        if (isWalking) {
          if (braking) {
            ps.speed *= Math.max(0, 1 - dt * 6.8);
          } else if (throttle !== 0) {
            const mult = pressedKeys.has("ShiftLeft") ? 1.45 : 1.0;
            ps.speed = THREE.MathUtils.clamp(
              ps.speed + throttle * 18.0 * mult * dt,
              -maxSpeed * 0.35,
              maxSpeed * mult
            );
          } else {
            ps.speed *= Math.max(0, 1 - dt * 3.4);
          }
          ps.yaw += steer * 3.2 * dt;
          ps.vx = Math.sin(ps.yaw) * ps.speed;
          ps.vz = Math.cos(ps.yaw) * ps.speed;
          ps.pitch = 0;
          ps.roll = 0;
          ps.lean = 0;
          ps.isDrifting = false;
          ps.driftIntensity = 0;
          ps.gear = 1;
          ps.rpm = 0.16;
          nextX = ps.x + ps.vx * dt;
          nextZ = ps.z + ps.vz * dt;
        } else {
          // GTA V `handling.meta` Slip-Angle Drift, 6-Speed Gearbox RPM & Suspension Solver!
          const speedCapMs = speedLimiterRef.current ? 60 / 3.6 : null;
          stepVehicleHandling(
            ps,
            activeVehicle,
            {
              throttle,
              steer,
              handbrake: braking,
              nitroActive: wantsNitro,
              wetness,
              speedCapMs,
            },
            dt
          );
          ps.lean = ps.roll;
          nextX = ps.x + ps.vx * dt;
          nextZ = ps.z + ps.vz * dt;

          // Spawn GTA V Rear-Wheel Tire Smoke & Black Asphalt Skidmarks when Drifting!
          if (ps.isDrifting && now - lastDriftMarkMs > 32) {
            lastDriftMarkMs = now;
            const sinY = Math.sin(ps.yaw);
            const cosY = Math.cos(ps.yaw);
            for (const side of [-0.88, 0.88]) {
              const wx = ps.x - sinY * 1.4 + cosY * side;
              const wz = ps.z - cosY * 1.4 - sinY * side;

              // Persistent dark rubber skidmark quad on asphalt
              dummy.position.set(wx, 0.46, wz);
              dummy.rotation.set(-Math.PI / 2, 0, -ps.yaw);
              dummy.scale.set(1, 1, 1);
              dummy.updateMatrix();
              skidMesh.setMatrixAt(skidHead, dummy.matrix);
              skidHead = (skidHead + 1) % MAX_SKIDS;
              skidCount = Math.min(MAX_SKIDS, skidCount + 1);
              skidMesh.count = skidCount;
              skidMesh.instanceMatrix.needsUpdate = true;

              // Billowing rear tire smoke puff
              const sp = smokePool[smokeHead];
              smokeHead = (smokeHead + 1) % MAX_SMOKE;
              sp.x = wx;
              sp.y = 0.6;
              sp.z = wz;
              sp.vx = (Math.random() - 0.5) * 1.6 - ps.vx * 0.12;
              sp.vy = 1.4 + Math.random() * 1.1;
              sp.vz = (Math.random() - 0.5) * 1.6 - ps.vz * 0.12;
              sp.life = 1.0;
            }
          }
        }

        const radius = isWalking ? 0.55 : spec.collisionRadius;

        // Exact 2D polygon wall-sliding collision (with safe escape if ever overlapping)
        const alreadyInside = colliderGrid ? colliderGrid.collides(ps.x, ps.z, radius) : false;
        if (alreadyInside || !colliderGrid || !colliderGrid.collides(nextX, ps.z, radius)) {
          ps.x = nextX;
        } else {
          ps.vx *= 0.25;
          ps.speed *= 0.42;
        }
        if (alreadyInside || !colliderGrid || !colliderGrid.collides(ps.x, nextZ, radius)) {
          ps.z = nextZ;
        } else {
          ps.vz *= 0.25;
          ps.speed *= 0.42;
        }

        if (isCar) {
          playerAvatar.root.visible = false;
          playerAvatar.headlight.intensity = 0;
          carGarage.root.visible = true;
          carGarage.root.position.set(ps.x, 0.42, ps.z);
          carGarage.root.rotation.set(ps.pitch, ps.yaw, ps.roll, "YXZ");
          carGarage.updateAnimation(
            activeVehicle,
            ps.speed,
            steer,
            braking,
            wantsNitro,
            nightFactor,
            rain,
            dt,
            now * 0.001
          );
        } else {
          carGarage.root.visible = false;
          carGarage.headlight.intensity = 0;
          playerAvatar.root.visible = true;
          playerAvatar.root.position.set(ps.x, 0.45, ps.z);
          playerAvatar.root.rotation.set(ps.pitch, ps.yaw, ps.lean, "YXZ");
          playerAvatar.updateAnimation(
            isWalking ? "walk" : "motorbike",
            ps.speed,
            steer,
            dt,
            now * 0.001
          );
          playerAvatar.headlight.intensity = isWalking ? 0 : 12 + nightFactor * 28 + rain * 15;
        }

        // Dynamic GTA 5 Speed FOV kick (52 deg -> up to 68 deg at hypercar Nitro speed!)
        const targetFov = 52 + Math.min(16, (Math.abs(ps.speed) / 68) * 14 + (wantsNitro ? 4.5 : 0));
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
          camera.updateProjectionMatrix();
        }

        // True GTA 5 360-degree Free-Orbit Chase Camera!
        // Drag mouse to spin 360° around character face or car; scroll wheel to zoom in/out; press C to flip front/back.
        // Auto-centers gently behind vehicle ONLY while moving forward & untouched for > 3s!
        if (!camOrbit.dragging && Math.abs(ps.speed) > 2.2 && now - camOrbit.lastInteractMs > 3000) {
          const normYaw = Math.atan2(Math.sin(camOrbit.yawOffset), Math.cos(camOrbit.yawOffset));
          camOrbit.yawOffset = normYaw * Math.max(0, 1 - dt * 2.4);
          camOrbit.pitch += (0.24 - camOrbit.pitch) * Math.min(1, dt * 2.0);
        }

        const baseDist = isWalking ? 3.8 : spec.camBack + (wantsNitro ? 0.9 : 0);
        const orbitDist = baseDist * camOrbit.zoom;
        const totalYaw = ps.yaw + camOrbit.yawOffset;
        const horizDist = Math.cos(camOrbit.pitch) * orbitDist;
        const focusY = isWalking ? 1.72 : isCar ? 1.3 : 1.55;

        const desiredCam = new THREE.Vector3(
          ps.x - Math.sin(totalYaw) * horizDist,
          Math.max(0.85, focusY + Math.sin(camOrbit.pitch) * orbitDist),
          ps.z - Math.cos(totalYaw) * horizDist
        );

        // Look straight at face/car when inspecting from front/side; look slightly down-road when chasing from behind
        const alignBehind = Math.max(0, Math.cos(camOrbit.yawOffset));
        const forwardLook = alignBehind * (isWalking ? 1.8 : 4.5) * Math.min(1, Math.abs(ps.speed) / 4);
        const desiredLook = new THREE.Vector3(
          ps.x + Math.sin(ps.yaw) * forwardLook,
          focusY,
          ps.z + Math.cos(ps.yaw) * forwardLook
        );

        const camLerp = camOrbit.dragging ? Math.min(1, dt * 22) : Math.min(1, dt * 11);
        camera.position.lerp(desiredCam, camLerp);
        controls.target.lerp(desiredLook, Math.min(1, dt * 14));
        camera.lookAt(controls.target);

        // Local crowd around the player (walk / vehicle modes only)
        crowdActive = true;
        crowdPeds = crowd.step({
          dt,
          nowSec: now / 1000,
          player: {
            x: ps.x,
            z: ps.z,
            yaw: ps.yaw,
            speed: ps.speed,
            mode: isWalking ? "walk" : "vehicle",
            collisionRadius: isWalking ? 0.5 : spec.collisionRadius,
          },
          hour: secondsOfDayRef.current / 3600,
          rain: weatherRef.current.rain_intensity,
          signals: signalsRef.current,
          stalls: stallsRef.current,
          hornPressed: pressedKeys.has("KeyH"),
        }).peds;

        if (now - playerHudTimer > 100) {
          playerHudTimer = now;
          const speedKmh = Math.hypot(ps.vx, ps.vz) * 3.6;
          onPlayerTelemetry({
            speedKmh,
            x: ps.x,
            z: ps.z,
            headingDeg: (((ps.yaw * 180) / Math.PI) % 360 + 360) % 360,
            nitroPct: Math.round(ps.nitro),
            nitroActive: wantsNitro,
            gear: ps.gear,
            rpm: ps.rpm,
            isDrifting: ps.isDrifting,
            driftIntensity: ps.driftIntensity,
          });

          // Live Vietnam Traffic Law Compliance Check (Luật TTATGTĐB 2024 & NĐ 168/2024/NĐ-CP)
          if (!isWalking && speedKmh > 12) {
            // Check Red-Light crossing on live OSM traffic signals (no speeding penalty in free-roam)
            if (now - lastRedLightViolationMs > 8500) {
              const liveSigs = signalsRef.current;
              for (let si = 0; si < liveSigs.length; si++) {
                const sig = liveSigs[si];
                if (sig.light === 2 && sig.node_id !== lastViolatedNodeId) {
                  const d2 = (sig.x - ps.x) * (sig.x - ps.x) + (sig.z - ps.z) * (sig.z - ps.z);
                  if (d2 < 81) {
                    lastRedLightViolationMs = now;
                    lastViolatedNodeId = sig.node_id;
                    onViolationRef.current({
                      type: "red_light",
                      pointsDeducted: 4,
                      fineVnd: isCar ? 19_000_000 : 5_000_000,
                      title: isCar
                        ? "Vượt đèn đỏ (Ô tô): -4 điểm GPLX · Phạt 19 triệu đ"
                        : "Vượt đèn đỏ (Xe máy): -4 điểm GPLX · Phạt 5 triệu đ",
                      legalRef: "Nghị định 168/2024/NĐ-CP · Luật TTATGTĐB 2024",
                    });
                    break;
                  }
                }
              }
            }
          }

          // Phase 10: Check Active Mission Checkpoint Completion (< 24m)
          const wp = missionWaypointRef.current;
          if (wp && now - lastWaypointHitMs > 1800) {
            const distWp = Math.hypot(wp.x - ps.x, wp.z - ps.z);
            if (distWp < 24) {
              lastWaypointHitMs = now;
              onReachWaypointRef.current();
            }
          }

          // Phase 10: Detect Nearest Saigon Sidewalk Stall (<= 16m) or Vietnamese NPC (<= 10m) for [E] Interaction!
          let best: NearbyInteractable | null = null;
          const liveStalls = stallsRef.current;
          for (let si = 0; si < liveStalls.length; si++) {
            const st = liveStalls[si];
            const d = Math.hypot(st.x - ps.x, st.z - ps.z);
            if (d <= 16 && (!best || d < best.distM)) {
              best = { kind: "stall", id: st.id, x: st.x, z: st.z, distM: d, stallKind: st.shift };
            }
          }
          // Server pedestrians are hidden near the player while the local crowd is active
          if (!best && !crowdActive) {
            const livePeds = pedestriansRef.current;
            for (let pi = 0; pi < livePeds.length; pi++) {
              const pd = livePeds[pi];
              const d = Math.hypot(pd.x - ps.x, pd.z - ps.z);
              if (d <= 10.5 && (!best || d < best.distM)) {
                best = {
                  kind: "npc",
                  id: pd.id,
                  x: pd.x,
                  z: pd.z,
                  distM: d,
                  archetype: pd.archetype ?? pd.id % 6,
                };
              }
            }
          }
          if (!best) {
            const cn = crowd.nearestNpc(ps.x, ps.z, 10.5);
            if (cn) {
              best = {
                kind: "npc",
                id: cn.id,
                x: cn.x,
                z: cn.z,
                distM: Math.hypot(cn.x - ps.x, cn.z - ps.z),
                archetype: cn.archetype,
              };
            }
          }
          const nextKey = best ? `${best.kind}:${best.id}` : "";
          if (nextKey !== lastNearbyKey) {
            lastNearbyKey = nextKey;
            onNearbyRef.current(best);
          }
        }
      } else {
        if (crowdActive) {
          crowd.reset();
          crowdActive = false;
          crowdPeds = [];
        }
        if (lastNearbyKey !== "") {
          lastNearbyKey = "";
          onNearbyRef.current(null);
        }
        playerAvatar.root.visible = false;
        playerAvatar.headlight.intensity = 0;
        carGarage.root.visible = false;
        carGarage.headlight.intensity = 0;
        if (Math.abs(camera.fov - 52) > 0.05) {
          camera.fov += (52 - camera.fov) * Math.min(1, dt * 6);
          camera.updateProjectionMatrix();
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
      }

      // === ANIMATE BILLOWING TIRE DRIFT SMOKE ===
      let activeSmoke = 0;
      for (let i = 0; i < MAX_SMOKE; i++) {
        const sp = smokePool[i];
        if (sp.life <= 0) continue;
        sp.life -= dt * 1.15;
        if (sp.life <= 0) continue;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.z += sp.vz * dt;
        const sc = (1.6 - sp.life * 0.85) * 1.35;
        dummy.position.set(sp.x, sp.y, sp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(sc, sc * 0.72, sc);
        dummy.updateMatrix();
        smokeMesh.setMatrixAt(activeSmoke++, dummy.matrix);
      }
      smokeMesh.count = activeSmoke;
      if (activeSmoke > 0) smokeMesh.instanceMatrix.needsUpdate = true;

      // === SYNC 3D TURN-BY-TURN A* GPS ROUTE RIBBON ===
      if (renderedGpsVersion !== gpsRouteVersionRef.current) {
        renderedGpsVersion = gpsRouteVersionRef.current;
        const pts = gpsRouteRef.current;
        if (pts && pts.length >= 2) {
          const verts = new Float32Array(pts.length * 3);
          for (let i = 0; i < pts.length; i++) {
            verts[i * 3] = pts[i][0];
            verts[i * 3 + 1] = 0.72;
            verts[i * 3 + 2] = pts[i][1];
          }
          gpsRouteGeo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
          gpsRouteGeo.computeBoundingSphere();
          gpsRouteLine.visible = true;
        } else {
          gpsRouteLine.visible = false;
        }
      }

      // === PHASE 10: ANIMATE 3D MISSION CHECKPOINT BEACON ===
      const activeWp = missionWaypointRef.current;
      if (activeWp) {
        missionBeacon.visible = true;
        missionBeacon.position.set(activeWp.x, 0, activeWp.z);
        beaconRingMat.color.set(activeWp.color);
        beaconBeamMat.color.set(activeWp.color);
        const pulse = 1 + Math.sin(now * 0.005) * 0.14;
        beaconRing.scale.set(pulse, pulse, 1);
        beaconDiamond.rotation.y = now * 0.0022;
        beaconDiamond.position.y = 8.5 + Math.sin(now * 0.004) * 1.4;
      } else {
        missionBeacon.visible = false;
      }

      // === PHASE 5: TROPICAL 24H SKY, WET ASPHALT & 3D MONSOON RAIN ===
      sunLight.position.set(Math.cos(sunAngle) * 1400, Math.max(100, sunElev * 1500), 420);

      if (sunElev > 0.25) {
        curSky.copy(skyDay).lerp(skyStorm, rain * 0.78);
        sunLight.intensity = (2.0 + sunElev * 0.65) * (1 - rain * 0.58);
        sunLight.color.setHex(0xfff7e6);
        hemiLight.intensity = 0.98 - rain * 0.3;
      } else if (sunElev > -0.1) {
        const t = (sunElev + 0.1) / 0.35;
        curSky.lerpColors(skyNight, skySunset, t).lerp(skyStorm, rain * 0.5);
        sunLight.intensity = Math.max(0.3, t * 1.7 * (1 - rain * 0.45));
        sunLight.color.setHex(0xffb074);
        hemiLight.intensity = 0.42 + t * 0.45;
      } else {
        curSky.copy(skyNight);
        sunLight.intensity = 0.38;
        sunLight.color.setHex(0x6495ed);
        hemiLight.intensity = 0.36;
      }

      scene.background = curSky;
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(curSky);
        scene.fog.density = 0.00012 + rain * 0.00048;
      }
      groundMat.color.lerpColors(groundDay, groundNight, Math.min(1, nightFactor + wetness * 0.3));
      groundMat.roughness = 0.92 - wetness * 0.45;

      if (roadsMat) {
        // Mirror-wet Saigon rain asphalt reflections across base + all streamed chunks!
        roadsMat.roughness = 0.86 - wetness * 0.74;
        roadsMat.metalness = 0.06 + wetness * 0.52;
      }
      buildingWallMat.emissiveIntensity = Math.max(nightFactor * 1.6, rain * 0.45);
      shopSignMat.emissiveIntensity = 0.28 + nightFactor * 1.35 + rain * 0.35;
      if (lampBulbMat) {
        lampBulbMat.emissiveIntensity = nightFactor * 2.2 + rain * 0.4;
      }
      // RAGE HDR Bloom & Distant Horizon Light Quads scale seamlessly with dusk/night!
      bloomPass.strength = 0.08 + nightFactor * 0.52 + rain * 0.14;
      bloomPass.threshold = 0.92 - nightFactor * 0.22;
      distantLightsMat.opacity = Math.min(0.88, nightFactor * 0.88 + rain * 0.12);
      carLightsMesh.visible = true;

      // Phase 11: Update 256m Spatial Chunk Streamer around active player or observer focus
      if (mode !== "observer") {
        updateChunkStreaming(playerStateRef.current.x, playerStateRef.current.z);
      } else {
        updateChunkStreaming(controls.target.x, controls.target.z);
      }

      // Animate 3D rain streaks around active camera
      if (rain > 0.04) {
        rainLines.visible = true;
        rainMat.opacity = Math.min(0.68, rain * 0.68);
        rainLines.position.set(camera.position.x, Math.max(0, camera.position.y - 90), camera.position.z);
        const arr = rainGeo.getAttribute("position") as THREE.BufferAttribute;
        const posArr = arr.array as Float32Array;
        const speedScale = 0.7 + rain * 0.8;
        for (let i = 0; i < RAIN_COUNT; i++) {
          const drop = rainVelocities[i] * speedScale * dt;
          let y = posArr[i * 6 + 1] - drop;
          if (y < -20) y += RAIN_HEIGHT;
          posArr[i * 6 + 1] = y;
          posArr[i * 6 + 4] = y - (4.5 + rain * 4.5);
        }
        arr.needsUpdate = true;
      } else {
        rainLines.visible = false;
      }

      // === LIVE SIGNALS ===
      const sigs = signalsRef.current;
      let pi = 0, gi = 0, yi = 0, ri = 0;
      for (let i = 0; i < sigs.length && pi < MAX_SIGNALS; i++) {
        const s = sigs[i];
        dummy.position.set(s.x, 3.6, s.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleMesh.setMatrixAt(pi++, dummy.matrix);

        dummy.position.set(s.x, 7.6, s.z);
        dummy.updateMatrix();
        if (s.light === 0 && gi < MAX_SIGNALS) greenOrbMesh.setMatrixAt(gi++, dummy.matrix);
        else if (s.light === 1 && yi < MAX_SIGNALS) yellowOrbMesh.setMatrixAt(yi++, dummy.matrix);
        else if (ri < MAX_SIGNALS) redOrbMesh.setMatrixAt(ri++, dummy.matrix);
      }
      poleMesh.count = pi;
      greenOrbMesh.count = gi;
      yellowOrbMesh.count = yi;
      redOrbMesh.count = ri;
      if (pi > 0) poleMesh.instanceMatrix.needsUpdate = true;
      if (gi > 0) greenOrbMesh.instanceMatrix.needsUpdate = true;
      if (yi > 0) yellowOrbMesh.instanceMatrix.needsUpdate = true;
      if (ri > 0) redOrbMesh.instanceMatrix.needsUpdate = true;

      // === LIVE MULTI-PART 3D SAIGON VEHICLES (Scooters+Riders, Sculpted Cars, Saigon Buses) ===
      const vehicles = vehiclesRef.current;
      const carPalette = [
        0xf8fafc, // Pearl White (common Saigon SUV/sedan)
        0x00b4a6, // Xanh SM EV Taxi Teal!
        0x1e293b, // Executive Graphite
        0xb91c1c, // Crimson Red
        0x1d4ed8, // Metallic Cobalt Sport
        0xd4d4d8, // Silver Sedan
        0xf59e0b, // Saigon Gold / Sport Coupe
        0x16a34a, // Mai Linh Taxi Green
      ];
      const bikeBodyPalette = [0xdc2626, 0x1e293b, 0x2563eb, 0xf8fafc, 0x059669, 0xd97706];
      const riderJacketPalette = [0x10b981, 0xf97316, 0x334155, 0x38bdf8, 0xf43f5e, 0xe2e8f0];

      let bi = 0, ci = 0, bu = 0;
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        if (v.kind === "motorbike" && bi < MAX_BIKES) {
          dummy.position.set(v.x, 0.82, v.z);
          dummy.rotation.set(0, v.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          bikeMesh.setMatrixAt(bi, dummy.matrix);
          tmpCol.setHex(bikeBodyPalette[v.id % bikeBodyPalette.length]);
          bikeMesh.setColorAt(bi, tmpCol);

          dummy.position.set(v.x - Math.sin(v.yaw) * 0.14, 1.56, v.z - Math.cos(v.yaw) * 0.14);
          dummy.updateMatrix();
          bikeRiderMesh.setMatrixAt(bi, dummy.matrix);
          tmpCol.setHex(riderJacketPalette[v.id % riderJacketPalette.length]);
          bikeRiderMesh.setColorAt(bi, tmpCol);
          bi++;
        } else if (v.kind === "car" && ci < MAX_CARS) {
          dummy.position.set(v.x, 0.86, v.z);
          dummy.rotation.set(0, v.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          carMesh.setMatrixAt(ci, dummy.matrix);
          tmpCol.setHex(carPalette[v.id % carPalette.length]);
          carMesh.setColorAt(ci, tmpCol);

          // Tinted greenhouse cabin offset slightly back
          dummy.position.set(v.x - Math.sin(v.yaw) * 0.22, 1.44, v.z - Math.cos(v.yaw) * 0.22);
          dummy.updateMatrix();
          carCabinMesh.setMatrixAt(ci, dummy.matrix);

          // Front LED headlights bar
          dummy.position.set(v.x + Math.sin(v.yaw) * 2.24, 0.92, v.z + Math.cos(v.yaw) * 2.24);
          dummy.updateMatrix();
          carLightsMesh.setMatrixAt(ci, dummy.matrix);
          ci++;
        } else if (v.kind === "bus" && bu < MAX_BUSES) {
          dummy.position.set(v.x, 1.95, v.z);
          dummy.rotation.set(0, v.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          busMesh.setMatrixAt(bu, dummy.matrix);

          dummy.position.set(v.x, 2.38, v.z);
          dummy.updateMatrix();
          busWindowMesh.setMatrixAt(bu, dummy.matrix);
          bu++;
        }
      }
      bikeMesh.count = bikeRiderMesh.count = bi;
      carMesh.count = carCabinMesh.count = carLightsMesh.count = ci;
      busMesh.count = busWindowMesh.count = bu;
      if (bi > 0) {
        bikeMesh.instanceMatrix.needsUpdate = true;
        bikeRiderMesh.instanceMatrix.needsUpdate = true;
        if (bikeMesh.instanceColor) bikeMesh.instanceColor.needsUpdate = true;
        if (bikeRiderMesh.instanceColor) bikeRiderMesh.instanceColor.needsUpdate = true;
      }
      if (ci > 0) {
        carMesh.instanceMatrix.needsUpdate = true;
        carCabinMesh.instanceMatrix.needsUpdate = true;
        carLightsMesh.instanceMatrix.needsUpdate = true;
        if (carMesh.instanceColor) carMesh.instanceColor.needsUpdate = true;
      }
      if (bu > 0) {
        busMesh.instanceMatrix.needsUpdate = true;
        busWindowMesh.instanceMatrix.needsUpdate = true;
      }

      // === PHASE 7 & 9: MULTI-PART VIETNAMESE STREET NPCs & SIDEWALK STALLS ===
      // Server pedestrians far from the player + the local crowd around the player
      renderPeds.length = 0;
      const serverPeds = pedestriansRef.current;
      const crowdR2 = crowd.radiusM * crowd.radiusM;
      const cpx = playerStateRef.current.x;
      const cpz = playerStateRef.current.z;
      for (let k = 0; k < serverPeds.length; k++) {
        const sp = serverPeds[k];
        if (crowdActive && (sp.x - cpx) * (sp.x - cpx) + (sp.z - cpz) * (sp.z - cpz) <= crowdR2) continue;
        renderPeds.push(sp);
      }
      for (let k = 0; k < crowdPeds.length; k++) renderPeds.push(crowdPeds[k]);
      const peds = renderPeds;
      const pedCount = Math.min(peds.length, MAX_NPCS);
      let nonLaCount = 0;
      let shipperCount = 0;

      for (let i = 0; i < pedCount; i++) {
        const p = peds[i];
        const yaw = p.yaw ?? 0;
        const arch = p.archetype ?? (p.id % 6);
        const isRaincoat = p.activity === 3;
        const pose: CrowdPose = p.pose ?? (p.activity === 4 ? "sit" : "walk");
        const bob = p.activity === 2 || pose !== "walk" ? 0 : Math.abs(Math.sin(now * 0.0085 + p.id)) * 0.1;

        // 1. Legs / Lower Ao Dai
        placeNpcPart(p.x, p.z, yaw, pose, PART_HEIGHTS.legs, bob * 0.4);
        dummy.scale.set(1, pose === "sit" ? 0.55 : 1, 1);
        dummy.updateMatrix();
        npcLegsMesh.setMatrixAt(i, dummy.matrix);
        const legHex = isRaincoat
          ? 0x3b82f6
          : arch === PATROL_ARCHETYPE
            ? 0x1e3a5f // Fictional simulated traffic patrol: navy trousers
            : arch === 3
            ? 0xf8fafc // White flowing Ao Dai trousers
            : arch === 0
              ? 0x1e293b // District 1 dark office slacks
              : arch === 4
                ? 0x2563eb // Streetwear denim
                : 0x334155;
        tmpCol.setHex(legHex);
        npcLegsMesh.setColorAt(i, tmpCol);

        // 2. Torso / Vietnamese Outfit (or Saigon Poncho Raincoat in monsoon!)
        placeNpcPart(p.x, p.z, yaw, pose, PART_HEIGHTS.torso, bob);
        dummy.scale.set(isRaincoat ? 1.22 : 1.0, 1.0, isRaincoat ? 1.22 : 1.0);
        dummy.updateMatrix();
        npcTorsoMesh.setMatrixAt(i, dummy.matrix);
        const torsoHex = isRaincoat
          ? p.id % 2 === 0
            ? 0x60a5fa
            : 0xa78bfa // Saigon blue/violet raincoat!
          : arch === PATROL_ARCHETYPE
            ? 0xa3e635 // Fictional patrol: lime reflective vest (no real uniform / insignia)
            : arch === 0
            ? p.id % 2 === 0
              ? 0xf8fafc
              : 0xbae6fd // Office white/sky button shirt
            : arch === 1
              ? p.id % 3 === 0
                ? 0xf97316
                : 0x10b981 // Grab green / ShopeeFood orange shipper!
              : arch === 2
                ? 0xf472b6 // Street vendor floral blouse
                : arch === 3
                  ? p.id % 2 === 0
                    ? 0xffffff
                    : 0xfbcfe8 // White / pastel pink Ao Dai!
                  : arch === 4
                    ? 0xfbbf24 // Gen-Z bright street tee
                    : 0x94a3b8;
        tmpCol.setHex(torsoHex);
        npcTorsoMesh.setColorAt(i, tmpCol);

        // 3. Head
        placeNpcPart(p.x, p.z, yaw, pose, PART_HEIGHTS.head, bob, p.headYaw);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        npcHeadMesh.setMatrixAt(i, dummy.matrix);

        // 4. Vietnamese Nón Lá conical hat for street vendors & traditional locals!
        if (arch === 2 || (arch === 5 && p.id % 2 === 0)) {
          placeNpcPart(p.x, p.z, yaw, pose, PART_HEIGHTS.hat, bob, p.headYaw);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          npcNonLaMesh.setMatrixAt(nonLaCount++, dummy.matrix);
        }

        // 5. Saigon Tech Shipper thermal delivery backpack (behind back along -heading)
        if (arch === 1) {
          placeNpcPart(p.x, p.z, yaw, pose, 1.3, bob);
          if (pose === "walk" || pose === "stand") {
            dummy.position.x -= Math.sin(yaw) * 0.34;
            dummy.position.z -= Math.cos(yaw) * 0.34;
          } else {
            dummy.position.y += 0.3;
          }
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          npcDeliveryMesh.setMatrixAt(shipperCount, dummy.matrix);
          tmpCol.setHex(p.id % 3 === 0 ? 0xea580c : 0x059669);
          npcDeliveryMesh.setColorAt(shipperCount, tmpCol);
          shipperCount++;
        }
      }

      npcLegsMesh.count = pedCount;
      npcTorsoMesh.count = pedCount;
      npcHeadMesh.count = pedCount;
      npcNonLaMesh.count = nonLaCount;
      npcDeliveryMesh.count = shipperCount;
      if (pedCount > 0) {
        npcLegsMesh.instanceMatrix.needsUpdate = true;
        npcTorsoMesh.instanceMatrix.needsUpdate = true;
        npcHeadMesh.instanceMatrix.needsUpdate = true;
        if (npcLegsMesh.instanceColor) npcLegsMesh.instanceColor.needsUpdate = true;
        if (npcTorsoMesh.instanceColor) npcTorsoMesh.instanceColor.needsUpdate = true;
      }
      if (nonLaCount > 0) npcNonLaMesh.instanceMatrix.needsUpdate = true;
      if (shipperCount > 0) {
        npcDeliveryMesh.instanceMatrix.needsUpdate = true;
        if (npcDeliveryMesh.instanceColor) npcDeliveryMesh.instanceColor.needsUpdate = true;
      }

      const stalls = stallsRef.current;
      const stallCount = Math.min(stalls.length, MAX_STALLS);
      let stoolIdx = 0;
      for (let i = 0; i < stallCount; i++) {
        const st = stalls[i];
        dummy.position.set(st.x, 2.3, st.z);
        dummy.rotation.set(0, (st.id * 0.7) % 6.28, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stallMesh.setMatrixAt(i, dummy.matrix);

        // Place 4 authentic blue & red Saigon plastic stools around every open sidewalk stall!
        for (let k = 0; k < 4 && stoolIdx < MAX_STOOLS; k++) {
          const ang = (k * Math.PI) / 2 + (st.id % 3) * 0.4;
          dummy.position.set(st.x + Math.cos(ang) * 1.9, 0.26, st.z + Math.sin(ang) * 1.9);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          plasticStoolMesh.setMatrixAt(stoolIdx, dummy.matrix);
          tmpCol.setHex((k + st.id) % 2 === 0 ? 0x2563eb : 0xdc2626); // Iconic blue & red "ghế nhựa"
          plasticStoolMesh.setColorAt(stoolIdx, tmpCol);
          stoolIdx++;
        }
      }
      stallMesh.count = stallCount;
      plasticStoolMesh.count = stoolIdx;
      if (stallCount > 0) stallMesh.instanceMatrix.needsUpdate = true;
      if (stoolIdx > 0) {
        plasticStoolMesh.instanceMatrix.needsUpdate = true;
        if (plasticStoolMesh.instanceColor) plasticStoolMesh.instanceColor.needsUpdate = true;
      }

      // === PHASE 9: LIVE TRAFFIC CONGESTION HEATMAP ===
      const heat = heatmapRef.current;
      let hi = 0;
      for (let i = 0; i < heat.length && hi < MAX_HEAT; i++) {
        const seg = heat[i];
        const dx = seg.x1 - seg.x0;
        const dz = seg.z1 - seg.z0;
        const len = Math.hypot(dx, dz);
        if (len < 2) continue;
        dummy.position.set((seg.x0 + seg.x1) * 0.5, 1.15, (seg.z0 + seg.z1) * 0.5);
        dummy.rotation.set(0, -Math.atan2(dz, dx), 0);
        dummy.scale.set(len, 1, 1);
        dummy.updateMatrix();
        heatMesh.setMatrixAt(hi, dummy.matrix);
        // Green (low) -> Amber (med) -> Crimson Red (gridlock)
        if (seg.intensity > 0.72) tmpCol.setHex(0xef4444);
        else if (seg.intensity > 0.42) tmpCol.setHex(0xf59e0b);
        else tmpCol.setHex(0x22c55e);
        heatMesh.setColorAt(hi, tmpCol);
        hi++;
      }
      heatMesh.count = hi;
      if (hi > 0) {
        heatMesh.instanceMatrix.needsUpdate = true;
        if (heatMesh.instanceColor) heatMesh.instanceColor.needsUpdate = true;
      }

      // === URBAN PLANNER ROAD CLOSURE HAZARD RINGS ===
      const closures = closuresRef.current;
      const clCount = Math.min(closures.length, MAX_CLOSURES);
      const pulse = 1 + Math.sin(now * 0.006) * 0.05;
      for (let i = 0; i < clCount; i++) {
        const cl = closures[i];
        dummy.position.set(cl.x, 1.4, cl.z);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(cl.radius_m * pulse, cl.radius_m * pulse, 1);
        dummy.updateMatrix();
        closureMesh.setMatrixAt(i, dummy.matrix);
      }
      closureMesh.count = clCount;
      if (clCount > 0) closureMesh.instanceMatrix.needsUpdate = true;

      if (layersRef.current.hdrBloom) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    };

    animId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(animId);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("contextmenu", onContextMenu);
      facadeTex.diffuse.dispose();
      facadeTex.emissive.dispose();
      shopSignTex.dispose();
      distantLightTex.dispose();
      dlGeo.dispose();
      gpsRouteGeo.dispose();
      composer.dispose();
      playerRigRef.current = null;
      controls.dispose();
      renderer.dispose();
    };
  }, [
    apiBase,
    sceneData,
    vehiclesRef,
    signalsRef,
    pedestriansRef,
    stallsRef,
    heatmapRef,
    closuresRef,
    weatherRef,
    secondsOfDayRef,
    onFpsSample,
    onPlayerTelemetry,
    onSelectPoint,
    onPlaceRoadClosure,
  ]);

  return (
    <div
      ref={containerRef}
      className={`h-full w-full ${
        closureToolActive ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"
      }`}
    />
  );
}
