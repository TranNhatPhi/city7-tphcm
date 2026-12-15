import { targetCrowdSize } from "./density";
import { createRng, type Rng } from "./rng";
import { SpatialHash } from "./spatialHash";
import type { SidewalkLane, SidewalkNetwork } from "./sidewalkNetwork";
import {
  CROWD_ID_BASE,
  DEFAULT_CROWD_CONFIG,
  type Bubble,
  type CrowdConfig,
  type CrowdEvent,
  type CrowdFrameInput,
  type CrowdFrameOutput,
  type CrowdNpc,
  type CrowdPose,
  type RenderPed,
} from "./types";

const LANE_JOIN_M = 4;
const AVOID_RADIUS_M = 0.8;
const PLAYER_AVOID_RADIUS_M = 1.2;
const AVOID_PUSH_MPS = 1.5;
const LATERAL_SIDEWALK_M = 0.9;
const LATERAL_ALLEY_M = 0.4;
const EMPTY_SPAWN_MAX = 250;

/** Local, player-centred pedestrian crowd simulated in the browser at frame rate. */
export class CrowdSim {
  private readonly cfg: CrowdConfig;
  private readonly rng: Rng;
  private list: CrowdNpc[] = [];
  private nextId = CROWD_ID_BASE;
  private readonly hash = new SpatialHash(4);
  private readonly scratch: number[] = [];

  constructor(
    private readonly network: SidewalkNetwork,
    seed = 1,
    config: Partial<CrowdConfig> = {}
  ) {
    this.cfg = { ...DEFAULT_CROWD_CONFIG, ...config };
    this.rng = createRng(seed);
  }

  get npcs(): readonly CrowdNpc[] {
    return this.list;
  }

  get radiusM(): number {
    return this.cfg.radiusM;
  }

  reset(): void {
    this.list = [];
  }

  nearestNpc(x: number, z: number, maxDist: number): CrowdNpc | null {
    let best: CrowdNpc | null = null;
    let bestD = maxDist;
    for (const n of this.list) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d <= bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  }

  step(input: CrowdFrameInput): CrowdFrameOutput {
    const dt = Number.isFinite(input.dt) && input.dt > 0 ? input.dt : 0;
    const { player } = input;
    const bubbles: Bubble[] = [];
    const events: CrowdEvent[] = [];

    this.despawn(player.x, player.z);
    this.spawn(input);

    this.hash.clear();
    for (let i = 0; i < this.list.length; i++) this.hash.insert(i, this.list[i].x, this.list[i].z);

    for (let i = 0; i < this.list.length; i++) {
      const npc = this.list[i];
      const lane = this.network.lane(npc.laneId);
      if (!lane) continue;
      this.walk(npc, lane, dt);
      this.avoid(i, npc, lane, dt, player.x, player.z);
      this.place(npc, lane);
    }

    const rainy = input.rain > 0.45;
    const peds: RenderPed[] = this.list.map((n) => ({
      id: n.id,
      x: n.x,
      z: n.z,
      yaw: n.yaw,
      headYaw: n.headYaw,
      archetype: n.archetype,
      activity: n.state === "sitting" ? 2 : rainy ? 3 : 0,
      pose: poseFor(n),
    }));
    return { peds, bubbles, events };
  }

