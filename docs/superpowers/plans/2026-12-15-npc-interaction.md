# NPC tương tác sống động quanh người chơi — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trong bán kính ~300m quanh người chơi luôn có 150–250 người đi bộ. Họ tương tác với nhau (đi nhóm, trò chuyện, ngồi quán, tránh nhau), phản ứng với người chơi (né, quay lại khi nghe còi, ngã khi bị va chạm, tuần tra thổi còi khi vượt đèn đỏ) và với xe (qua đường khi đèn đỏ, còi khi kẹt xe).

**Architecture:** Một module TypeScript thuần `apps/navicity-web/src/crowd/` (không import Three.js hay React) mô phỏng đám đông cục bộ ở 60 Hz trên "làn vỉa hè" sinh ra từ polyline đường trong scene/chunk. `SaigonViewport3D.tsx` gọi `CrowdSim.step()` mỗi khung, vẽ kết quả bằng các `InstancedMesh` NPC sẵn có, ẩn NPC server nằm trong bán kính đám đông, và đẩy sự kiện (va chạm, còi tuần tra, la hét) lên `DigitalTwinShell.tsx` để phạt và phát âm thanh. Server Rust không đổi.

**Tech Stack:** TypeScript 5.8, Next.js 15, Three.js 0.176, `vitest` (thêm mới) cho test logic.

**Spec:** `docs/superpowers/specs/2026-12-15-npc-interaction-design.md`

## Global Constraints

- Làm trên nhánh `feat/npc-crowd` (không commit thẳng lên `main`).
- Không sửa code Rust và không đổi giao thức WebSocket `/ws/telemetry`.
- Hiệu năng: NPC + traffic ≤ 2,5 ms/khung, sàn ≥ 55 FPS (`docs/PERFORMANCE_BUDGET.md`). Không duyệt mọi cặp NPC, mọi truy vấn láng giềng đi qua lưới không gian.
- NPC không **đứng lại** (sinh ra, trò chuyện, chờ, ngồi, xem) trong lòng đường C0–C2 (`SidewalkNetwork.inCarriageway`). NPC đang đi được phép băng ngang lòng đường cắt ngang dọc theo vạch vỉa hè (đường OSM không bị cắt tại ngã tư), và được phép ở trạng thái `crossing` tại ngã tư có đèn khi đèn nút đó đỏ (`light === 2`). NPC đang đi dọc đường của chính mình luôn giữ cách tim đường ≥ `width_m / 2 + SIDEWALK_MARGIN_M − 0.9`.
- Lời thoại và bong bóng lịch sự, không tục, không xúc phạm. Khi bị va chạm chỉ phàn nàn kiểu "Ê chạy từ từ thôi!".
- Tuần tra dùng tên **"Tuần tra Giao thông (Mô phỏng)"** và đồng phục hư cấu (áo xanh navy + áo phản quang xanh chanh), không mô phỏng đồng phục, phù hiệu CSGT thật (`docs/VIETNAM_LEGAL_COMPLIANCE.md` mục 3.2). Không bạo lực, không máu.
- Không làm hỏng tương tác `[E]` với NPC và quán.
- Module `src/crowd/` chỉ dùng `import type` tương đối tới `../types/navicity` và không import `three`/`react`, để vitest chạy không cần cấu hình alias.
- Mọi mô phỏng ngẫu nhiên nhận RNG có seed (`createRng(seed)`) để test tái lập được.

## Review Focus

1. **Dịch chuyển tức thời** (tải save, GPS bay tới, đổi khu): đám đông phải dời theo trong ≤ 2 bước, không còn NPC nào ở xa hơn `despawnM`. *(test: Task 2 `recenters after teleport`)*
2. **Không có làn vỉa hè gần người chơi** (đứng giữa sông, chunk chưa nạp): 0 NPC, không lỗi, không NaN. *(test: Task 2 `empty network yields no npcs`)*
3. **Polyline đường hỏng** (1 điểm, điểm trùng liên tiếp, `width_m = 0`): bỏ qua hoặc xử lý, không sinh NaN. *(test: Task 1 `skips degenerate polylines`)*
4. **Chunk bị gỡ khi NPC đang đứng trên làn của nó:** NPC đó bị xóa hoặc dời chỗ, không truy cập làn không tồn tại. *(test: Task 2 `survives lane source removal`)*
5. **Khung hình giật (`dt = 0.1`) hoặc `dt = 0`:** không NPC nào nhảy xa hơn `speed × dt + 0.01`, bộ đếm trạng thái vẫn chạy đúng. *(test: Task 2 `bounded movement per step`)*

---

## File Structure

| File | Trách nhiệm |
|---|---|
| `src/crowd/rng.ts` | RNG có seed (mulberry32): `createRng(seed) → () => number` trong `[0,1)`. |
| `src/crowd/sidewalkNetwork.ts` | Sinh làn vỉa hè từ `RoadSegmentDto[]` theo nguồn (`"base"` hoặc khóa chunk), lưới tra cứu, lấy mẫu vị trí, điểm nối ở đầu làn, điểm sinh trong vành. |
| `src/crowd/spatialHash.ts` | Lưới băm cho truy vấn NPC láng giềng mỗi khung. |
| `src/crowd/types.ts` | Kiểu dữ liệu dùng chung của module crowd. |
| `src/crowd/density.ts` | `targetCrowdSize(hour, rain)`. |
| `src/crowd/barks.ts` | Câu thoại ngắn theo loại sự kiện. |
| `src/crowd/pose.ts` | Tư thế → vị trí/góc từng bộ phận (thuần số, viewport áp vào ma trận). |
| `src/crowd/crowdSim.ts` | Lớp `CrowdSim`: sinh/hủy, đi bộ, tránh nhau, phản ứng, xã hội, qua đường, tuần tra. |
| `src/crowd/jam.ts` | `jamHonkLevel(vehicles, px, pz)`. |
| `src/components/CrowdBubbleOverlay.ts` | Lớp DOM có pool, vẽ tối đa 6 bong bóng thoại chiếu từ thế giới ra màn hình. |
| `src/components/SaigonViewport3D.tsx` | *(sửa)* Tạo/bước `CrowdSim`, vẽ, ẩn NPC server trong bán kính, phát hiện `[E]`, nối sự kiện. |
| `src/components/DigitalTwinShell.tsx` | *(sửa)* `hornNonce`, nhận `onCrowdEvent`, phạt va chạm, gọi âm thanh. |
| `src/components/SaigonAudioEngine.ts` | *(sửa)* `playWhistle()`, `playShout()`, `setJamLevel(level)`. |
| `src/components/SaigonGameplayData.ts` | *(sửa)* Archetype 6 tuần tra: tên + hội thoại `[E]`. |
| `src/types/navicity.ts` | *(sửa)* thêm `"pedestrian_collision"` vào `TrafficViolationEvent["type"]`. |

