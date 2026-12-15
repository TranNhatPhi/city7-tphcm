import type { VehicleId } from "@/types/navicity";

/**
 * GTA V `handling.meta`-inspired vehicle dynamics configuration.
 * Separates longitudinal acceleration, lateral slip-angle grip curve (Max -> Min),
 * multi-gear transmission, and spring-damper suspension stiffness per vehicle class.
 */
export interface VehicleHandlingMeta {
  fInitialDriveForce: number;
  fBrakeForce: number;
  fTractionCurveMax: number;
  fTractionCurveMin: number;
  fHandBrakeDriftFactor: number;
  fSuspensionForce: number;
  fSuspensionCompDamp: number;
  nInitialDriveGears: number;
  fMaxSteerRate: number;
  fMaxFlatVelMs: number;
  fNitroMultiplier: number;
}

export const SAIGON_HANDLING_META: Record<VehicleId, VehicleHandlingMeta> = {
  motorbike: {
    fInitialDriveForce: 19.0,
    fBrakeForce: 26.0,
    fTractionCurveMax: 11.5,
    fTractionCurveMin: 4.5,
    fHandBrakeDriftFactor: 0.42,
    fSuspensionForce: 16.0,
    fSuspensionCompDamp: 7.5,
    nInitialDriveGears: 5,
    fMaxSteerRate: 2.65,
    fMaxFlatVelMs: 25.0,
    fNitroMultiplier: 1.34,
  },
  supercar: {
    fInitialDriveForce: 34.0,
    fBrakeForce: 36.0,
    fTractionCurveMax: 12.8,
    fTractionCurveMin: 2.3, // Crisp controllable GTA V Turismo R oversteer drift!
    fHandBrakeDriftFactor: 0.24,
    fSuspensionForce: 28.0,
    fSuspensionCompDamp: 9.2,
    nInitialDriveGears: 6,
    fMaxSteerRate: 2.35,
    fMaxFlatVelMs: 58.0,
    fNitroMultiplier: 1.32,
  },
  sedan: {
    fInitialDriveForce: 26.0,
    fBrakeForce: 30.0,
    fTractionCurveMax: 11.2,
    fTractionCurveMin: 2.8,
    fHandBrakeDriftFactor: 0.3,
    fSuspensionForce: 21.0,
    fSuspensionCompDamp: 8.4,
    nInitialDriveGears: 6,
    fMaxSteerRate: 2.15,
    fMaxFlatVelMs: 47.5,
    fNitroMultiplier: 1.28,
  },
  police: {
    fInitialDriveForce: 29.0,
    fBrakeForce: 33.0,
    fTractionCurveMax: 12.0,
    fTractionCurveMin: 2.5,
    fHandBrakeDriftFactor: 0.27,
    fSuspensionForce: 24.0,
    fSuspensionCompDamp: 8.8,
    nInitialDriveGears: 6,
    fMaxSteerRate: 2.3,
    fMaxFlatVelMs: 51.5,
    fNitroMultiplier: 1.3,
  },
};

export interface HandlingState {
  vx: number;
  vz: number;
  yaw: number;
  speed: number; // signed forward speed (m/s)
  pitch: number; // suspension squat/dive (rad)
  roll: number; // suspension roll / bike lean (rad)
  gear: number; // 1..6 (0 = R)
  rpm: number; // normalized 0.14..1.0
  isDrifting: boolean;
  driftIntensity: number; // 0..1
}

export interface HandlingInput {
  throttle: number; // -1..1
  steer: number; // -1..1 (+1 = left, -1 = right)
  handbrake: boolean;
  nitroActive: boolean;
  wetness: number; // 0..1 tropical Saigon rain road wetness
  speedCapMs: number | null; // Optional 60 km/h VN urban speed cap or 40 km/h suspended cap
}

/**
 * Steps 2D tire slip-angle physics, 6-speed automatic gearbox RPM, and spring-damper
 * suspension pitch/roll modeled directly on GTA V's `handling.meta` architecture.
 */
