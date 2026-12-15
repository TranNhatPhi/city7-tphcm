import { expect, test } from "vitest";
import { targetCrowdSize } from "./density";

test("rush hour clear weather is 250", () => expect(targetCrowdSize(8, 0)).toBe(250));
test("night is floor 150", () => expect(targetCrowdSize(2, 0)).toBe(150));
test("heavy rain halves the bonus", () => expect(targetCrowdSize(8, 1)).toBe(200));
test("always within 150..250", () => {
  for (let h = 0; h < 24; h += 0.25) {
    for (const r of [0, 0.5, 1, 2]) {
      const v = targetCrowdSize(h, r);
      expect(v).toBeGreaterThanOrEqual(150);
      expect(v).toBeLessThanOrEqual(250);
    }
  }
});