Mọi đường dẫn tính từ `apps/navicity-web/`. Test đặt cạnh file: `src/crowd/<name>.test.ts`.

---

### Task 1: Vitest + RNG + mạng làn vỉa hè

**Files:**
- Modify: `package.json` (devDependency `vitest`, script `"test": "vitest run"`)
- Create: `src/crowd/rng.ts`, `src/crowd/sidewalkNetwork.ts`
- Test: `src/crowd/sidewalkNetwork.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // rng.ts
  export type Rng = () => number;              // [0,1)
  export function createRng(seed: number): Rng;

  // sidewalkNetwork.ts
  export interface SidewalkLane {
    id: number; source: string; roadClass: RoadClass;
    points: [number, number][]; cum: number[]; length: number;
    isAlley: boolean;            // C3/C4 → một làn giữa hẻm
  }
  export interface LaneSample { x: number; z: number; dirX: number; dirZ: number }
  export interface LaneEnd { laneId: number; t: number; dir: 1 | -1 } // t = 0 hoặc length; dir = hướng đi vào làn
  export const SIDEWALK_MARGIN_M = 1.2;
  export class SidewalkNetwork {
    addRoads(source: string, roads: RoadSegmentDto[]): void;   // thay thế nếu source đã có
    removeSource(source: string): void;
    lane(id: number): SidewalkLane | undefined;
    get laneCount(): number;
    lanesNear(x: number, z: number, radius: number): SidewalkLane[];
    sample(lane: SidewalkLane, t: number): LaneSample;          // t kẹp trong [0, length]
    endsNear(x: number, z: number, maxDist: number, excludeLaneId?: number): LaneEnd[];
    inCarriageway(x: number, z: number): boolean;  // true nếu trong width_m/2 của tim một đường C0–C2 (hẻm C3/C4 không tính)
    randomPointInRing(x: number, z: number, rMin: number, rMax: number, rng: Rng): { laneId: number; t: number } | null;
  }
  ```

**Quy tắc sinh làn:** với C0/C1/C2, tạo hai làn lệch hai bên tim đường một khoảng `width_m / 2 + SIDEWALK_MARGIN_M`. Pháp tuyến tại mỗi đỉnh là trung bình pháp tuyến hai đoạn kề nhau, hệ số miter kẹp tối đa 2. Với C3/C4, tạo một làn trùng tim đường. Bỏ các điểm trùng liên tiếp (khoảng cách < 0,05m), bỏ polyline còn < 2 điểm, bỏ làn dài < 3m. Lưới tra cứu dùng ô 64m, chỉ mục theo từng đoạn của làn, kèm một lưới riêng các đoạn tim đường C0–C2 (lưu nửa bề rộng) cho `inCarriageway`. Vẫn sinh vỉa hè cho C0 vì các đại lộ như Lê Lợi có vỉa hè đông người nhất (spec đã cập nhật).

- [ ] **Step 1: Tạo nhánh và cài vitest**

Run: `git switch -c feat/npc-crowd && cd apps/navicity-web && npm i -D vitest@^3`
Expected: `package.json` có `vitest` trong devDependencies; thêm script `"test": "vitest run"`.

- [ ] **Step 2: Viết test fail** trong `src/crowd/sidewalkNetwork.test.ts`

```ts
const road = (id: string, cls: RoadClass, w: number, pts: [number, number][]): RoadSegmentDto =>
  ({ id, osm_way_id: 1, name: id, road_class: cls, width_m: w, strip_count: 1,
     is_bridge: false, is_oneway: false, is_through_alley: false, points_xz: pts });

test("C1 street yields two offset sidewalks", () => {
  const n = new SidewalkNetwork();
  n.addRoads("base", [road("a", "C1UrbanStreet", 12, [[0, 0], [100, 0]])]);
  expect(n.laneCount).toBe(2);
  const zs = n.lanesNear(50, 0, 20).map(l => n.sample(l, 50).z).sort((a, b) => a - b);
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
  expect(n.lanesNear(0, 30, 5).every(l => l.source === "base")).toBe(true);
});
test("endsNear finds lane endpoints within distance", () => {
  const n = new SidewalkNetwork();
  n.addRoads("base", [road("h1", "C3BikeAlley", 2, [[0, 0], [20, 0]]), road("h2", "C3BikeAlley", 2, [[21, 0], [21, 30]])]);
  const ends = n.endsNear(20, 0, 3);
  expect(ends.map(e => e.t === 0 ? "start" : "end").sort()).toEqual(["end", "start"]);
});
test("inCarriageway covers C0-C2 road surface but not alleys or sidewalks", () => {
  const n = new SidewalkNetwork();
  n.addRoads("base", [road("a", "C1UrbanStreet", 12, [[0, 0], [100, 0]]), road("h", "C3BikeAlley", 2, [[0, 50], [100, 50]])]);
  expect(n.inCarriageway(50, 3)).toBe(true);
  expect(n.inCarriageway(50, 6 + SIDEWALK_MARGIN_M)).toBe(false);
  expect(n.inCarriageway(50, 50)).toBe(false);
});
test("randomPointInRing respects ring and is deterministic", () => {
  const n = new SidewalkNetwork();
  n.addRoads("base", [road("a", "C1UrbanStreet", 12, [[-400, 0], [400, 0]])]);
  const a = n.randomPointInRing(0, 0, 120, 300, createRng(7));
  const b = n.randomPointInRing(0, 0, 120, 300, createRng(7));
  expect(a).toEqual(b);
  const s = n.sample(n.lane(a!.laneId)!, a!.t);
  const d = Math.hypot(s.x, s.z);
  expect(d).toBeGreaterThanOrEqual(120); expect(d).toBeLessThanOrEqual(300);
});
```

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `npx vitest run src/crowd/sidewalkNetwork.test.ts`
Expected: FAIL (không tìm thấy module `./sidewalkNetwork`).

