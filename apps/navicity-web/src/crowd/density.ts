/** Street activity 0..1 by hour of day (Saigon rhythm: commute peaks, lunch, evening street food). */
function activity(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if ((h >= 6 && h < 9) || (h >= 16.5 && h < 19.5)) return 1.0;
  if ((h >= 11 && h < 13.5) || (h >= 19.5 && h < 22.5)) return 0.8;
  if ((h >= 9 && h < 11) || (h >= 13.5 && h < 16.5)) return 0.5;
  return 0;
}

/** Number of local pedestrians to keep around the player: always within [150, 250]. */
export function targetCrowdSize(hour: number, rain: number): number {
  const r = Math.min(1, Math.max(0, Number.isFinite(rain) ? rain : 0));
  const v = Math.round(150 + 100 * activity(hour) * (1 - 0.5 * r));
  return Math.min(250, Math.max(150, v));
}
