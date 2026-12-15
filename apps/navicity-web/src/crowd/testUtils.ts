import type { RoadClass, RoadSegmentDto } from "../types/navicity";
import { SidewalkNetwork } from "./sidewalkNetwork";
import type { CrowdFrameInput } from "./types";

export const road = (id: string, cls: RoadClass, w: number, pts: [number, number][]): RoadSegmentDto => ({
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

/** Grid of C1 streets (10m wide) every `spacing` meters covering ±`half` meters, under source "base". */
export function gridNetwork(half = 600, spacing = 100): SidewalkNetwork {
  const roads: RoadSegmentDto[] = [];
  for (let c = -half; c <= half; c += spacing) {
    roads.push(road(`h${c}`, "C1UrbanStreet", 10, [[-half, c], [half, c]]));
    roads.push(road(`v${c}`, "C1UrbanStreet", 10, [[c, -half], [c, half]]));
  }
  const n = new SidewalkNetwork();
  n.addRoads("base", roads);
  return n;
}

export function frameInput(over: Partial<CrowdFrameInput> = {}): CrowdFrameInput {
  return {
    dt: 1 / 60,
    nowSec: 0,
    player: { x: 0, z: 0, yaw: 0, speed: 0, mode: "walk", collisionRadius: 0.5 },
    hour: 8,
    rain: 0,
    signals: [],
    stalls: [],
    hornPressed: false,
    ...over,
  };
}