- [ ] **Step 4: Viết `rng.ts` và `sidewalkNetwork.ts`** theo Interfaces và quy tắc sinh làn ở trên. `randomPointInRing` thử tối đa 24 lần: chọn ngẫu nhiên một làn trong `lanesNear(x, z, rMax)`, chọn ngẫu nhiên `t`, giữ lại nếu khoảng cách nằm trong `[rMin, rMax]`.

- [ ] **Step 5: Chạy test, xác nhận pass**

Run: `npx vitest run src/crowd/sidewalkNetwork.test.ts && npx tsc --noEmit`
Expected: 7 passed. `tsc` không có lỗi.

- [ ] **Step 6: Commit**

```bash
git add apps/navicity-web/package.json apps/navicity-web/package-lock.json apps/navicity-web/src/crowd/rng.ts apps/navicity-web/src/crowd/sidewalkNetwork.ts apps/navicity-web/src/crowd/sidewalkNetwork.test.ts
git commit -m "feat(web): sidewalk lane network for local crowd"
```

---

### Task 2: Lõi `CrowdSim`: sinh/hủy, đi bộ, tránh nhau, mật độ

**Files:**
- Create: `src/crowd/types.ts`, `src/crowd/spatialHash.ts`, `src/crowd/density.ts`, `src/crowd/crowdSim.ts`
- Test: `src/crowd/crowdSim.test.ts`, `src/crowd/density.test.ts`

**Interfaces:**
- Consumes: `SidewalkNetwork`, `createRng`, `Rng` (Task 1).
- Produces:
  ```ts
  // types.ts
  export type CrowdPose = "walk" | "stand" | "sit" | "fallen" | "gettingUp";
  export type CrowdState =
    | "walking" | "following" | "chatting" | "toSeat" | "sitting" | "vending"
    | "dodging" | "startled" | "fallen" | "gettingUp" | "watching"
    | "waitingToCross" | "crossing" | "patrol" | "whistling";
  export const PATROL_ARCHETYPE = 6; // 0..5 như server, 6 = Tuần tra Giao thông (Mô phỏng)
  export const CROWD_ID_BASE = 1_000_000; // id NPC cục bộ không trùng id NPC server
  export interface CrowdNpc {
    id: number; archetype: number; x: number; z: number; yaw: number; headYaw: number;
    state: CrowdState; stateUntil: number; laneId: number; t: number; dir: 1 | -1;
    lateral: number; speed: number; groupId: number | null; cooldownUntil: number;
    targetX: number; targetZ: number; // dùng cho toSeat/crossing/dodging
  }
  export interface RenderPed { id: number; x: number; z: number; yaw: number; headYaw: number; archetype: number; activity: number; pose: CrowdPose }
  export interface CrowdPlayer { x: number; z: number; yaw: number; speed: number; mode: "walk" | "vehicle"; collisionRadius: number }
  export interface CrowdFrameInput {
    dt: number; nowSec: number; player: CrowdPlayer; hour: number; rain: number;
    signals: SignalSnapshotDto[]; stalls: SidewalkStallDto[]; hornPressed: boolean;
  }
  export type CrowdEventKind = "dodge" | "collision" | "whistle" | "shout";
  export interface CrowdEvent { kind: CrowdEventKind; npcId: number; x: number; z: number }
  export interface Bubble { npcId: number; text: string; x: number; z: number; untilSec: number }
  export interface CrowdFrameOutput { peds: RenderPed[]; bubbles: Bubble[]; events: CrowdEvent[] }
  export interface CrowdConfig { radiusM: number; despawnM: number; spawnMinM: number; maxSpawnPerStep: number }
  export const DEFAULT_CROWD_CONFIG: CrowdConfig = { radiusM: 300, despawnM: 340, spawnMinM: 120, maxSpawnPerStep: 20 };

  // density.ts
  export function targetCrowdSize(hour: number, rain: number): number; // luôn trong [150, 250]

  // spatialHash.ts
  export class SpatialHash { constructor(cellM: number); clear(): void; insert(id: number, x: number, z: number): void; query(x: number, z: number, r: number, out: number[]): number[] }

  // crowdSim.ts
  export class CrowdSim {
    constructor(network: SidewalkNetwork, seed?: number, config?: Partial<CrowdConfig>);
    step(input: CrowdFrameInput): CrowdFrameOutput;
    reset(): void;                                   // xóa toàn bộ NPC (chế độ observer)
    get npcs(): readonly CrowdNpc[];
    nearestNpc(x: number, z: number, maxDist: number): CrowdNpc | null;
    get radiusM(): number;
  }
  ```

**Hành vi của task này:**
- Mỗi bước, NPC ở xa người chơi hơn `despawnM`, hoặc đứng trên làn không còn tồn tại, sẽ bị xóa.
- Nếu số NPC < `targetCrowdSize`, sinh thêm tối đa `maxSpawnPerStep` NPC. Vị trí sinh lấy từ `randomPointInRing(spawnMinM, radiusM)`, loại điểm có `inCarriageway` là true. Riêng khi đám đông đang rỗng (lúc khởi động hoặc sau khi dịch chuyển), dùng `rMin = 0` và cho sinh tối đa 250 NPC trong bước đó.
- Archetype từ 0 đến 5 được chọn ngẫu nhiên. Tốc độ trong khoảng 1,1–1,6 m/s.
- `walking`: `t += dir × speed × dt`. Khi tới đầu làn, chọn ngẫu nhiên trong `endsNear(pos, 4, laneId)`. Nếu không có điểm nối, quay đầu (`dir = -dir`).
- Tránh nhau: dùng `SpatialHash` ô 4m. NPC nào cách nhau < 0,8m thì `lateral` đẩy ra xa nhau, kẹp trong `[-0.9, 0.9]` với làn vỉa hè và `[-0.4, 0.4]` với làn hẻm. Người chơi cũng tính là vật cản.
- Vị trí = `sample(t)` + pháp tuyến × `lateral`. `yaw = atan2(dirX × dir, dirZ × dir)`, theo cùng quy ước với `PedestrianSnapshotDto.yaw` của server.
- `activity` trong `RenderPed`: 0 khi đi, 2 khi ngồi, 3 khi mưa (`rain > 0.45`).

