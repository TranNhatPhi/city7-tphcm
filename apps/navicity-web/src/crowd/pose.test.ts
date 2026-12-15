import { expect, test } from "vitest";
import { PART_HEIGHTS, partTransform } from "./pose";

test("walk keeps parts upright at nominal heights", () => {
  const h = partTransform(10, 20, 0.3, "walk", PART_HEIGHTS.head);
  expect([h.x, h.y, h.z, h.pitch]).toEqual([10, PART_HEIGHTS.head, 20, 0]);
});

test("fallen lays head near ground ahead along yaw", () => {
  const h = partTransform(0, 0, 0, "fallen", PART_HEIGHTS.head);
  expect(h.y).toBeLessThan(0.4);
  expect(Math.hypot(h.x, h.z)).toBeGreaterThan(1.3);
});

test("sit lowers torso by 0.45", () => {
  expect(partTransform(0, 0, 0, "sit", PART_HEIGHTS.torso).y).toBeCloseTo(PART_HEIGHTS.torso - 0.45, 5);
});

test("headYaw overrides yaw for head only", () => {
  expect(partTransform(0, 0, 0, "stand", PART_HEIGHTS.head, 1.2).yaw).toBe(1.2);
});
