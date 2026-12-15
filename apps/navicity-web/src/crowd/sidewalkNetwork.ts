import type { RoadClass, RoadSegmentDto } from "../types/navicity";
import type { Rng } from "./rng";

/** Gap between the carriageway edge and the sidewalk walking line (meters). */
export const SIDEWALK_MARGIN_M = 1.2;

const CELL_M = 64;
const MIN_POINT_GAP_M = 0.05;
const MIN_LANE_LENGTH_M = 3;
const MAX_MITER = 2;

export interface SidewalkLane {
  id: number;
  source: string;
  roadClass: RoadClass;
  points: [number, number][];
  /** Cumulative length at each point (`cum[0] = 0`). */
  cum: number[];
  length: number;
  /** C3/C4: a single walking line down the middle of the alley. */
  isAlley: boolean;
}

export interface LaneSample {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
}

/** A lane endpoint. `dir` is the walking direction that enters the lane from this end. */
export interface LaneEnd {
  laneId: number;
  t: number;
  dir: 1 | -1;
}

interface CarriagewaySegment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  half: number;
}

const isAlleyClass = (c: RoadClass) => c === "C3BikeAlley" || c === "C4MicroAlley";

const cellKey = (cx: number, cz: number) => (cx + 50_000) * 100_000 + (cz + 50_000);

function distToSegment(px: number, pz: number, x0: number, z0: number, x1: number, z1: number): number {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len2 = dx * dx + dz * dz;
  let u = len2 > 0 ? ((px - x0) * dx + (pz - z0) * dz) / len2 : 0;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  return Math.hypot(px - (x0 + dx * u), pz - (z0 + dz * u));
}

function cleanPoints(points: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const p of points) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const last = out[out.length - 1];
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < MIN_POINT_GAP_M) continue;
    out.push([p[0], p[1]]);
  }
  return out;
}

/** Offsets a polyline to its left (positive `offset`) using averaged vertex normals. */
function offsetPolyline(pts: [number, number][], offset: number): [number, number][] {
  const n = pts.length;
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const cur = pts[i];
    const next = pts[Math.min(n - 1, i + 1)];
    const a = i > 0 ? prev : cur;
    const b = i > 0 ? cur : next;
    let dx = b[0] - a[0];
    let dz = b[1] - a[1];
    let len = Math.hypot(dx, dz) || 1;
    const n1x = -dz / len;
    const n1z = dx / len;
    let n2x = n1x;
    let n2z = n1z;
    if (i > 0 && i < n - 1) {
      dx = next[0] - cur[0];
      dz = next[1] - cur[1];
      len = Math.hypot(dx, dz) || 1;
      n2x = -dz / len;
      n2z = dx / len;
    }
    let ax = n1x + n2x;
    let az = n1z + n2z;
    const alen = Math.hypot(ax, az);
    if (alen < 1e-6) {
      ax = n1x;
      az = n1z;
    } else {
      ax /= alen;
      az /= alen;
    }
    const cos = ax * n1x + az * n1z;
    const miter = Math.min(MAX_MITER, 1 / Math.max(cos, 1 / MAX_MITER));
    out.push([cur[0] + ax * offset * miter, cur[1] + az * offset * miter]);
  }
  return out;
}

/** Walkable sidewalk lines derived from road polylines, grouped by source (base scene or a streamed chunk). */
export class SidewalkNetwork {
  private lanes = new Map<number, SidewalkLane>();
  private sourceLanes = new Map<string, number[]>();
  private laneGrid = new Map<number, Set<number>>();
  private carSegs = new Map<number, CarriagewaySegment>();
  private sourceCarSegs = new Map<string, number[]>();
  private carGrid = new Map<number, Set<number>>();
  private nextLaneId = 1;
  private nextSegId = 1;

  get laneCount(): number {
    return this.lanes.size;
  }

  lane(id: number): SidewalkLane | undefined {
    return this.lanes.get(id);
  }