`targetCrowdSize`: `clamp(150 + 100 × activity(hour) × (1 − 0.5 × clamp(rain, 0, 1)), 150, 250)`, trong đó `activity(hour)` là `1.0` lúc 6–9h và 16h30–19h30, `0.8` lúc 11h–13h30 và 19h30–22h30, `0.5` lúc 9–11h và 13h30–16h30, `0` lúc 22h30–6h.

- [ ] **Step 1: Viết test fail**

`density.test.ts`:
```ts
test("rush hour clear weather is 250", () => expect(targetCrowdSize(8, 0)).toBe(250));
test("night is floor 150", () => expect(targetCrowdSize(2, 0)).toBe(150));
test("heavy rain halves the bonus", () => expect(targetCrowdSize(8, 1)).toBe(200));
test("always within 150..250", () => { for (let h = 0; h < 24; h += 0.25) for (const r of [0, 0.5, 1, 2]) { const v = targetCrowdSize(h, r); expect(v).toBeGreaterThanOrEqual(150); expect(v).toBeLessThanOrEqual(250); } });
```
`crowdSim.test.ts`: dùng helper `grid(n, spacing)` sinh lưới đường C1 rộng 10m phủ ±600m, và `input(over)` trả về `CrowdFrameInput` với người chơi ở (0,0), chế độ `walk`, `dt = 1/60`, `hour = 8`, `rain = 0`, mảng rỗng, `hornPressed = false`.
```ts
test("fills to target on first step, all within radius", () => {
  const sim = new CrowdSim(net(), 1); const out = sim.step(input());
  expect(out.peds.length).toBe(250);
  for (const p of out.peds) expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(300 + 1);
});
test("empty network yields no npcs", () => {
  const out = new CrowdSim(new SidewalkNetwork(), 1).step(input());
  expect(out.peds).toEqual([]);
});
test("recenters after teleport", () => {
  const sim = new CrowdSim(net(), 1); sim.step(input());
  const far = input({ player: { ...input().player, x: 500, z: 500 } });
  sim.step(far); const out = sim.step(far);
  expect(out.peds.length).toBeGreaterThan(0);
  for (const p of out.peds) expect(Math.hypot(p.x - 500, p.z - 500)).toBeLessThanOrEqual(340);
});
test("survives lane source removal", () => {
  const n = net(); const sim = new CrowdSim(n, 1); sim.step(input());
  n.removeSource("base"); expect(() => sim.step(input())).not.toThrow();
  expect(sim.npcs.length).toBe(0);
});
test("bounded movement per step", () => {
  const sim = new CrowdSim(net(), 3); sim.step(input());
  const before = new Map(sim.npcs.map(n => [n.id, [n.x, n.z]]));
  for (const dt of [0.1, 0]) {
    sim.step(input({ dt }));
    for (const n of sim.npcs) {
      const b = before.get(n.id); if (!b) continue;
      expect(Number.isFinite(n.x) && Number.isFinite(n.z)).toBe(true);
      expect(Math.hypot(n.x - b[0], n.z - b[1])).toBeLessThanOrEqual(n.speed * 2 * dt + 0.9 + 0.01); // 0.9 = lateral tối đa
      before.set(n.id, [n.x, n.z]);
    }
  }
});
test("walkers keep sidewalk offset from their own road; nobody spawns in a carriageway", () => {
  const n = net(); const sim = new CrowdSim(n, 5);
  const first = sim.step(input());
  for (const p of first.peds) expect(n.inCarriageway(p.x, p.z)).toBe(false);
  for (let i = 0; i < 600; i++) sim.step(input({ nowSec: i / 60 }));
  for (const npc of sim.npcs) {
    const lane = n.lane(npc.laneId)!; const c = n.sample(lane, npc.t);
    expect(Math.hypot(npc.x - c.x, npc.z - c.z)).toBeLessThanOrEqual(0.9 + 1e-6); // chỉ lệch ngang tối đa 0.9m khỏi vạch vỉa hè
  }
});
test("deterministic for same seed", () => {
  const run = () => { const s = new CrowdSim(net(), 9); for (let i = 0; i < 120; i++) s.step(input({ nowSec: i / 60 })); return s.npcs.map(n => [n.id, n.x.toFixed(4), n.z.toFixed(4)]); };
  expect(run()).toEqual(run());
});
test("perf: 250 npcs step under 1.5 ms average", () => {
  const sim = new CrowdSim(net(), 2); sim.step(input());
  const t0 = performance.now(); for (let i = 0; i < 600; i++) sim.step(input({ nowSec: i / 60 }));
  expect((performance.now() - t0) / 600).toBeLessThan(1.5);
});
```
Vạch vỉa hè (`sample(lane, t)`) đã nằm ngoài lòng đường của chính con đường đó, nên test kiểm `|vị trí − vạch| ≤ 0.9` là đủ chứng minh NPC không đi trong lòng đường của mình.

- [ ] **Step 2: Chạy test, xác nhận fail.** Run: `npx vitest run src/crowd/` · Expected: FAIL (module chưa có).
- [ ] **Step 3: Viết `types.ts`, `spatialHash.ts`, `density.ts`, `crowdSim.ts`** theo Interfaces và hành vi ở trên. Dữ liệu NPC lưu trong một mảng, xóa bằng swap-remove. Mảng `peds` đầu ra được dùng lại giữa các khung để tránh cấp phát.
- [ ] **Step 4: Chạy test, xác nhận pass.** Run: `npx vitest run src/crowd/ && npx tsc --noEmit` · Expected: tất cả pass, `tsc` sạch.
- [ ] **Step 5: Commit** `git commit -m "feat(web): local CrowdSim core (spawn, walk, avoidance, density)"` *(add đúng các file của task)*

---

### Task 3: Vẽ đám đông trong viewport + `[E]` + tư thế

**Files:**
- Create: `src/crowd/pose.ts`, test `src/crowd/pose.test.ts`
- Modify: `src/components/SaigonViewport3D.tsx`

