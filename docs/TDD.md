# NAVICITY — TECHNICAL DESIGN DOCUMENT (TDD)

- **Phiên bản:** `1.0.0` (Phase 0 Locked)
- **Stack cốt lõi:** Rust Stable (Edition 2024) · Bevy `0.20.1` · Avian3D `0.8.0` · `osmpbf 0.3.8` · `rkyv 0.8` · `lz4_flex`

---

## 1. Ma trận Thư viện & Công nghệ Chốt (Dependency Matrix)

| Phân hệ | Crate / Công nghệ | Phiên bản | Lý do chọn & Phạm vi sử dụng |
| :--- | :--- | :---: | :--- |
| **ECS & 3D Engine** | `bevy` | `0.20.1` | ECS song song, `wgpu` (Vulkan 1.3 / DX12), `WESL` shaders, `CompressedImageSaver` (BCn), `Feathers` UI, `PanOrbitCamera`. |
| **3D Physics** | `avian3d` | `0.8.0` | Thuần Bevy ECS, solver đa luồng, quản lý ngủ/thức collider dễ dàng cho vùng bong bóng `100m`. |
| **OSM PBF Reader** | `osmpbf` | `0.3.8` | Đọc song song từng block `.osm.pbf` tốc độ cao trong `navicity-geo-pipeline` (chỉ dùng offline). |
| **Hình học 2D/GIS** | `geo`, `geo-types`, `rstar`, `earcutr` | Stable | Xử lý đa giác lô đất, R-Tree không gian, cắt tam giác mặt đường/mái nhà (chỉ dùng offline/procgen). |
| **Zero-Copy Binary** | `rkyv` + `lz4_flex` | `0.8` / `0.11` | Ánh xạ `.ncchunk` và `.ncgraph` trực tiếp từ RAM/mmap vào struct Rust mà không tốn bước parse/deserialize. |
| **Đa luồng Dữ liệu** | `rayon`, `crossbeam-channel` | `1.10` / `0.5` | Xử lý GIS đa nhân (36 CPUs) và kênh truyền snapshot không khóa giữa `AsyncCompute` và `Main World`. |
| **RNG Tất định** | `rand`, `rand_chacha` | `0.8` / `0.3` | `ChaCha8Rng` khởi tạo theo `(world_seed, chunk_id, entity_id)` đảm bảo tái lập 100% thế giới & replay. |
| **Logging & Profiling** | `tracing`, `bevy_diagnostic` | Stable | Đo thời gian từng `SystemSet`, xuất Chrome Trace / Tracy spans. |
| **Benchmark** | `criterion` | `0.5+` | Kiểm thử chống tụt hiệu năng cho giao thông, tìm đường và nạp chunk. |

---

## 2. An toàn Kiểu Tọa độ ở Mức Trình biên dịch (Compile-Time Coordinate Type Safety)

Một lỗi kinh điển trong game thế giới mở là cộng nhầm tọa độ GPS/GIS với tọa độ cục bộ của mesh. `navicity-core` khóa cứng 3 không gian tọa độ bằng kiểu riêng biệt (không cho phép cộng chéo trực tiếp):

```rust
/// 1. Tọa độ Địa lý Gốc (WGS84 - EPSG:4326), chỉ dùng ở biên nhập/xuất GIS
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GeoCoord {
    pub lat_deg: f64,
    pub lon_deg: f64,
}

/// 2. Tọa độ Thế giới Mô phỏng Chuẩn (UTM 48N quy về tâm Chợ Bến Thành, đơn vị: mét, f64)
/// Quy ước trục: +X = Đông, +Y = Cao độ ASL, -Z = Bắc (khớp hệ trục bàn tay phải của Bevy)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WorldPos {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

/// 3. Tọa độ Hiển thị Cục bộ quanh Chunk Gốc của Camera (f32)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LocalRenderPos(pub bevy::math::Vec3);
```

- **Hằng số Datum Sài Gòn (`SAIGON_DATUM_UTM48N`):**
  - `DATUM_LAT = 10.772500`, `DATUM_LON = 106.698000`
  - `DATUM_UTM_EASTING = 685_682.00` (m), `DATUM_UTM_NORTHING = 1_191_354.00` (m)
  - Công thức chuyển đổi `UTM (E, N, H)` → `WorldPos`:
    - `x = E - 685_682.00`
    - `y = H`
    - `z = -(N - 1_191_354.00)` (đi về phía Bắc như Bình Thạnh thì `N` tăng → `z` âm, đúng chuẩn `-Z` là hướng Bắc của Bevy Camera).

---

## 3. Đặc tả Định dạng File Nhị phân Nội bộ (`navicity-schema`)

### 3.1. Đồ thị Đô thị Đa phương thức (`saigon.ncgraph`)
Lưu trữ dưới dạng **CSR (Compressed Sparse Row)** phẳng để duyệt tìm đường `ALT / Contraction Hierarchies` và mô phỏng Meso trên bộ nhớ đệm L3 `45 MB` của Xeon E5-2699 v3:

```rust
pub struct CompiledSaigonGraph {
    pub magic: [u8; 8],              // b"NCGRAPH1"
    pub version: u32,
    pub nodes: Vec<GraphNode>,       // Giao lộ, đầu hẻm, điểm cụt
    pub first_edge: Vec<u32>,        // CSR row pointer (len = nodes.len() + 1)
    pub edges: Vec<GraphEdge>,       // Cạnh có hướng (đường 2 chiều = 2 cạnh ngược nhau)
    pub edge_polylines: Vec<[f64; 3]>, // Hình học chi tiết cho nội suy vị trí xe
}

pub struct GraphEdge {
    pub target_node: u32,
    pub osm_way_id: u64,
    pub road_class: RoadClass,       // C0_Arterial, C1_Street, C2_CarAlley, C3_BikeAlley, C4_Foot
    pub length_m: f32,
    pub width_m: f32,
    pub strip_count: u8,             // floor(usable_width_m / 0.85) — số dải xe máy
    pub speed_limit_mps: f32,
    pub flags: u16,                  // BIT_THROUGH_ALLEY | BIT_BRIDGE | BIT_TUNNEL | BIT_SIDEWALK
}
```

### 3.2. Gói Không gian Ô 256m (`.ncchunk`)
Mỗi file `data/compiled/chunks/{cx}_{cz}.ncchunk` gồm Header `32 bytes` + khối nén `LZ4` chứa `ArchivedChunkPayload` (`rkyv`):
1. **Terrain Grid:** Lưới cao độ `33 × 33` mẫu `f32` (bước lưới `8m`) + mặt nạ sông/kênh.
2. **Batched Static Meshes (Gộp sẵn theo Slot Vật liệu):**
   - `Slot 0`: Mặt đường nhựa + vạch kẻ UV (`AsphaltRoadArray`).
   - `Slot 1`: Mặt hẻm bê tông xi măng (`ConcreteAlleyArray`).
   - `Slot 2`: Vỉa hè gạch con sâu / đá granite (`SidewalkArray`).
   - `Slot 3`: Khối thân nhà phố & mặt tiền (`SaigonFacadeAtlasArray` với `material_variant_id` nhúng trong vertex attribute).
   - `Slot 4`: Mái tôn, mái ngói, sân thượng (`RoofAtlasArray`).
   - *Kết quả:* Cả một ô phố `256m × 256m` với 300 căn nhà ống chỉ tốn **5 lệnh vẽ tĩnh (5 static draw calls)** ở `LOD0`, và **1 lệnh vẽ gộp duy nhất** ở `LOD2`!
3. **Instanced Props & Landmarks:** Danh sách `(PrefabId, Transform, Seed)` cho cây xanh, cột điện, đèn giao thông, biển báo, bồn nước inox và liên kết `.glb` cho công trình biểu tượng.
4. **Parcel & Spawn Metadata:** Cửa ra vào nhà ở, mặt bằng kinh doanh vỉa hè (khung giờ mở cửa, sức chứa khách), điểm đỗ xe máy.

---

## 4. Kiến trúc Lập lịch Vòng lặp Bevy ECS (`Schedule Pipeline`)

Để không bao giờ gây nghẽn trên xung đơn nhân `2.3 GHz` của Xeon E5-2699 v3, các hệ thống được chia vào các `SystemSet` tách biệt hoàn toàn quyền ghi dữ liệu:

```mermaid
flowchart LR
    subgraph MainSchedules["Chu kỳ Frame Chính (ComputeTaskPool - 14 Luồng Vật lý)"]
        In["PreUpdate: Input + Poll Async Snapshots"] --> Fix["FixedUpdate (60 Hz): Tier-0 Physics + Micro Steering"]
        Fix --> Upd["Update: Tier-1 Kinematic Shards + Player + Camera"]
        Upd --> Post["PostUpdate: Floating-Origin Shift + Transform Sync (f64 -> f32)"]
        Post --> Rnd["Render (Vulkan 1.3): GPU Culling + Indirect Draw"]
    end

    subgraph AsyncPool["Hậu cảnh Liên tục (AsyncComputeTaskPool - 16 Luồng)"]
        Meso["Tier-2 Meso Traffic (10 Hz toàn TP.HCM)"]
        Macro["Tier-3 9.5M Citizen Schedule Engine"]
        Route["Dynamic ALT/CH Pathfinding Workers"]
        ChunkIO["Chunk LZ4 Decompress & rkyv Map"]
    end

    Meso -. "Double-Buffered Edge Density & Hydrate Queue" .-> In
    Macro -. "Trip Spawn Events" .-> Meso
    Route -. "Completed Paths" .-> In
    ChunkIO -. "Ready Chunk Payloads (Max 4/frame)" .-> In
```

---

## 5. Hợp đồng Tất định & Khả năng Chạy Headless (`Headless Determinism Contract`)

1. Các crate `navicity-core`, `navicity-schema`, `navicity-world`, `navicity-traffic`, `navicity-npc`, `navicity-urban` **cấm import** `bevy::render`, `bevy::window`, `bevy::winit`, `bevy::pbr`, `bevy::audio`.
2. Thời gian mô phỏng bên trong Tầng 1 chỉ đọc từ `Res<SimClock>` (`tick: u64`, `dt_sec: f32` cố định), không gọi `std::time::Instant::now()` trong logic ra quyết định của AI.
3. Với cùng một `world_seed` và kịch bản đầu vào, chạy `navicity-simulator --ticks 36000` hai lần liên tiếp phải cho ra mã băm trạng thái `blake3(sim_state)` **giống hệt nhau 100%** (phục vụ kiểm thử tự động cho các AI Agents và so sánh kịch bản quy hoạch giao thông).