  private despawn(px: number, pz: number): void {
    const limit = this.cfg.despawnM;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const n = this.list[i];
      if (!this.network.lane(n.laneId) || Math.hypot(n.x - px, n.z - pz) > limit) {
        this.list[i] = this.list[this.list.length - 1];
        this.list.pop();
      }
    }
  }

  private spawn(input: CrowdFrameInput): void {
    const target = targetCrowdSize(input.hour, input.rain);
    const missing = target - this.list.length;
    if (missing <= 0) return;
    const empty = this.list.length === 0;
    const want = empty ? Math.min(missing, EMPTY_SPAWN_MAX) : Math.min(missing, this.cfg.maxSpawnPerStep);
    const rMin = empty ? 0 : this.cfg.spawnMinM;
    const { x, z } = input.player;
    let made = 0;
    for (let attempt = 0; attempt < want * 4 && made < want; attempt++) {
      const p = this.network.randomPointInRing(x, z, rMin, this.cfg.radiusM, this.rng);
      if (!p) {
        if (this.network.lanesNear(x, z, this.cfg.radiusM).length === 0) return;
        continue;
      }
      const lane = this.network.lane(p.laneId)!;
      const s = this.network.sample(lane, p.t);
      if (this.network.inCarriageway(s.x, s.z)) continue;
      const npc: CrowdNpc = {
        id: this.nextId++,
        archetype: Math.floor(this.rng() * 6),
        x: s.x,
        z: s.z,
        yaw: 0,
        headYaw: 0,
        state: "walking",
        stateUntil: 0,
        laneId: lane.id,
        t: p.t,
        dir: this.rng() < 0.5 ? 1 : -1,
        lateral: 0,
        speed: 1.1 + this.rng() * 0.5,
        groupId: null,
        cooldownUntil: 0,
        targetX: 0,
        targetZ: 0,
        transferring: false,
      };
      this.place(npc, lane);
      this.list.push(npc);
      made++;
    }
  }

  /** Advances along the lane; at a lane end hops to a nearby lane end or turns around. */
  private walk(npc: CrowdNpc, lane: SidewalkLane, dt: number): void {
    if (dt === 0) return;
    if (npc.transferring) {
      const dx = npc.targetX - npc.x;
      const dz = npc.targetZ - npc.z;
      const d = Math.hypot(dx, dz);
      const stepLen = npc.speed * dt;
      if (d <= stepLen) {
        npc.transferring = false;
      } else {
        npc.x += (dx / d) * stepLen;
        npc.z += (dz / d) * stepLen;
        npc.yaw = Math.atan2(dx, dz);
        npc.headYaw = npc.yaw;
      }
      return;
    }
    npc.t += npc.dir * npc.speed * dt;
    if (npc.t >= 0 && npc.t <= lane.length) return;
    const endT = npc.t < 0 ? 0 : lane.length;
    npc.t = endT;
    const end = this.network.sample(lane, endT);
    const options = this.network.endsNear(end.x, end.z, LANE_JOIN_M, lane.id);
    if (options.length === 0) {
      npc.dir = npc.dir === 1 ? -1 : 1;
      return;
    }
    const pick = options[Math.floor(this.rng() * options.length)];
    const next = this.network.lane(pick.laneId)!;
    const target = this.network.sample(next, pick.t);
    npc.laneId = next.id;
    npc.t = pick.t;
    npc.dir = pick.dir;
    npc.targetX = target.x;
    npc.targetZ = target.z;
    npc.transferring = Math.hypot(target.x - npc.x, target.z - npc.z) > 0.05;
  }

  /** Lateral side-stepping away from nearby pedestrians and the player. */
  private avoid(i: number, npc: CrowdNpc, lane: SidewalkLane, dt: number, px: number, pz: number): void {
    if (dt === 0 || npc.transferring) return;
    const s = this.network.sample(lane, npc.t);
    const nx = -s.dirZ;
    const nz = s.dirX;
    let push = 0;
    const near = this.hash.query(npc.x, npc.z, AVOID_RADIUS_M, this.scratch);
    for (const j of near) {
      if (j === i) continue;
      const o = this.list[j];
      const side = (o.x - npc.x) * nx + (o.z - npc.z) * nz;
      push -= side > 1e-3 ? 1 : side < -1e-3 ? -1 : npc.id < o.id ? 1 : -1;
    }
    near.length = 0;
    const pd = Math.hypot(px - npc.x, pz - npc.z);
    if (pd < PLAYER_AVOID_RADIUS_M) {
      const side = (px - npc.x) * nx + (pz - npc.z) * nz;
      push -= side >= 0 ? 2 : -2;
    }
    if (push === 0) return;
    const lim = lane.isAlley ? LATERAL_ALLEY_M : LATERAL_SIDEWALK_M;
    const delta = Math.sign(push) * Math.min(Math.abs(push), 2) * AVOID_PUSH_MPS * dt * 0.5;
    npc.lateral = Math.max(-lim, Math.min(lim, npc.lateral + delta));
  }

  /** World position and heading from lane position + lateral offset. */
  private place(npc: CrowdNpc, lane: SidewalkLane): void {
    if (npc.transferring) return;
    const s = this.network.sample(lane, npc.t);
    npc.x = s.x - s.dirZ * npc.lateral;
    npc.z = s.z + s.dirX * npc.lateral;
    npc.yaw = Math.atan2(s.dirX * npc.dir, s.dirZ * npc.dir);
    npc.headYaw = npc.yaw;
  }
}

function poseFor(n: CrowdNpc): CrowdPose {
  switch (n.state) {
    case "sitting":
      return "sit";
    case "fallen":
      return "fallen";
    case "gettingUp":
      return "gettingUp";
    case "walking":
    case "following":
    case "toSeat":
    case "crossing":
    case "dodging":
      return "walk";
    default:
      return "stand";
  }
}