**Interfaces:**
- Consumes: `CrowdSim`, `SidewalkNetwork`, `RenderPed`, `CROWD_ID_BASE` (Task 1–2).
- Produces:
  ```ts
  // pose.ts: phần thân đặt quanh "chân" (x, 0, z), quay quanh yaw rồi pitch
  export const PART_HEIGHTS = { legs: 0.52, torso: 1.24, head: 1.74, hat: 1.98 } as const;
  export interface PartTransform { x: number; y: number; z: number; yaw: number; pitch: number }
  export function partTransform(x: number, z: number, yaw: number, pose: CrowdPose, partY: number, headYaw?: number): PartTransform;
  ```
  `sit`: hạ y thêm 0,45 (chân giữ y ≥ 0,25). `fallen`: pitch = π/2, thân nằm dọc theo hướng `yaw` sát đất (đầu y ≈ 0,25, cách chân ~1,6m). `gettingUp`: pitch = π/4. `walk` và `stand`: pitch = 0. Riêng đầu dùng `headYaw` nếu có.

**Nối vào viewport:**
- Khi `sceneData` nạp xong: `network.addRoads("base", sceneData.roads)` rồi tạo `crowd = new CrowdSim(network, 1)`. Khi chunk nạp: `network.addRoads(\`chunk:${key}\`, ch.alleys)`. Khi chunk bị gỡ (tại chỗ `streamedChunks.delete(key)`): `network.removeSource(\`chunk:${key}\`)`.
- Trong `animate`, khi `mode !== "observer"`: gọi `crowd.step({...})` với `player` lấy từ `playerStateRef` (`collisionRadius = isWalking ? 0.5 : SAIGON_VEHICLE_SPECS[activeVehicle].collisionRadius`), `nowSec = now / 1000`, `hour = secondsOfDayRef.current / 3600`, `rain = weatherRef.current.rain_intensity`, `signals = signalsRef.current`, `stalls = stallsRef.current`. `hornPressed` tạm để `false`, Task 4 sẽ nối. Khi `mode === "observer"`: gọi `crowd.reset()` một lần khi vừa chuyển sang observer.
- Danh sách vẽ = NPC server ở xa người chơi hơn `crowd.radiusM` (chỉ lọc khi không ở observer), cộng `out.peds`. Đưa danh sách này vào vòng lặp vẽ NPC hiện có, thay `pedestriansRef.current`. Vị trí và góc từng bộ phận lấy từ `partTransform`. NPC server không có `pose`, coi là `"walk"`. Archetype 6: thân `0x1e3a5f`, áo phản quang `0xa3e635`, quần `0x1e293b`. Giới hạn tổng `MAX_NPCS = 1000`.
- Phát hiện `[E]`: sau phần quét quán, thêm quét `crowd.nearestNpc(ps.x, ps.z, 10.5)` cạnh việc quét NPC server, chọn bên gần hơn. `NearbyInteractable.id` dùng `npc.id` (đã ≥ `CROWD_ID_BASE` nên không trùng khóa).

- [ ] **Step 1: Viết test fail** `pose.test.ts`:
```ts
test("walk keeps parts upright at nominal heights", () => {
  const h = partTransform(10, 20, 0.3, "walk", PART_HEIGHTS.head);
  expect([h.x, h.y, h.z, h.pitch]).toEqual([10, PART_HEIGHTS.head, 20, 0]);
});
test("fallen lays head near ground ahead along yaw", () => {
  const h = partTransform(0, 0, 0, "fallen", PART_HEIGHTS.head);
  expect(h.y).toBeLessThan(0.4); expect(Math.hypot(h.x, h.z)).toBeGreaterThan(1.3);
});
test("sit lowers torso by 0.45", () => {
  expect(partTransform(0, 0, 0, "sit", PART_HEIGHTS.torso).y).toBeCloseTo(PART_HEIGHTS.torso - 0.45, 5);
});
test("headYaw overrides yaw for head only", () => {
  expect(partTransform(0, 0, 0, "stand", PART_HEIGHTS.head, 1.2).yaw).toBe(1.2);
});
```
- [ ] **Step 2: Chạy, xác nhận fail.** `npx vitest run src/crowd/pose.test.ts`
- [ ] **Step 3: Viết `pose.ts`**, rồi nối vào `SaigonViewport3D.tsx` như mô tả ở trên.
- [ ] **Step 4: Kiểm tra.** Run: `npx vitest run && npx tsc --noEmit`, rồi `npm run dev` (server Rust đang chạy ở :3030). Vào chế độ đi bộ (`C`), đứng ở vỉa hè Lê Lợi lúc 8h. Expected: nhìn thấy ≥ 30 NPC đi dọc hai bên vỉa hè, không đi xuyên qua nhau, không ai ở giữa lòng đường. Đứng cạnh một NPC rồi bấm `E` thì hộp thoại mở. Chuyển về observer thì đám đông cục bộ biến mất và NPC server hiện lại khắp bản đồ. HUD FPS vẫn ≥ 55.
- [ ] **Step 5: Commit** `git commit -m "feat(web): render local crowd with poses, E-interaction, chunk lanes"`

---

### Task 4: Phản ứng với người chơi: né, còi, va chạm, người xem, bong bóng

**Files:**
- Create: `src/crowd/barks.ts`, test `src/crowd/barks.test.ts`; `src/components/CrowdBubbleOverlay.ts`
- Modify: `src/crowd/crowdSim.ts`, `src/crowd/crowdSim.test.ts`, `src/components/SaigonViewport3D.tsx`, `src/components/DigitalTwinShell.tsx`, `src/components/SaigonAudioEngine.ts`, `src/types/navicity.ts`

**Interfaces:**
- Produces:
  ```ts
  // barks.ts
  export type BarkKind = "dodge" | "horn" | "fallen" | "onlooker" | "chatA" | "chatB" | "vendor" | "whistle";
  export const BARKS: Record<BarkKind, readonly string[]>; // mỗi loại ≥ 3 câu, tiếng Việt lịch sự
  export function pickBark(kind: BarkKind, rng: Rng): string;
  // CrowdBubbleOverlay.ts
  export class CrowdBubbleOverlay {
    constructor(container: HTMLElement, maxBubbles?: number); // mặc định 6
    update(bubbles: readonly Bubble[], camera: THREE.Camera, width: number, height: number, playerX: number, playerZ: number): void; // chọn 6 bong bóng gần người chơi nhất, ẩn bong bóng sau camera
    dispose(): void;
  }
  // SaigonAudioEngine
  public playShout(): void;   // tiếng "ối" ngắn tổng hợp, ~0,25s
  // DigitalTwinShell → SaigonViewport3D (prop mới)
  hornNonce: number;                                  // tăng mỗi lần bấm H
  onCrowdEvent: (ev: CrowdEvent) => void;
  // navicity.ts
  TrafficViolationEvent["type"]: "red_light" | "speeding" | "pedestrian_collision";
  ```