export function stepVehicleHandling(
  state: HandlingState,
  vehicleId: VehicleId,
  input: HandlingInput,
  dt: number
): void {
  const m = SAIGON_HANDLING_META[vehicleId];
  const isBike = vehicleId === "motorbike";

  const sinY = Math.sin(state.yaw);
  const cosY = Math.cos(state.yaw);
  // Local chassis basis: forward = (sinY, cosY), right = (cosY, -sinY)
  let vForward = state.vx * sinY + state.vz * cosY;
  let vLateral = state.vx * cosY - state.vz * sinY;

  const baseMax = m.fMaxFlatVelMs * (1 - input.wetness * 0.1);
  const effMax = input.speedCapMs !== null
    ? Math.min(baseMax, input.speedCapMs)
    : input.nitroActive
      ? baseMax * m.fNitroMultiplier
      : baseMax;

  // 1. Longitudinal acceleration & braking
  let longAccel = 0;
  if (input.handbrake && Math.abs(input.steer) < 0.1) {
    // Straight-line emergency braking
    const decel = Math.min(Math.abs(vForward), m.fBrakeForce * dt);
    vForward -= Math.sign(vForward) * decel;
    longAccel = -Math.sign(vForward || 1) * m.fBrakeForce;
  } else if (input.throttle !== 0) {
    const boost = input.nitroActive ? m.fNitroMultiplier : 1.0;
    const isReversingAgainstMotion =
      (input.throttle < 0 && vForward > 1.0) || (input.throttle > 0 && vForward < -1.0);
    const force = isReversingAgainstMotion ? m.fBrakeForce : m.fInitialDriveForce * boost;
    vForward += input.throttle * force * dt;
    longAccel = input.throttle * force;
  } else {
    // Natural rolling & aerodynamic drag
    const drag = (isBike ? 2.6 : 1.45) * dt;
    vForward *= Math.max(0, 1 - drag);
  }

  // Slight bleed while holding handbrake in a drift corner
  if (input.handbrake && Math.abs(input.steer) >= 0.1) {
    vForward *= Math.max(0, 1 - dt * 1.15);
  }
  vForward = Math.max(-effMax * 0.34, Math.min(effMax, vForward));

  // 2. Yaw steering + handbrake oversteer torque
  const speedNorm = Math.min(1, Math.abs(vForward) / (isBike ? 3.2 : 5.0) + 0.16);
  const reverseSign = vForward >= -0.15 ? 1 : -1;
  const highSpeedStab = isBike ? 1 : 1 / (1 + Math.abs(vForward) * 0.013);
  const driftTurnBoost = !isBike && input.handbrake && Math.abs(vForward) > 6 ? 1.48 : 1.0;
  const yawDelta =
    input.steer * m.fMaxSteerRate * speedNorm * reverseSign * highSpeedStab * driftTurnBoost * dt;
  state.yaw += yawDelta;

  // Recompute forward/lateral velocities in the newly rotated heading frame -> generates natural slip angle!
  const newSin = Math.sin(state.yaw);
  const newCos = Math.cos(state.yaw);
  const worldVx = vForward * sinY + vLateral * cosY;
  const worldVz = vForward * cosY - vLateral * sinY;
  vForward = worldVx * newSin + worldVz * newCos;
  vLateral = worldVx * newCos - worldVz * newSin;

  // 3. GTA V Traction Curve (fTractionCurveMax -> fTractionCurveMin with wetness & handbrake slip!)
  const wetGripMult = 1.0 - input.wetness * 0.32;
  const slipRatio = Math.min(1, Math.abs(vLateral) / Math.max(4.0, Math.abs(vForward) * 0.65));
  let latGrip =
    (m.fTractionCurveMax * (1 - slipRatio) + m.fTractionCurveMin * slipRatio) * wetGripMult;
  if (!isBike && input.handbrake && Math.abs(vForward) > 5.0) {
    latGrip *= m.fHandBrakeDriftFactor;
  }

  // Apply lateral tire friction damping
  vLateral *= Math.exp(-latGrip * dt);

  // Reconstruct world-space velocity vector
  state.vx = vForward * newSin + vLateral * newCos;
  state.vz = vForward * newCos - vLateral * newSin;
  state.speed = vForward;

  // 4. Detect active Slip-Angle Drift for Tire Smoke, Skidmarks, HUD badge & Screech Audio!
  const absLat = Math.abs(vLateral);
  const absFwd = Math.abs(vForward);
  const driftScore =
    !isBike && absFwd > 6.5 && (absLat > 2.3 || (input.handbrake && Math.abs(input.steer) > 0.1))
      ? Math.min(1, (absLat - 1.6) / 6.0 + (input.handbrake ? 0.38 : 0))
      : 0;
  state.driftIntensity = driftScore;
  state.isDrifting = driftScore > 0.22;

  // 5. Spring-Damper Suspension Weight Transfer (Pitch squat/dive + Roll / Bike lean)
  const targetPitch = isBike
    ? -Math.max(-0.06, Math.min(0.06, longAccel * 0.002))
    : -Math.max(-0.065, Math.min(0.065, longAccel * 0.0018));
  const targetRoll = isBike
    ? -input.steer * Math.min(0.36, absFwd * 0.024)
    : Math.max(-0.085, Math.min(0.085, input.steer * absFwd * 0.0022 + vLateral * 0.008));

  const suspLerp = Math.min(1, dt * (m.fSuspensionCompDamp * 1.15));
  state.pitch += (targetPitch - state.pitch) * suspLerp;
  state.roll += (targetRoll - state.roll) * suspLerp;

  // 6. Multi-Gear Automatic Transmission & Live Engine RPM (1..nInitialDriveGears)
  if (vForward < -0.5) {
    state.gear = 0; // Reverse
    state.rpm = Math.min(0.85, 0.2 + (Math.abs(vForward) / 14) * 0.6);
  } else {
    const ratio = Math.min(1, absFwd / Math.max(10, m.fMaxFlatVelMs));
    const exactGear = Math.min(m.nInitialDriveGears, Math.max(1, Math.floor(ratio * m.nInitialDriveGears) + 1));
    const gearMin = (exactGear - 1) / m.nInitialDriveGears;
    const gearSpan = 1 / m.nInitialDriveGears;
    const withinGear = Math.max(0, Math.min(1, (ratio - gearMin) / gearSpan));
    const targetRpm = Math.min(
      1.0,
      0.16 + withinGear * 0.74 + (input.nitroActive ? 0.12 : 0) + (state.isDrifting ? 0.08 : 0)
    );
    state.gear = exactGear;
    state.rpm += (targetRpm - state.rpm) * Math.min(1, dt * 11);
  }
}