  addRoads(source: string, roads: RoadSegmentDto[]): void {
    if (this.sourceLanes.has(source)) this.removeSource(source);
    const laneIds: number[] = [];
    const segIds: number[] = [];
    for (const r of roads) {
      const pts = cleanPoints(r.points_xz ?? []);
      if (pts.length < 2) continue;
      const width = Number.isFinite(r.width_m) && r.width_m > 0 ? r.width_m : 0;
      if (isAlleyClass(r.road_class)) {
        const id = this.addLane(source, r.road_class, pts, true);
        if (id !== null) laneIds.push(id);
        continue;
      }
      const off = width / 2 + SIDEWALK_MARGIN_M;
      for (const side of [1, -1]) {
        const id = this.addLane(source, r.road_class, offsetPolyline(pts, off * side), false);
        if (id !== null) laneIds.push(id);
      }
      if (width > 0) {
        for (let i = 0; i + 1 < pts.length; i++) {
          segIds.push(this.addCarSeg(pts[i], pts[i + 1], width / 2));
        }
      }
    }
    this.sourceLanes.set(source, laneIds);
    this.sourceCarSegs.set(source, segIds);
  }

  removeSource(source: string): void {
    for (const id of this.sourceLanes.get(source) ?? []) {
      const lane = this.lanes.get(id);
      if (!lane) continue;
      this.forEachLaneCell(lane, (k) => this.laneGrid.get(k)?.delete(id));
      this.lanes.delete(id);
    }
    for (const id of this.sourceCarSegs.get(source) ?? []) {
      const seg = this.carSegs.get(id);
      if (!seg) continue;
      this.forEachSegCell(seg, (k) => this.carGrid.get(k)?.delete(id));
      this.carSegs.delete(id);
    }
    this.sourceLanes.delete(source);
    this.sourceCarSegs.delete(source);
  }