**Hành vi (thêm vào `CrowdSim.step`):**
- **Né** (chỉ khi `player.mode === "vehicle"` và `|speed| > 5`): NPC ở phía trước (tích vô hướng giữa hướng người chơi và vector tới NPC > 0) có `lateral` theo hướng người chơi < 2,5m và thời gian tới < 1,2s sẽ chuyển sang `dodging` trong 0,6s, nhảy vuông góc ra xa đường đi của người chơi với vận tốc 3 m/s. Bong bóng `dodge` hiện 2s, chỉ một NPC mỗi 1,5s. Phát sự kiện `{kind: "dodge"}` kèm bong bóng.
- **Còi** (`hornPressed`): NPC trong 18m, ở phía trước, không ở trạng thái `fallen`, chuyển sang `startled` trong 0,8s (`headYaw` quay về phía người chơi), sau đó `lateral` dịch 1,2m ra xa người chơi rồi đi tiếp. Tối đa một bong bóng `horn`.
- **Va chạm** (chỉ khi xe và `|speed| > 2.5`): NPC cách người chơi < `collisionRadius + 0.35`, không ở `dodging` hay `fallen`, chuyển sang `fallen` 3s rồi `gettingUp` 1s rồi `walking`. Bong bóng `fallen`. Phát sự kiện `{kind: "collision"}`. NPC trong 15m chuyển sang `watching` 4s, quay mặt về phía NPC ngã. Tối đa 2 người xem có bong bóng `onlooker`.
- Hết `stateUntil` thì quay về `walking` (hoặc `following`).

**Nối ứng dụng:**
- `DigitalTwinShell`: phím `H` gọi `setHornNonce(n => n + 1)` cạnh `playHorn`. `onCrowdEvent` xử lý như sau: `dodge` và `collision` gọi `audioRef.current?.playShout()`. `collision` còn gọi `handleTrafficViolation({ type: "pedestrian_collision", pointsDeducted: 2, fineVnd: isCar ? 4_000_000 : 2_000_000, title: "Va chạm người đi bộ: -2 điểm GPLX", legalRef: "Luật TTATGTĐB 2024 · Nhường đường cho người đi bộ (mức mô phỏng)" })`, với `isCar = vehicleId !== "motorbike"`, cooldown 3s.
- `SaigonViewport3D`: so `hornNonce` với giá trị khung trước để đặt `hornPressed = true` đúng một bước. Khi có sự kiện `collision`, đặt `ps.speed *= 0.35`. Tạo `CrowdBubbleOverlay` trên container của canvas và gọi `update` mỗi khung.

- [ ] **Step 1: Viết test fail.**
  - `barks.test.ts`: với mọi `BarkKind`, `BARKS[k].length >= 3`, mọi câu không rỗng và không chứa từ nào trong denylist `["đm", "địt", "đéo", "vl", "mẹ mày", "cút"]` (so sánh không phân biệt hoa thường, theo ranh giới từ).
  - Thêm vào `crowdSim.test.ts` (dùng helper `placeNpcAhead(sim, dist)`, gọi `sim.step` với `CrowdPlayer` ở xe, `speed = 15`, đi về hướng NPC):
```ts
test("fast vehicle makes npc ahead dodge and bark once", () => { /* 1 npc @ 12m ahead → sau 1 bước: state "dodging", events có "dodge", bubbles.length === 1 */ });
test("slow vehicle does not trigger dodge", () => { /* speed 3 → state "walking" */ });
test("horn startles npc ahead and turns head", () => { /* hornPressed, npc 10m ahead → "startled", |headYaw - hướng tới player| < 0.2 */ });
test("horn ignores npc behind player", () => { /* npc 10m phía sau → không đổi state */ });
test("collision knocks down, then npc gets up and walks", () => { /* npc trong bán kính va chạm, không kịp né → "fallen", event "collision"; sau 3s "gettingUp"; sau 4,1s "walking" */ });
test("onlookers within 15m watch the fallen npc, max 2 barks", () => { /* 5 npc trong 15m → state "watching", số bubble onlooker ≤ 2 */ });
test("walking player never knocks npcs down", () => { /* mode walk, speed 5.6, chạm NPC → không có "fallen" */ });
```
- [ ] **Step 2: Chạy, xác nhận fail.** `npx vitest run src/crowd/`
- [ ] **Step 3: Viết hành vi trong `crowdSim.ts` và `barks.ts`** cho test pass.
- [ ] **Step 4: Chạy test pass.** `npx vitest run && npx tsc --noEmit`
- [ ] **Step 5: Viết `CrowdBubbleOverlay.ts`, nối shell/viewport/audio/types** như mô tả ở trên.
- [ ] **Step 6: Kiểm tra thủ công.** Lái xe máy lao vào đám đông: NPC né, có bong bóng và tiếng la. Đâm trúng: NPC ngã rồi đứng dậy, người xung quanh quay lại nhìn, có toast phạt "Va chạm người đi bộ", xe khựng lại. Đi bộ phía sau một NPC rồi bấm `H`: NPC quay lại và tránh sang bên. FPS ≥ 55.
- [ ] **Step 7: Commit** `git commit -m "feat(web): crowd reacts to player (dodge, horn, collision, onlookers, bubbles)"`

---

### Task 5: Tuần tra Giao thông (Mô phỏng) ở ngã tư + còi thổi khi vượt đèn đỏ

**Files:**
- Modify: `src/crowd/crowdSim.ts`, `src/crowd/crowdSim.test.ts`, `src/components/SaigonViewport3D.tsx`, `src/components/DigitalTwinShell.tsx`, `src/components/SaigonAudioEngine.ts`, `src/components/SaigonGameplayData.ts`

