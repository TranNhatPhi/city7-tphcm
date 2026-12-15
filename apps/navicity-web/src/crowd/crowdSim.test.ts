import { expect, test } from "vitest";
import { CrowdSim } from "./crowdSim";
import { SidewalkNetwork } from "./sidewalkNetwork";
import { frameInput, gridNetwork } from "./testUtils";

test("fills to target on first step, all within radius", () => {
  const sim = new CrowdSim(gridNetwork(), 1);
  const out = sim.step(frameInput());
  expect(out.peds.length).toBe(250);
  for (const p of out.peds) expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(300 + 1);
});

test("empty network yields no npcs", () => {
  const out = new CrowdSim(new SidewalkNetwork(), 1).step(frameInput());
  expect(out.peds).toEqual([]);
});

test("recenters after teleport", () => {
  const sim = new CrowdSim(gridNetwork(), 1);
  sim.step(frameInput());
  const far = frameInput({ player: { ...frameInput().player, x: 500, z: 500 } });
  sim.step(far);
  const out = sim.step(far);
  expect(out.peds.length).toBeGreaterThan(0);
  for (const p of out.peds) expect(Math.hypot(p.x - 500, p.z - 500)).toBeLessThanOrEqual(340);
});

test("survives lane source removal", () => {
  const n = gridNetwork();
  const sim = new CrowdSim(n, 1);
  sim.step(frameInput());
  n.removeSource("base");
  expect(() => sim.step(frameInput())).not.toThrow();
  expect(sim.npcs.length).toBe(0);
});

test("bounded movement per step", () => {
  const sim = new CrowdSim(gridNetwork(), 3);
  sim.step(frameInput());
  const before = new Map(sim.npcs.map((n) => [n.id, [n.x, n.z]] as const));
  for (const dt of [0.1, 0]) {
    sim.step(frameInput({ dt }));
    for (const n of sim.npcs) {
      const b = before.get(n.id);
      if (!b) continue;
      expect(Number.isFinite(n.x) && Number.isFinite(n.z)).toBe(true);
      expect(Math.hypot(n.x - b[0], n.z - b[1])).toBeLessThanOrEqual(n.speed * 2 * dt + 0.9 + 0.01);
      before.set(n.id, [n.x, n.z]);
    }
  }
});

test("walkers keep sidewalk offset from their own road; nobody spawns in a carriageway", () => {
  const n = gridNetwork();
  const sim = new CrowdSim(n, 5);
  const first = sim.step(frameInput());
  for (const p of first.peds) expect(n.inCarriageway(p.x, p.z)).toBe(false);
  for (let i = 0; i < 600; i++) sim.step(frameInput({ nowSec: i / 60 }));
  for (const npc of sim.npcs) {
    if (npc.transferring) continue;
    const lane = n.lane(npc.laneId)!;
    const c = n.sample(lane, npc.t);
    expect(Math.hypot(npc.x - c.x, npc.z - c.z)).toBeLessThanOrEqual(0.9 + 1e-6);
  }
});

test("deterministic for same seed", () => {
  const run = () => {
    const s = new CrowdSim(gridNetwork(), 9);
    for (let i = 0; i < 120; i++) s.step(frameInput({ nowSec: i / 60 }));
    return s.npcs.map((n) => [n.id, n.x.toFixed(4), n.z.toFixed(4)]);
  };
  expect(run()).toEqual(run());
});

test("perf: 250 npcs step under 1.5 ms average", () => {
  const sim = new CrowdSim(gridNetwork(), 2);
  sim.step(frameInput());
  const t0 = performance.now();
  for (let i = 0; i < 600; i++) sim.step(frameInput({ nowSec: i / 60 }));
  expect((performance.now() - t0) / 600).toBeLessThan(1.5);
});

test("walking npcs look where they walk (headYaw follows yaw)", () => {
  const sim = new CrowdSim(gridNetwork(), 4);
  sim.step(frameInput());
  const out = sim.step(frameInput({ nowSec: 1 / 60 }));
  for (const p of out.peds) expect(p.headYaw).toBeCloseTo(p.yaw, 9);
});