  lanesNear(x: number, z: number, radius: number): SidewalkLane[] {
    const out: SidewalkLane[] = [];
    const seen = new Set<number>();
    const c0x = Math.floor((x - radius) / CELL_M);
    const c1x = Math.floor((x + radius) / CELL_M);
    const c0z = Math.floor((z - radius) / CELL_M);
    const c1z = Math.floor((z + radius) / CELL_M);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const cell = this.laneGrid.get(cellKey(cx, cz));
        if (!cell) continue;
        for (const id of cell) {
          if (seen.has(id)) continue;
          seen.add(id);
          const lane = this.lanes.get(id);
          if (lane && this.distToLane(lane, x, z) <= radius) out.push(lane);
        }
      }
    }
    return out;
  }

  sample(lane: SidewalkLane, t: number): LaneSample {
    const tt = t < 0 ? 0 : t > lane.length ? lane.length : t;
    const { points, cum } = lane;
    let i = 0;
    while (i < cum.length - 2 && cum[i + 1] < tt) i++;
    const segLen = cum[i + 1] - cum[i] || 1;
    const u = (tt - cum[i]) / segLen;
    const a = points[i];
    const b = points[i + 1];
    return {
      x: a[0] + (b[0] - a[0]) * u,
      z: a[1] + (b[1] - a[1]) * u,
      dirX: (b[0] - a[0]) / segLen,
      dirZ: (b[1] - a[1]) / segLen,
    };
  }

  endsNear(x: number, z: number, maxDist: number, excludeLaneId?: number): LaneEnd[] {
    const out: LaneEnd[] = [];
    for (const lane of this.lanesNear(x, z, maxDist)) {
      if (lane.id === excludeLaneId) continue;
      const s = lane.points[0];
      const e = lane.points[lane.points.length - 1];
      if (Math.hypot(s[0] - x, s[1] - z) <= maxDist) out.push({ laneId: lane.id, t: 0, dir: 1 });
      if (Math.hypot(e[0] - x, e[1] - z) <= maxDist) out.push({ laneId: lane.id, t: lane.length, dir: -1 });
    }
    return out;
  }

  inCarriageway(x: number, z: number): boolean {
    const cell = this.carGrid.get(cellKey(Math.floor(x / CELL_M), Math.floor(z / CELL_M)));
    if (!cell) return false;
    for (const id of cell) {
      const s = this.carSegs.get(id);
      if (s && distToSegment(x, z, s.x0, s.z0, s.x1, s.z1) < s.half) return true;
    }
    return false;
  }

  randomPointInRing(
    x: number,
    z: number,
    rMin: number,
    rMax: number,
    rng: Rng
  ): { laneId: number; t: number } | null {
    const candidates = this.lanesNear(x, z, rMax);
    if (candidates.length === 0) return null;
    for (let attempt = 0; attempt < 24; attempt++) {
      const lane = candidates[Math.floor(rng() * candidates.length)];
      const t = rng() * lane.length;
      const s = this.sample(lane, t);
      const d = Math.hypot(s.x - x, s.z - z);
      if (d >= rMin && d <= rMax) return { laneId: lane.id, t };
    }
    return null;
  }

  private addLane(source: string, roadClass: RoadClass, pts: [number, number][], isAlley: boolean): number | null {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    const length = cum[cum.length - 1];
    if (!(length >= MIN_LANE_LENGTH_M)) return null;
    const lane: SidewalkLane = { id: this.nextLaneId++, source, roadClass, points: pts, cum, length, isAlley };
    this.lanes.set(lane.id, lane);
    this.forEachLaneCell(lane, (k) => {
      let cell = this.laneGrid.get(k);
      if (!cell) this.laneGrid.set(k, (cell = new Set()));
      cell.add(lane.id);
    });
    return lane.id;
  }

  private addCarSeg(a: [number, number], b: [number, number], half: number): number {
    const seg: CarriagewaySegment = { x0: a[0], z0: a[1], x1: b[0], z1: b[1], half };
    const id = this.nextSegId++;
    this.carSegs.set(id, seg);
    this.forEachSegCell(seg, (k) => {
      let cell = this.carGrid.get(k);
      if (!cell) this.carGrid.set(k, (cell = new Set()));
      cell.add(id);
    });
    return id;
  }

  private forEachLaneCell(lane: SidewalkLane, fn: (key: number) => void): void {
    const keys = new Set<number>();
    for (let i = 0; i + 1 < lane.points.length; i++) {
      const [x0, z0] = lane.points[i];
      const [x1, z1] = lane.points[i + 1];
      for (let cx = Math.floor(Math.min(x0, x1) / CELL_M); cx <= Math.floor(Math.max(x0, x1) / CELL_M); cx++) {
        for (let cz = Math.floor(Math.min(z0, z1) / CELL_M); cz <= Math.floor(Math.max(z0, z1) / CELL_M); cz++) {
          keys.add(cellKey(cx, cz));
        }
      }
    }
    keys.forEach(fn);
  }

  private forEachSegCell(s: CarriagewaySegment, fn: (key: number) => void): void {
    const minX = Math.min(s.x0, s.x1) - s.half;
    const maxX = Math.max(s.x0, s.x1) + s.half;
    const minZ = Math.min(s.z0, s.z1) - s.half;
    const maxZ = Math.max(s.z0, s.z1) + s.half;
    for (let cx = Math.floor(minX / CELL_M); cx <= Math.floor(maxX / CELL_M); cx++) {
      for (let cz = Math.floor(minZ / CELL_M); cz <= Math.floor(maxZ / CELL_M); cz++) fn(cellKey(cx, cz));
    }
  }

  private distToLane(lane: SidewalkLane, x: number, z: number): number {
    let best = Infinity;
    const p = lane.points;
    for (let i = 0; i + 1 < p.length; i++) {
      const d = distToSegment(x, z, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]);
      if (d < best) best = d;
    }
    return best;
  }
}