**Interfaces:**
- Consumes: `PATROL_ARCHETYPE`, `CrowdEvent` (Task 2, 4).
- Produces:
  ```ts
  // CrowdSim
  notifyRedLightViolation(x: number, z: number, nowSec: number): boolean; // true nếu có tuần tra trong 40m chứng kiến
  // SaigonAudioEngine
  public playWhistle(): void; // hai tiếng "tuýt" ~2,8 kHz, mỗi tiếng 0,18s
  // SaigonGameplayData
  NPC_ARCHETYPE_NAMES[6] = "Tuần tra Giao thông (Mô phỏng)"
  ```

**Hành vi:**
- Mỗi bước, chọn tối đa 2 nút đèn trong `input.signals` gần người chơi nhất, trong phạm vi 250m. Mỗi nút có một NPC tuần tra (archetype 6, trạng thái `patrol`, đứng yên) ở điểm làn vỉa hè gần nút nhất, qua `lanesNear(signal, 25)`. Nút ra khỏi top 2 thì xóa NPC tuần tra của nút đó. NPC tuần tra không bị tính vào mật độ đám đông, không đi bộ, nhưng vẫn né và vẫn ngã như người khác.
- `notifyRedLightViolation`: NPC tuần tra gần nhất trong 40m chuyển sang `whistling` 2s, quay mặt về điểm vi phạm, hiện bong bóng `whistle`, đưa sự kiện `{kind: "whistle"}` vào đầu ra của bước kế tiếp.
- Viewport: ngay sau chỗ gọi `onViolationRef.current({ type: "red_light", ... })`, gọi `crowd.notifyRedLightViolation(sig.x, sig.z, now / 1000)`. Mức phạt giữ nguyên như hiện tại.
- Shell: sự kiện `whistle` gọi `audioRef.current?.playWhistle()`. Hội thoại `[E]` với archetype 6 là 2 câu lịch sự nhắc luật (đội mũ bảo hiểm, dừng đúng vạch), tip về hệ thống 12 điểm GPLX.

- [ ] **Step 1: Viết test fail** trong `crowdSim.test.ts`:
```ts
test("spawns at most 2 patrol officers at nearest signals within 250m", () => { /* 4 signals ở 50,100,200,400m → đúng 2 npc archetype 6 gần 50m & 100m */ });
test("patrol officers do not count toward crowd density", () => { /* tổng NPC không phải tuần tra vẫn = targetCrowdSize */ });
test("red-light violation near officer triggers whistle", () => { /* notify tại signal 50m → true; bước sau: state "whistling", events có "whistle", 1 bubble */ });
test("violation far from any officer returns false", () => { /* notify tại (2000,2000) → false, không event */ });
```
- [ ] **Step 2: Chạy, xác nhận fail.** `npx vitest run src/crowd/crowdSim.test.ts`
- [ ] **Step 3: Viết hành vi**, rồi nối viewport, shell, audio và dialogue.
- [ ] **Step 4: Kiểm tra.** `npx vitest run && npx tsc --noEmit`. Chạy thủ công: lái qua ngã tư đèn đỏ có NPC tuần tra đứng gần, phải nghe tiếng còi thổi, thấy bong bóng, nhận toast phạt như cũ. Bấm `E` cạnh NPC tuần tra thì hội thoại mở đúng tên.
- [ ] **Step 5: Commit** `git commit -m "feat(web): simulated traffic patrol at intersections whistles on red-light runs"`

---

### Task 6: NPC với NPC: đi nhóm, trò chuyện, ngồi quán, người bán mời khách

**Files:**
- Modify: `src/crowd/crowdSim.ts`, `src/crowd/crowdSim.test.ts`

**Hành vi:**
- **Nhóm:** khi sinh NPC, 25% là trưởng nhóm kèm 1–2 người đi theo (`following`, cùng `groupId`). Người đi theo bám vị trí trưởng nhóm, lệch 0,7m sang ngang hoặc lùi 0,9m, cùng tốc độ (cho phép nhanh hơn 1,3 lần để đuổi kịp). Trưởng nhóm bị xóa thì người đi theo thành `walking`.
- **Trò chuyện:** hai NPC `walking` không cùng nhóm, cách nhau < 2,5m, cả hai đã hết `cooldownUntil`, có xác suất 0,15 cho mỗi lần chạm mặt (mỗi cặp xét một lần mỗi 3s). Khi xảy ra, cả hai chuyển sang `chatting` cùng thời lượng ngẫu nhiên 4–10s, quay mặt vào nhau, pose `stand`. Bong bóng xen kẽ `chatA` rồi `chatB`, mỗi câu 2,5s. Kết thúc thì đặt `cooldownUntil = nowSec + 60`.
- **Quán:** mỗi quán mở (`input.stalls`) trong `radiusM` có 4 ghế, mỗi ghế cách quán 1,6m theo các góc 0, 90, 180, 270°, cộng thêm một người bán (archetype 2, trạng thái `vending`, đứng cạnh quán 1m). NPC `walking` đi qua trong vòng 20m một quán còn ghế trống, với xác suất 0,3 mỗi quán, sẽ chuyển sang `toSeat`: đi thẳng tới ghế (đoạn này được phép rời làn vì ghế nằm trên vỉa hè) rồi `sitting` 20–60s, pose `sit`, rồi về làn gần nhất và tiếp tục `walking`. Quán đóng thì người đang ngồi đứng dậy. Người bán chào (bong bóng `vendor`) khi một NPC `walking` hoặc người chơi đi qua trong 4m, cooldown 15s. Người bán không tính vào mật độ.
- Các trạng thái phản ứng ở Task 4 (né, giật mình, ngã) được ưu tiên hơn mọi trạng thái xã hội.

