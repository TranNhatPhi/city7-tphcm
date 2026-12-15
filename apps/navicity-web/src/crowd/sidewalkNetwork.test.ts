import { expect, test } from "vitest";
import type { RoadClass, RoadSegmentDto } from "../types/navicity";
import { createRng } from "./rng";
import { SIDEWALK_MARGIN_M, SidewalkNetwork } from "./sidewalkNetwork";

const road = (id: string, cls: RoadClass, w: number, pts: [number, number][]): RoadSegmentDto => ({
  id,
  osm_way_id: 1,
  name: id,
  road_class: cls,
  width_m: w,
  strip_count: 1,
  is_bridge: false,
  is_oneway: false,
  is_through_alley: false,
  points_xz: pts,
});

test("C1 street yields two offset sidewalks", () => {
  const n = new SidewalkNetwork();
  n.addRoads("base", [road("a", "C1UrbanStreet", 12, [[0, 0], [100, 0]])]);
  expect(n.laneCount).toBe(2);
  const zs = n
    .lanesNear(50, 0, 20)
    .map((l) => n.sample(l, 50).z)
    .sort((a, b) => a - b);
  expect(zs[0]).toBeCloseTo(-(6 + SIDEWALK_MARGIN_M), 3);
  expect(zs[1]).toBeCloseTo(6 + SIDEWALK_MARGIN_M, 3);
});

test("C3 alley yields one centerline lane", () => {
  const n = new SidewalkNetwork();
  n.addRoads("c_0_0", [road("h", "C3BikeAlley", 2.2, [[0, 0], [0, 40]])]);
  expect(n.laneCount).toBe(1);
  expect(n.sample(n.lanesNear(0, 20, 5)[0], 20).x).toBeCloseTo(0, 6);
});

test("skips degenerate polylines", () => {
  const n = new SidewalkNetwork();
  n.addRoads("base", [
    road("p1", "C1UrbanStreet", 10, [[5, 5]]),
    road("dup", "C2CarAlley", 0, [[0, 0], [0, 0], [0, 0.01]]),
    road("ok", "C2CarAlley", 0, [[0, 0], [0, 0], [30, 0]]),
  ]);
  expect(n.laneCount).toBe(2); // chỉ "ok" × 2 bên
  for (const l of n.lanesNear(15, 0, 50)) {
    const s = n.sample(l, l.length / 2);
    expect(Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.dirX)).toBe(true);
  }
});

test("removeSource drops only that source", () => {
  const n = new SidewalkNetwork();
  n.addRoads("base", [road("a", "C1UrbanStreet", 12, [[0, 0], [100, 0]])]);
  n.addRoads("c_1_1", [road("h", "C4MicroAlley", 1.2, [[0, 10], [0, 50]])]);
  n.removeSource("c_1_1");
  expect(n.laneCount).toBe(2);
  expect(n.lanesNear(0, 30, 5).every((l) => l.source === "base")).toBe(true);
});

test("endsNear finds lane endpoints within distance", () => {
  const n = new SidewalkNetwork();
  n.addRoads("base", [
    road("h1", "C3BikeAlley", 2, [[0, 0], [20, 0]]),
    road("h2", "C3BikeAlley", 2, [[21, 0], [21, 30]]),
  ]);
  const ends = n.endsNear(20, 0, 3);
  expect(ends.map((e) => (e.t === 0 ? "start" : "end")).sort()).toEqual(["end", "start"]);
});

test("inCarriageway covers C0-C2 road surface but not alleys or sidewalks", () => {
  const n = new SidewalkNetwork();
  n.addRoads("base", [
    road("a", "C1UrbanStreet", 12, [[0, 0], [100, 0]]),
    road("h", "C3BikeAlley", 2, [[0, 50], [100, 50]]),
  ]);
  expect(n.inCarriageway(50, 3)).toBe(true);
  expect(n.inCarriageway(50, 6 + SIDEWALK_MARGIN_M)).toBe(false);
  expect(n.inCarriageway(50, 50)).toBe(false);
});

test("randomPointInRing respects ring and is deterministic", () => {
  const n = new SidewalkNetwork();
  n.addRoads("base", [road("a", "C1UrbanStreet", 12, [[-400, 0], [400, 0]])]);
  const a = n.randomPointInRing(0, 0, 120, 300, createRng(7));
  const b = n.randomPointInRing(0, 0, 120, 300, createRng(7));
  expect(a).not.toBeNull();
  expect(a).toEqual(b);
  const s = n.sample(n.lane(a!.laneId)!, a!.t);
  const d = Math.hypot(s.x, s.z);
  expect(d).toBeGreaterThanOrEqual(120);
  expect(d).toBeLessThanOrEqual(300);
});
