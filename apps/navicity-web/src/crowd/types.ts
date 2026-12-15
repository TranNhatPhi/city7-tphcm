import type { SidewalkStallDto, SignalSnapshotDto } from "../types/navicity";

export type CrowdPose = "walk" | "stand" | "sit" | "fallen" | "gettingUp";

export type CrowdState =
  | "walking"
  | "following"
  | "chatting"
  | "toSeat"
  | "sitting"
  | "vending"
  | "dodging"
  | "startled"
  | "fallen"
  | "gettingUp"
  | "watching"
  | "waitingToCross"
  | "crossing"
  | "patrol"
  | "whistling";

/** Archetypes 0..5 match the server; 6 = "Tuần tra Giao thông (Mô phỏng)". */
export const PATROL_ARCHETYPE = 6;

/** Local crowd ids start here so they never collide with server pedestrian ids. */
export const CROWD_ID_BASE = 1_000_000;

export interface CrowdNpc {
  id: number;
  archetype: number;
  x: number;
  z: number;
  yaw: number;
  headYaw: number;
  state: CrowdState;
  stateUntil: number;
  laneId: number;
  t: number;
  dir: 1 | -1;
  lateral: number;
  speed: number;
  groupId: number | null;
  cooldownUntil: number;
  /** Used by toSeat / crossing / dodging / lane transfers. */
  targetX: number;
  targetZ: number;
  /** Walking a short straight hop from one lane end to the next lane's end. */
  transferring: boolean;
}

export interface RenderPed {
  id: number;
  x: number;
  z: number;
  yaw: number;
  headYaw: number;
  archetype: number;
  activity: number;
  pose: CrowdPose;
}

export interface CrowdPlayer {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  mode: "walk" | "vehicle";
  collisionRadius: number;
}

export interface CrowdFrameInput {
  dt: number;
  nowSec: number;
  player: CrowdPlayer;
  hour: number;
  rain: number;
  signals: SignalSnapshotDto[];
  stalls: SidewalkStallDto[];
  hornPressed: boolean;
}

export type CrowdEventKind = "dodge" | "collision" | "whistle" | "shout";

export interface CrowdEvent {
  kind: CrowdEventKind;
  npcId: number;
  x: number;
  z: number;
}

export interface Bubble {
  npcId: number;
  text: string;
  x: number;
  z: number;
  untilSec: number;
}

export interface CrowdFrameOutput {
  peds: RenderPed[];
  bubbles: Bubble[];
  events: CrowdEvent[];
}

export interface CrowdConfig {
  radiusM: number;
  despawnM: number;
  spawnMinM: number;
  maxSpawnPerStep: number;
}

export const DEFAULT_CROWD_CONFIG: CrowdConfig = {
  radiusM: 300,
  despawnM: 340,
  spawnMinM: 120,
  maxSpawnPerStep: 20,
};
