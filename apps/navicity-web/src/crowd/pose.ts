import type { CrowdPose } from "./types";

/** Nominal part heights of the instanced street NPC body (meters above the feet). */
export const PART_HEIGHTS = { legs: 0.52, torso: 1.24, head: 1.74, hat: 1.98 } as const;

export interface PartTransform {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

const GROUND_Y = 0.25;
const BODY_LEAN_SCALE = 0.92;

/**
 * Where one body part sits for a pose. Parts are laid out around the feet at (x, 0, z);
 * a fallen body lies forward along `yaw` (forward = (sin yaw, cos yaw), same convention as the server).
 */
export function partTransform(
  x: number,
  z: number,
  yaw: number,
  pose: CrowdPose,
  partY: number,
  headYaw?: number
): PartTransform {
  const partYaw = headYaw ?? yaw;
  switch (pose) {
    case "sit":
      return { x, y: Math.max(GROUND_Y, partY - 0.45), z, yaw: partYaw, pitch: 0 };
    case "fallen":
    case "gettingUp": {
      const pitch = pose === "fallen" ? Math.PI / 2 : Math.PI / 4;
      const along = partY * Math.sin(pitch) * BODY_LEAN_SCALE;
      return {
        x: x + Math.sin(yaw) * along,
        y: Math.max(GROUND_Y, partY * Math.cos(pitch)),
        z: z + Math.cos(yaw) * along,
        yaw,
        pitch,
      };
    }
    default:
      return { x, y: partY, z, yaw: partYaw, pitch: 0 };
  }
}