- [ ] **Step 1: Viết test fail:**
```ts
test("about a quarter of spawns are groups whose members stay within 2m of leader", () => { /* sau 300 bước: tỉ lệ npc có groupId ∈ [0.35, 0.65] (2–3 người/nhóm); mọi follower cách leader ≤ 2m */ });
test("two passing walkers can start a chat, face each other, then cool down", () => { /* rng cố định: 2 npc đối đầu trên cùng làn → cả hai "chatting" cùng stateUntil; |yaw_a - (yaw_b+π)| < 0.2; sau khi hết, không chat lại trong 60s */ });
test("open stall gets a vendor and up to 4 seated customers", () => { /* 1 stall mở, 300 bước → đúng 1 npc "vending"; số "sitting" ≤ 4, mỗi người cách stall 1.6±0.1m */ });
test("closing a stall makes seated customers leave", () => { /* stall biến mất khỏi input.stalls → không còn "sitting" sau 1 bước */ });
test("vendor invites passing player once per cooldown", () => { /* player đi qua 3m → 1 bubble vendor; đứng lại 10s → không thêm; sau 15s → thêm */ });
test("reaction overrides chatting", () => { /* npc đang chatting, xe lao tới → "dodging" */ });
```
Cập nhật test `walkers keep sidewalk offset…` để bỏ qua NPC ở `toSeat`, `sitting`, `vending`, `chatting`, `following` khi kiểm khoảng lệch, và thêm:
```ts
test("no stationary npc is ever in a carriageway", () => { /* 1800 bước, 8h, có stall: mọi npc ở chatting/sitting/vending/watching/waitingToCross có inCarriageway === false */ });
```
Một cuộc trò chuyện chỉ bắt đầu nếu cả hai NPC đều có `inCarriageway` false. Ghế quán nằm trong lòng đường thì bị bỏ.
- [ ] **Step 2: Chạy, xác nhận fail.**
- [ ] **Step 3: Viết hành vi.** Test perf của Task 2 phải vẫn pass (< 1,5 ms).
- [ ] **Step 4: Chạy test pass**, `npx tsc --noEmit`. Kiểm tra thủ công: 8h sáng ở một con đường C1 có quán thì thấy người ngồi quán, có nhóm đi cùng nhau, có người dừng nói chuyện kèm bong bóng.
- [ ] **Step 5: Commit** `git commit -m "feat(web): crowd social life (groups, chats, stall dining, vendors)"`

---

### Task 7: NPC với xe: qua đường khi đèn đỏ, còi khi kẹt xe

**Files:**
- Create: `src/crowd/jam.ts`, test `src/crowd/jam.test.ts`
- Modify: `src/crowd/crowdSim.ts`, `src/crowd/crowdSim.test.ts`, `src/components/SaigonAudioEngine.ts`, `src/components/SaigonViewport3D.tsx`, `src/components/DigitalTwinShell.tsx`

**Interfaces:**
- Produces:
  ```ts
  // SaigonViewport3D prop mới: onJamLevel: (level: number) => void
  export function jamHonkLevel(vehicles: readonly VehicleAgentDto[], px: number, pz: number): number;
  // 0 nếu số xe trong 60m < 6; ngược lại = tỉ lệ xe trong 60m có speed_kmh < 5, kẹp [0, 1]
  // SaigonAudioEngine
  public setJamLevel(level: number): void; // level 0..1: phát "bíp" ngẫu nhiên ở tốc độ level × 3 lần/giây, cao độ 480–620 Hz
  ```

**Hành vi qua đường:** NPC `walking` tới đầu làn, nếu có đèn (`input.signals`) trong 25m, với xác suất 0,5 sẽ tìm điểm qua đường. Điểm qua đường là một đầu làn khác trong `endsNear(signal, 30)`, cách vị trí hiện tại 8–40m. NPC chuyển sang `waitingToCross` (pose `stand`, quay mặt về phía bên kia đường) cho tới khi đèn của nút đó có `light === 2`, sau đó `crossing`: đi thẳng tới đích với tốc độ 1,4 m/s. Nếu đèn đổi khi đang qua, tốc độ tăng 1,8 lần và vẫn đi tiếp. Tới nơi thì nhập làn đích và quay về `walking`. Chờ quá 90s thì bỏ cuộc và quay đầu.

**Viewport:** cứ 500ms gọi `audio.setJamLevel(jamHonkLevel(vehiclesRef.current, ps.x, ps.z))` qua một callback prop mới `onJamLevel(level)` sang shell. Ở observer thì gọi với 0.

- [ ] **Step 1: Viết test fail.** `jam.test.ts`: 5 xe đứng yên thì `0`. 10 xe trong 60m, 8 xe đứng yên thì `0.8`. Xe ở ngoài 60m không tính.
`crowdSim.test.ts`:
```ts
test("pedestrian waits at green, crosses only when node light is red", () => { /* ngã tư lưới có signal; npc tới đầu làn, rng cố định → "waitingToCross" khi light 0; đổi light 2 → "crossing"; tới đích → "walking" ở làn bên kia */ });
test("light changing mid-crossing makes npc hurry, not stop", () => { /* đang crossing, light 0 → vẫn crossing, speed ≈ 1.4×1.8 */ });
test("npcs in a carriageway are only walking across or crossing", () => { /* chạy 1800 bước có signals luân phiên; mọi npc có inCarriageway === true đều ở state "walking" hoặc "crossing" */ });
test("gives up after 90s waiting", () => { /* light luôn 0 → sau 90s không còn "waitingToCross" */ });
```
- [ ] **Step 2: Chạy, xác nhận fail.**
- [ ] **Step 3: Viết `jam.ts`, hành vi qua đường, `setJamLevel`, nối viewport và shell.**
- [ ] **Step 4: Kiểm tra.** `npx vitest run && npx tsc --noEmit`. Chạy thủ công: đứng ở ngã tư có đèn, thấy người chờ rồi băng qua vạch khi xe dừng đèn đỏ. Giờ cao điểm đứng cạnh chỗ kẹt xe thì nghe còi xe máy.
- [ ] **Step 5: Commit** `git commit -m "feat(web): pedestrians cross at red lights; jam honking"`

---

### Task 8: Nghiệm thu cuối

- [ ] **Step 1:** Run: `cd apps/navicity-web && npx vitest run && npx tsc --noEmit && npm run build`. Expected: tất cả pass, build thành công.
- [ ] **Step 2:** Chạy đúng 6 tiêu chí ở mục 9 của spec trên `npm run dev` với server Rust đang chạy, ghi lại FPS quan sát được ở từng cảnh. Tiêu chí nào trượt thì quay lại task sở hữu nó.
- [ ] **Step 3:** Cập nhật `docs/ROADMAP.md` (một dòng ghi đã xong phần đám đông cục bộ) rồi commit `docs: note local crowd interaction milestone`.
