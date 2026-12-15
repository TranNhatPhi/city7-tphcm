# NAVICITY — KIẾN TRÚC HỆ THỐNG TỔNG THỂ (MASTER ARCHITECTURE)

- **Phiên bản:** `1.0.0-locked` (Phase 0 — Architecture Baseline Approved · 2026-12-15)
- **Định vị hệ thống:** Nền tảng Mô phỏng Đô thị Mở rộng & Digital Twin TP.HCM (**Urban Simulation Platform**), với **NaviCity Open-World Game** là ứng dụng flagship đầu tiên.
- **Ngôn ngữ & Runtime:** Rust (Edition 2024 / Stable) · Bevy `0.20` (`wgpu` Vulkan 1.3 / DX12) · Avian3D `0.8`
- **Cấu hình Workstation Phát triển Thực tế (`Profile::Workstation128G`):** Intel Xeon E5-2699 v3 @ 2.30 GHz (**18 Nhân / 36 Luồng**, 45 MB L3 Cache, AVX2) · **128 GB DDR4 Quad-Channel RAM** · NVIDIA GeForce RTX 3060 (**12 GB VRAM**) · Windows 10 Pro for Workstations
- **Cấu hình Phát hành Demo Mục tiêu (`Profile::Consumer16G`):** CPU 4–6 nhân phổ thông · 16 GB RAM · GPU 8–12 GB VRAM

---

## 1. Triết lý Kiến trúc Cốt lõi (Architectural Principles)

1. **Platform-First, Game-as-Client (Tách rời Mô phỏng khỏi Đồ họa):**
   Toàn bộ lõi dữ liệu không gian, mạng lưới đường/hẻm, giao thông, dân cư và kinh tế đô thị nằm ở tầng **Headless Simulation Platform** (không phụ thuộc `wgpu`, cửa sổ hay âm thanh). Game 3D (`navicity-game`), công cụ chỉnh sửa (`navicity-editor`), và trình chạy mô phỏng quy hoạch/giao thông (`navicity-simulator`) đều là các ứng dụng khách (clients) gắn vào cùng một lõi.
2. **Offline-Heavy, Runtime-Zero-Copy (Tiền xử lý tối đa, Runtime siêu nhẹ):**
   Runtime **tuyệt đối không** đọc file `.osm.pbf`, không chạy biến đổi hệ tọa độ GIS (`PROJ`), không cắt đa giác hay sửa lỗi hình học khi đang chơi. Mọi thao tác nặng được biên dịch offline thành các gói dữ liệu nhị phân `.ncchunk` ánh xạ bộ nhớ trực tiếp (`rkyv` zero-copy + nén `lz4_flex`).
3. **Thiết kế theo Đặc tính Phần cứng Đa nhân Xung thấp & RAM Khổng lồ (`Many-Core / Modest Single-Clock / 128GB RAM`):**
   Trên hệ thống thực tế **Xeon E5-2699 v3 (18 nhân / 36 luồng @ ~2.3–2.8 GHz) + 128 GB RAM + RTX 3060 (12 GB VRAM)**, bài toán hiệu năng đảo chiều hoàn toàn: **băng thông song song đa luồng (36 CPUs) và bộ nhớ (128 GB RAM + 12 GB VRAM) cực kỳ dư dả**, nhưng **xung nhịp đơn nhân (`~2.3 GHz` Haswell-EP)** sẽ trở thành nút thắt nếu có bất kỳ tác vụ tuần tự nào dồn lên `Main Thread`. Kiến trúc bắt buộc:
   - **Cấm tuyệt đối nút thắt đơn luồng (Zero Serial Main-Thread Bottlenecks):** Chia dữ liệu thế giới theo **Spatial Shards (Quận / Sector)** để rải đều tải tính toán lên `12–16` luồng vật lý song song qua Bevy ECS & `Rayon`.
   - **GPU-Driven Indirect Rendering (`Vulkan 1.3 / Multi-Draw Indirect`):** Đẩy việc Frustum/Occlusion Culling và gom lệnh vẽ sang GPU RTX 3060 + gộp mesh theo Chunk để giữ thời gian ghi lệnh của luồng Render trên CPU `< 2.5 ms`.
   - **Tận dụng 128 GB RAM ở chế độ `Workstation128G`:** Giữ trọn bộ đồ thị đường-hẻm toàn TP.HCM, toàn bộ dân số Digital Twin quy mô **9.5 triệu dân (`~0.8 – 1.2 GB RAM` dạng bảng phẳng SoA)** và bộ đệm `.ncchunk` hàng chục GB thường trú ngay trong RAM (`0.0 ms` độ trễ đọc ổ cứng), trong khi vẫn duy trì cơ chế LRU Streaming cho bản build phát hành `Consumer16G`.
   - Giới hạn mô phỏng vật lý thân rắn `Avian3D` trong **Vùng Bong Bóng Tương Tác (`≤ 80m` – `120m`)** quanh người chơi để tránh khóa đồng bộ solver vật lý.
4. **Bản sắc Đô thị Sài Gòn là Kiến trúc Hạng nhất (Saigon-Native Domain Models):**
   Không áp đặt mô hình đô thị phương Tây. Hệ thống mạng lưới hỗ trợ trực tiếp cấu trúc **Đường trục → Đường phố → Hẻm xe hơi → Hẻm xe máy → Hẻm cụt/Hẻm thông**, kiến trúc **nhà ống mặt tiền kết hợp kinh tế vỉa hè**, và mô hình **dòng xe máy bán liên tục theo dải (Sub-lane Strip Continuum)** thay vì mô hình bám làn ô tô truyền thống.
5. **Độ chính xác tọa độ kép (`f64` GIS World + `f32` Floating-Origin Render):**
   Mọi tính toán địa lý và ranh giới lưu bằng `f64` theo hệ quy chiếu phẳng **UTM Zone 48N (EPSG:32648)** neo tại tâm Bến Thành. Tầng hiển thị Bevy tự động dịch gốc tọa độ (`Floating Origin`) theo ô `256m × 256m` sang `f32`, triệt tiêu hoàn toàn hiện tượng rung giật (jitter) dù mở rộng ra toàn bộ 2.095 km² của TP.HCM.

---

## 2. Kiến trúc Phân tầng 4 Lớp (4-Stratum System Architecture)

```mermaid
flowchart TD
    subgraph L3["TẦNG 3: ỨNG DỤNG ĐẦU CUỐI (APPLICATIONS)"]
        AppGame["navicity-game (Open-World 3D Game)"]
        AppEditor["navicity-editor (Bevy Feathers Map & Asset Studio)"]
        AppSim["navicity-simulator (Headless Digital Twin & Traffic Runner)"]
        AppCli["navicity-cli (Offline GIS & Chunk Compiler)"]
    end

    subgraph L2["TẦNG 2: ENGINE TƯƠNG TÁC & TRÌNH DIỄN 3D (INTERACTIVE RUNTIME)"]
        Render["navicity-render (Tropical PBR, WESL Shaders, LOD/HLOD, Weather Visuals)"]
        Stream["navicity-streaming (Floating Origin, Async Chunk Loader, GPU Batcher)"]
        Phys["navicity-physics (Avian3D Bubble Manager, Raycast & Vehicle Dynamics)"]
        Play["navicity-gameplay (Player, Camera, Vehicles, Missions, Audio, UI)"]
    end

    subgraph L1["TẦNG 1: NỀN TẢNG MÔ PHỎNG ĐÔ THỊ ĐỘC LẬP (HEADLESS URBAN PLATFORM)"]
        Traffic["navicity-traffic (Sub-lane Motorbike AI, Car AI, Signals, Routing)"]
        Npc["navicity-npc (Hybrid Utility AI, Daily Schedules, Perception, Dialogue Hooks)"]
        Urban["navicity-urban (Population Table, Sidewalk Economy, Weather State, Events)"]
        WorldModel["navicity-world (Spatial Grid, SaigonGraph Road/Alley, Parcel & Building Model)"]
        Core["navicity-core (Contracts, Coordinates, Deterministic Time, Events, Telemetry)"]
    end

    subgraph L0["TẦNG 0: PIPELINE DỮ LIỆU ĐỊA LÝ & ASSET (OFFLINE DATA COMPILER)"]
        OsmImp["navicity-geo-pipeline (OSM PBF Parser, UTM 48N, Topology Cleaner, Parcel Slicer)"]
        Gen["navicity-procgen (Saigon Shophouse/Alley Grammar, Road & Junction Mesh Baker)"]
        DataStore[("PostGIS / GeoPackage + Binary .ncchunk Store")]
    end

    AppGame --> Play
    AppGame --> Render
    AppGame --> Stream
    AppGame --> Phys
    AppEditor --> Render
    AppEditor --> Stream
    AppEditor --> Gen
    AppSim --> Traffic
    AppSim --> Npc
    AppSim --> Urban
    AppCli --> OsmImp
    AppCli --> Gen

    Play --> Traffic
    Play --> Npc
    Play --> Phys
    Render --> Stream
    Stream --> WorldModel
    Phys --> WorldModel

    Traffic --> WorldModel
    Npc --> WorldModel
    Npc --> Urban
    Urban --> WorldModel
    WorldModel --> Core
    Traffic --> Core
    Npc --> Core
    Urban --> Core

    OsmImp --> DataStore
    Gen --> DataStore
    DataStore -. "Zero-copy rkyv (.ncchunk)" .-> Stream
    DataStore -. "Graph & Population Pack" .-> WorldModel
```

---

## 3. Cấu trúc Repository & Lộ trình Phân rã Cargo Workspace

Để tránh "hàng chục crate rỗng" ở ngày đầu nhưng vẫn tận dụng triệt để **36 luồng biên dịch song song (`cargo build -j 32` + `lld`)** trên Xeon E5-2699 v3 và cô lập phạm vi giữa các AI Agent, workspace tuân thủ **Đồ thị Phụ thuộc Một chiều (Strict Acyclic Crate DAG)** và được mở khóa theo từng giai đoạn:

```text
c:\gta7-tphcm\
├── Cargo.toml                      # Workspace root, [workspace.dependencies], dev profiles tối ưu
├── rust-toolchain.toml             # Chốt Rust stable + rustfmt + clippy
├── .cargo/
│   └── config.toml                 # Cấu hình lld linker + flags tăng tốc build Windows
│
├── apps/
│   ├── navicity-game/              # [Wave 1] Binary game chính (3D runtime)
│   ├── navicity-cli/               # [Wave 1] Công cụ dòng lệnh: import OSM, validate, bake chunk
│   ├── navicity-editor/            # [Wave 2] Công cụ trực quan (Bevy 0.20 Feathers + PanOrbitCamera)
│   └── navicity-simulator/         # [Wave 3] Chạy mô phỏng headless tốc độ cao & benchmark
│
├── crates/
│   ├── navicity-core/              # [Wave 1] Hệ tọa độ, ID, Event contracts, Clock, Config, Tracing
│   ├── navicity-schema/            # [Wave 1] Định dạng nhị phân rkyv/serde cho .ncchunk, .ncgraph
│   ├── navicity-geo-pipeline/      # [Wave 1] Đọc OSM PBF, chiếu UTM 48N, làm sạch đồ thị đường & hẻm
│   ├── navicity-world/             # [Wave 1] Cấu trúc SaigonWorld, Spatial Index, Road/Alley Graph
│   ├── navicity-procgen/           # [Wave 2] Sinh hình học đường, giao lộ, hẻm, nhà ống, cầu, kênh
│   ├── navicity-streaming/         # [Wave 2] Quản lý Chunk, Floating Origin, LOD ring, Entity pooling
│   ├── navicity-render/            # [Wave 2] Vật liệu PBR nhiệt đới, WESL shaders, ánh sáng, mưa
│   ├── navicity-physics/           # [Wave 2] Tích hợp Avian3D theo vùng bong bóng 80m + điều khiển xe
│   ├── navicity-player/            # [Wave 2] Third-person controller, camera, lên/xuống xe, tương tác
│   ├── navicity-traffic/           # [Wave 3] Mô hình dải làn xe máy, ô tô, đèn tín hiệu, kẹt xe tràn hẻm
│   ├── navicity-npc/               # [Wave 3] Hybrid Utility AI, lịch trình ngày, nhận thức, hội thoại
│   ├── navicity-urban/             # [Wave 4] Dân số 500k bảng phẳng, kinh tế vỉa hè, thời tiết, sự kiện
│   └── navicity-gameplay/          # [Wave 4] Nhiệm vụ, mua bán, tiền tệ, save/load
│
├── assets/                         # Asset runtime cho Bevy AssetServer
│   ├── models/                     # Landmark GLB, modular facade kits, xe máy, xe hơi, NPC, cây xanh
│   ├── textures/                   # Texture Atlases nén BC7/BC5 + mipmaps
│   ├── shaders/                    # WESL / WGSL custom shaders (mặt đường ướt, mưa, instancing)
│   └── audio/                      # Âm thanh đô thị Sài Gòn (tiếng pô xe máy, rao hàng, mưa rào)
│
├── data/                           # Dữ liệu địa lý (tách khỏi git bằng .gitignore / Git LFS)
│   ├── raw/                        # saigon.osm.pbf, copernicus_dem_hcmc.tif, ward_boundaries.geojson
│   ├── intermediate/               # GeoPackage / SQLite / PostGIS dumps phục vụ kiểm tra trên QGIS
│   └── compiled/                   # world_manifest.json, saigon.ncgraph, chunks/x_y.ncchunk
│
├── docs/                           # Hồ sơ thiết kế kỹ thuật (Phase 0 Deliverables)
│   ├── ARCHITECTURE.md             # Tài liệu kiến trúc tổng thể (file này)
│   ├── GDD.md                      # Game Design Document
│   ├── TDD.md                      # Technical Design Document
│   ├── DATA_SOURCES.md             # Quy chuẩn dữ liệu OSM, DEM & tuân thủ giấy phép ODbL
│   ├── PERFORMANCE_BUDGET.md       # Ngân sách CPU/GPU/RAM/VRAM và tiêu chuẩn benchmark
│   ├── CODING_STANDARDS.md         # Quy ước Rust/Bevy ECS & ranh giới module cho AI Agents
│   └── adr/                        # Architecture Decision Records (ADR-001 .. ADR-004)
│
└── tests/                          # Kiểm thử tích hợp đa crate & deterministic simulation replay
```

### Quy tắc mở khóa Crate theo đợt (Wave Gating)
- **Wave 1 (Tuần 1–2):** Chỉ khởi tạo `navicity-core`, `navicity-schema`, `navicity-geo-pipeline`, `navicity-world`, `apps/navicity-cli`, `apps/navicity-game`.
- **Wave 2 (Tuần 3–4):** Mở khóa `navicity-procgen`, `navicity-streaming`, `navicity-render`, `navicity-physics`, `navicity-player`, `apps/navicity-editor`.
- **Wave 3 (Tháng 2–4):** Mở khóa `navicity-traffic`, `navicity-npc`, `apps/navicity-simulator`.
- **Wave 4 (Tháng 5+):** Mở khóa `navicity-urban`, `navicity-gameplay`.

---

## 4. Hệ Quy chiếu Không gian & Cấu trúc Phân mảnh Bản đồ

### 4.1. Chuỗi biến đổi Tọa độ (Coordinate Pipeline)
1. **Tọa độ gốc dữ liệu (Raw GIS):** `WGS84` (`lat: f64, lon: f64` — `EPSG:4326`).
2. **Chiếu phẳng Metric (Projected Metric):** `WGS84 / UTM Zone 48N` (`EPSG:32648`, đơn vị mét). TP.HCM nằm quanh kinh tuyến `106.70°E` (gần kinh tuyến trục `105°E`), độ biến dạng chiều dài `< 0.04%`.
3. **Gốc chuẩn Sài Gòn (`SAIGON_DATUM_UTM48N`):**
   - Neo cố định tại khu vực **Chợ Bến Thành / Công trường Quách Thị Trang** (`10.772500° N, 106.698000° E` → `Easting = 685_682.00 m, Northing = 1_191_354.00 m`).
   - Hệ trục chuẩn trong `navicity-core` (khớp quy ước bàn tay phải của Bevy):
     - `+X`: Hướng Đông (`Easting - Datum.E`)
     - `+Y`: Cao độ so với mực nước biển trung bình (`Elevation ASL`, mét)
     - `-Z`: Hướng Bắc (`-(Northing - Datum.N)`)
4. **Floating-Origin Render (`f64` → `f32`):**

```rust
/// Tọa độ tuyệt đối trong thế giới mô phỏng (độ chính xác sub-millimeter toàn TP.HCM)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WorldPos {
    pub x: f64, // Đông (+) / Tây (-) tính bằng mét từ Bến Thành
    pub y: f64, // Cao độ (m)
    pub z: f64, // Nam (+) / Bắc (-) tính bằng mét từ Bến Thành
}

/// Chỉ mục ô không gian 256m x 256m
#[derive(Clone, Copy, Debug, Hash, PartialEq, Eq)]
pub struct ChunkCoord {
    pub cx: i32, // floor(x / 256.0)
    pub cz: i32, // floor(z / 256.0)
}

/// Công thức ánh xạ sang Bevy Transform (f32) quanh chunk gốc hiện tại của Camera:
/// local_f32 = Vec3::new(
///     (world_pos.x - active_origin.cx as f64 * 256.0) as f32,
///     world_pos.y as f32,
///     (world_pos.z - active_origin.cz as f64 * 256.0) as f32,
/// );
```

### 4.2. Phân cấp Không gian 3 Tầng (Spatial Hierarchy)
| Cấp độ | Kích thước | Vai trò kỹ thuật |
| :--- | :--- | :--- |
| **Sector** | `2048m × 2048m` | Đơn vị phân vùng lưu trữ đĩa, HLOD tầm xa (Skyline Quận 1 / Landmark 81 nhìn từ xa), thống kê kinh tế - dân số vĩ mô. |
| **Chunk** | `256m × 256m` | Đơn vị **Streaming & Mesh Batching** chính. Mỗi chunk chứa 1 bộ mesh tĩnh đã gộp theo vật liệu (mặt đường, vỉa hè, khối nhà ống, mái nhà), danh sách instance prop/cây xanh, và NavMesh tile. |
| **MicroCell** | `32m × 32m` | Ô tra cứu va chạm cục bộ, cảm biến nhận thức NPC (vision/hearing), mật độ hàng rong vỉa hè và âm thanh môi trường. |

---

## 5. Kiến trúc Đô thị Đặc thù TP.HCM (Saigon Urban Domain Engine)

### 5.1. Đồ thị Giao thông Đa tầng & Hệ thống Hẻm (`SaigonGraph`)
Khác với bản đồ phương Tây chỉ trích xuất đường ô tô, `navicity-geo-pipeline` phân loại mọi tuyến đường/hẻm thành **5 cấp hình thái**:

| Hạng tuyến | Tên đặc trưng Sài Gòn | Bề rộng điển hình | Quyền lưu thông & Đặc điểm sinh hình học |
| :--- | :--- | :--- | :--- |
| **C0 — Arterial** | Đại lộ / Trục huyết mạch (Võ Văn Kiệt, Điện Biên Phủ) | `20m – 60m` | Phân cách cứng, làn hỗn hợp/làn ô tô riêng, cầu vượt, đèn pha nhiều nhịp. |
| **C1 — Urban Street** | Đường phố chính (Pasteur, Lê Lợi, Hai Bà Trưng) | `8m – 20m` | Vỉa hè hai bên (`1.5m – 5m`), cây xanh bóng mát, cửa hàng tầng trệt, đỗ xe máy trên vỉa hè. |
| **C2 — Car Alley** | *Hẻm xe hơi* | `3.5m – 6.0m` | Không có vỉa hè nổi, 1 ô tô lọt qua + xe máy lách hai bên, cột điện & biển số hẻm (`Hẻm 123/...`). |
| **C3 — Bike Alley** | *Hẻm xe máy / Hẻm thông* | `1.5m – 3.5m` | **Cấm ô tô.** Hai xe máy tránh nhau, ban công tầng trên đua ra, dây cáp, sào phơi đồ, quán nhỏ đầu hẻm. |
| **C4 — Micro Alley** | *Hẻm nhỏ / Hẻm cụt đi bộ* | `< 1.5m` | Chỉ người đi bộ hoặc dắt xe máy vào nhà, điểm sinh NPC cư dân nội khu. |

- **Cơ chế "Kẹt xe tràn vào hẻm" (Dynamic Alley Shortcut Routing):**
  Mỗi cạnh `C3 (Hẻm thông)` nối hai tuyến đường chính được đánh dấu thuộc tính `is_through_alley = true`. Khi mật độ trên tuyến `C0/C1` vượt ngưỡng `0.75`, hàm trọng số định tuyến của riêng **xe máy** tự động giảm chi phí qua các `hẻm thông` lân cận, tạo ra dòng xe máy rẽ vào hẻm né kẹt xe hoàn toàn tự nhiên.

### 5.2. Pipeline Kiến trúc Nhà phố & Chia lô Bổ sung (Dual-Mode Building Pipeline)
Dữ liệu OSM tại TP.HCM thường thiếu tag chiều cao (`building:levels`) hoặc chỉ vẽ ranh giới cả dãy phố mà thiếu từng căn nhà lẻ bên trong. Pipeline giải quyết bằng 2 chế độ kết hợp:

```mermaid
flowchart LR
    RawOSM["OSM Polygons + Road/Alley Block"] --> Check{"Có Footprint từng căn?"}
    Check -- "Có (Khu trung tâm)" --> Classify["Phân loại Hình thái Kiến trúc"]
    Check -- "Thiếu (Khối phố rỗng)" --> Subdivide["Chia lô OBB theo Mặt tiền Đường/Hẻm (3.8m - 4.5m)"]
    Subdivide --> Classify
    Classify --> Rules["Ước lượng Số tầng & Phong cách theo Quận/Cấp đường"]
    Rules --> Override{"Có trong Landmark Registry?"}
    Override -- "Có (Bitexco, Bến Thành...)" --> HandGLB["Gắn Asset Blender .glb Thủ công"]
    Override -- "Không" --> ProcMesh["Bake Khối Procedural + Modular Facade Atlas"]
    HandGLB --> ChunkPack["Đóng gói vào .ncchunk (LOD0..LOD3)"]
    ProcMesh --> ChunkPack
```

- **7 Nhóm Hình thái Công trình (`SaigonBuildingArchetype`):**
  1. `ShophouseTube` (*Nhà ống mặt tiền*): Rộng `3.2m – 5.5m`, sâu `12m – 25m`, cao `2 – 6` tầng; tầng trệt gắn module cửa cuốn/mái hiên/bảng hiệu kinh doanh, sân thượng có bồn nước inox/mái tôn.
  2. `AlleyHouse` (*Nhà trong hẻm*): Diện tích `20 – 65 m²`, cao `1 – 4` tầng, khối lầu đua ban công, mái tôn xanh/đỏ.
  3. `ColonialVilla` (*Biệt thự Pháp cổ Quận 1 / Quận 3*): Lùi sân vườn, tường rào, mái ngói dốc, cửa chớp gỗ.
  4. `OldApartmentBlock` (*Chung cư cũ kiểu Nguyễn Thiện Thuật / Thanh Đa*): Khối hộp dài, hành lang ngoài, lồng sắt ban công.
  5. `ModernTower` (*Cao ốc văn phòng / Chung cư cao tầng*): Khối đế thương mại + tháp kính/bê tông hiện đại.
  6. `MarketAndCivic` (*Chợ truyền thống, trường học, bệnh viện, đình/chùa*).
  7. `HeroLandmark` (*Công trình biểu tượng đặt bằng Blender `.glb`*).

---

## 6. Mô hình Giao thông Xe máy & Phân tầng Mô phỏng 4 Cấp (4-Tier Simulation LOD)

### 6.1. Mô hình Dải Làn Bán Liên tục cho Xe máy (`Sub-Lane Strip Model`)
Thay vì coi mỗi làn đường `3.5m` chỉ chứa được 1 xe nối đuôi nhau, mỗi cạnh đường được chia theo phương ngang thành các **Dải ảo (`Sub-lane Strips`, bề rộng `0.85m`)**:
- **Xe máy / Xe đạp:** Chiếm `1 dải` (`~0.85m`).
- **Ô tô con / Taxi:** Chiếm `2 – 3 dải` liền kề (`~2.0m`).
- **Xe buýt / Xe tải:** Chiếm `3 – 4 dải` liền kề (`~2.8m`).

Mỗi cạnh đường duy trì danh sách phương tiện đã sắp xếp theo tọa độ dọc `s` (`Vec<StripVehicle>`), cho phép kiểm tra khoảng trống phía trước và hai bên trong thời gian **`O(1)` trên bộ nhớ đệm CPU**:
- **Luồn lách & Đèn đỏ (`Filtering & Swarming`):** Khi ô tô dừng chờ đèn đỏ (chiếm dải 2–3), xe máy thấy dải 1 hoặc dải 4 còn trống sẽ tự động lách lên lấp đầy vạch dừng phía trước ô tô.
- **Qua giao lộ không đèn / Vòng xoay:** Điều tiết vận tốc theo ngưỡng **TTC (Time-To-Collision)** và khe hở ngang, tái hiện dòng xe đan cài mềm dẻo thay vì đứng chết cứng chờ nhường đường tuyệt đối.
- **Ma sát vỉa hè (`Sidewalk Friction`):** Dải ngoài cùng sát vỉa hè tự động giảm tốc hoặc bị chiếm chỗ tạm thời khi có xe buýt ghé trạm, xe máy tấp vào mua đồ ăn sáng, hoặc hàng rong lấn vỉa hè.

### 6.2. Kiến trúc 4 Tầng Chi tiết Mô phỏng (Simulation LOD Pyramid)
Đây là chìa khóa để thành phố mô phỏng tới **9.5 triệu cư dân toàn TP.HCM** trên máy trạm `Workstation128G` (hoặc `500k` dân ở chế độ `Consumer16G`) mà vẫn giữ **60 FPS ổn định** không làm nghẽn đơn nhân `2.3 GHz`:

```mermaid
flowchart TD
    T0["TIER 0 (0-100m): 80-160 Entities 3D + Avian3D Physics + Skeletal Anim @ 60 Hz"]
    T1["TIER 1 (100-400m): 500-1.500 Kinematic SoA + GPU Instancing / VAT @ 30-60 Hz"]
    T2["TIER 2 (400m-3km): 20k-80k Meso Graph Queue & Sub-lane Flow @ 10 Hz tren AsyncCompute Pool"]
    T3["TIER 3 (>3km / Toan TP.HCM): 500k - 9.5M CitizenTable (SoA ~0.8 GB RAM) Event Schedules"]

    T3 <-->|"Promote / Demote (3.000m)"| T2
    T2 <-->|"Hydrate / Dehydrate (400m)"| T1
    T1 <-->|"Activate / Sleep Physics (100m)"| T0
```

- **Bảo toàn Tính Nhân quả (Causal Continuity):** Khi bạn thấy kẹt xe lúc 17:30 ở ngã tư Hàng Xanh hoặc một người bán phở mở quán lúc 06:00 sáng, sự kiện đó được dẫn dắt thực sự từ lịch trình **Tier 3 → Tier 2**, và khi người chơi chạy xe tới gần (`< 300m`), hệ thống **Hydrate (hiện thực hóa)** các cá thể từ hàng đợi đồ thị thành thực thể 3D **Tier 1 / Tier 0** đúng chủng loại, mật độ và hướng di chuyển.
- **Chiến lược AI NPC (Hybrid AI — Không lạm dụng LLM):**
  - **99.9% hành vi hàng ngày:** Lịch trình sự kiện (`Schedule Table`) + `Utility AI` (chấm điểm nhu cầu: đói, trú mưa, đi làm, mua sắm) + `Hierarchical State Machine` chạy thuần Rust trong vài micro-giây.
  - **Hội thoại ngôn ngữ tự nhiên (Tùy chọn ở Phase 10):** Chỉ cung cấp qua một `DialogueProvider Trait` bất đồng bộ cho đúng **1 NPC đang trò chuyện trực tiếp với người chơi**, hoàn toàn tách khỏi vòng lặp frame 60 Hz.

---

## 7. Kiến trúc Đồng thời & Ngân sách Hiệu năng (Xeon E5-2699 v3 · 36 CPUs · 128GB RAM · RTX 3060 12GB)

### 7.1. Phân vùng 36 Luồng CPU trên Kiến trúc Dual-Ring Haswell-EP (`TaskPoolOptions`)
Vi xử lý **Intel Xeon E5-2699 v3** có **18 nhân vật lý / 36 luồng + 45 MB L3 Cache**, thiết kế đế HCC (High Core Count) gồm 2 vòng Ring Bus nội bộ. Nếu gom cả 36 luồng vào một pool duy nhất chạy tác vụ nhỏ mỗi frame, chi phí đồng bộ hàng rào (barrier sync) và tranh chấp Hyper-Threading FPU sẽ làm giảm FPS. Kiến trúc phân vùng cứng 36 luồng như sau:

| Pool / Nhóm Luồng | Số Luồng Cấp phát | Nhiệm vụ Chuyên biệt |
| :--- | :---: | :--- |
| **`Main & Render Submission`** | `2 luồng` | Xử lý sự kiện cửa sổ/input và đẩy gói lệnh vẽ `wgpu` (Vulkan 1.3 / DX12) đã gom lô sang RTX 3060. |
| **`ComputeTaskPool` (60 Hz Real-time)** | `14 luồng` | Gắn tương ứng nhân vật lý cho Bevy ECS song song, `Avian3D` solver, cập nhật phương tiện Tier 0 + Tier 1 bằng lệnh vector `AVX2/FMA3`. |
| **`AsyncComputeTaskPool` (Background Sim & ProcGen)** | `16 luồng` | Chạy nền liên tục **không chạm vào ngân sách frame 16.6ms**: Mô phỏng giao thông Meso Tier 2 toàn thành phố, lịch trình 9.5 triệu dân Tier 3, tìm đường động `ALT/CH`, và bake/giải nén `.ncchunk`. |
| **`IoTaskPool` & OS/Audio Headroom** | `4 luồng` | Đọc/ghi đĩa bất đồng bộ, truy vấn PostGIS/SQLite, trộn âm thanh không gian. |

### 7.2. Ngân sách Thời gian Khung hình trên Luồng Đơn Nhanh Nhất (60 FPS = `16.67 ms` @ `~2.3–2.8 GHz`)
Vì xung đơn nhân ở mức `2.3–2.8 GHz`, **đường găng tuần tự (Critical Serial Path)** mỗi frame phải luôn nằm dưới `14.5 ms`:

| Giai đoạn trên Đường găng (Critical Path) | Ngân sách tối đa / frame | Giải pháp triệt tiêu nghẽn đơn nhân |
| :--- | :---: | :--- |
| **GPU-Driven Render Extract & Indirect Submit** | `≤ 3.0 ms` | Bật GPU Culling & Multi-Draw Indirect của Bevy `0.20` (Vulkan 1.3); gộp tĩnh theo Chunk `< 600 draw calls`. |
| **Vật lý cục bộ (`Avian3D` Parallel Solver)** | `≤ 2.8 ms` | Giới hạn bán kính vật lý thân rắn `100m` (`≤ 150` dynamic bodies); chia đảo va chạm độc lập. |
| **Giao thông & NPC Tier 0 + Tier 1 (Sharded 14 luồng)** | `≤ 2.5 ms` | Chia mảng SoA thành 14 mảnh theo `Sector`, chạy song song lock-free với tập lệnh `AVX2`. |
| **Đồng bộ kết quả từ `AsyncCompute` (Tier 2/3 & Chunks)** | `≤ 1.2 ms` | Trao đổi qua kênh không khóa (`crossbeam` / double-buffered snapshot), giới hạn gắn tối đa `4 chunks/frame`. |
| **Gameplay, Animation (VAT + Skeletal) & Audio** | `≤ 3.0 ms` | Biến đổi xương song song trên `ComputeTaskPool`; đám đông > 80m dùng Vertex Animation Texture trên GPU. |
| **Dự phòng an toàn (Headroom)** | `~4.17 ms` | Đảm bảo không tụt dưới 60 FPS kể cả ở giao lộ đông đặc xe máy hay mưa lớn. |

### 7.3. Chế độ Bộ nhớ Kép: `Workstation128G` vs `Consumer16G` & Ngân sách `12 GB VRAM`
| Tài nguyên | `Profile::Workstation128G` (Máy phát triển & Digital Twin) | `Profile::Consumer16G` (Bản đóng gói Demo phổ thông) |
| :--- | :--- | :--- |
| **System RAM — Toàn trình** | **`16 GB – 64 GB`** (Tận dụng 128 GB Quad-Channel DDR4) | **`≤ 6.5 GB`** (Giới hạn chặt qua LRU Eviction) |
| **Bộ đệm Bản đồ `.ncchunk` trong RAM** | Giữ nóng **toàn bộ TP.HCM** trong In-Memory Arena (`0.0 ms` I/O) | Giữ vòng `13×13` chunks quanh người chơi (`~1.5 GB`) |
| **Quy mô Dân số Tier 3 (`CitizenTable`)** | **9.500.000 dân** (Trọn vẹn Digital Twin TP.HCM `~1.1 GB RAM`) | **500.000 dân** đại diện theo tỷ lệ (`~48 MB RAM`) |
| **VRAM RTX 3060 (`12.115 MB`)** | Sử dụng **`~8.2 GB VRAM`** (BC7/BC5 Facade Atlases `3.2 GB` + Chunk/HLOD Meshes `2.2 GB` + G-Buffer/Shadows `1.6 GB` + Instanced Vehicles/VAT `1.2 GB`), giữ **`~3.9 GB VRAM` trống** an toàn. | Tương thích GPU `8 GB VRAM` bằng cách hạ Mipmap bias 1 bậc (`~5.8 GB VRAM`). |

---

## 8. Kiến trúc Phối hợp Multi-Agent trong Google Antigravity

Để nhiều AI Agent phát triển song song mà không phá vỡ kiến trúc hay gây xung đột code:

```mermaid
flowchart LR
    Req["Sprint Task"] --> Arch["Lead Architect (navicity-core, navicity-schema, docs/)"]
    Arch --> Contract["Trait, Struct & Event Contracts"]
    Contract --> GIS["GIS Agent (navicity-geo-pipeline, navicity-cli)"]
    Contract --> World["World Agent (navicity-world, navicity-procgen, navicity-streaming)"]
    Contract --> Render["Render Agent (navicity-render, shaders)"]
    Contract --> Sim["Sim & AI Agent (navicity-traffic, navicity-npc, navicity-urban)"]
    Contract --> Play["Gameplay Agent (navicity-physics, navicity-player, navicity-gameplay)"]
    GIS --> Gate{"CI Gate: check + clippy + test"}
    World --> Gate
    Render --> Gate
    Sim --> Gate
    Play --> Gate
    Gate --> Merge["Lead Architect Review & Merge"]
```

### 6 Luật Bất khả xâm phạm cho AI Agents (Governance Rules)
1. **Contract-First Ownership:** Chỉ **Lead Architect** được quyền thay đổi `crates/navicity-core`, `crates/navicity-schema`, `Cargo.toml` gốc và `docs/ARCHITECTURE.md`. Các Specialist Agent làm việc trong crate được giao thông qua public traits và events.
2. **Không bao giờ sửa chéo crate:** Nếu `Traffic Agent` cần thêm thuộc tính chiều rộng hẻm từ `navicity-world`, agent đó phải gửi yêu cầu mở rộng schema lên `Lead Architect`, không tự ý sửa `navicity-world`.
3. **Cô lập Không gian Làm việc:** Khi chạy song song các subagent ghi file, sử dụng chế độ isolated workspace (`branch` / `share`) trên nhánh tính năng riêng, chỉ hợp nhất sau khi vượt qua `cargo test`.
4. **Kiểm thử Tất định (Deterministic Headless Tests):** Mọi hệ thống ở Tầng 0 và Tầng 1 (`geo-pipeline`, `world`, `traffic`, `npc`, `urban`) phải chạy được `cargo test` mà **không cần GPU hay cửa sổ hiển thị**.
5. **Tuân thủ Giấy phép Dữ liệu (ODbL & Asset Provenance):** Mọi dữ liệu trích xuất từ OpenStreetMap giữ nguyên siêu dữ liệu ghi công ODbL trong `data/compiled/ATTRIBUTION.txt`; không nhúng tài sản 3D không rõ bản quyền.
6. **Ngân sách Khung hình là Cổng chặn (Performance Regression Gate):** Mọi tính năng mô phỏng mới phải đi kèm benchmark `Criterion` hoặc kịch bản đo trong `navicity-simulator`.

---

## 9. Hồ sơ Quyết định Kiến trúc Đã Chốt (Locked Architecture Decision Records — ADRs)

| Mã ADR | Trạng thái | Quyết định Chính thức (Chốt ngày 2026-12-15) | Lý do Kỹ thuật |
| :--- | :---: | :--- | :--- |
| **ADR-001** | **LOCKED** | **Phạm vi V1 — 2 Bước Đồng tâm:**<br>• **V1a (30 ngày đầu — Vertical Slice `2.5 km × 2.5 km`):** Phường Bến Nghé + Bến Thành (Q.1) nối qua sông Sài Gòn / cầu Ba Son.<br>• **V1b (Milestone M1–M4):** Mở rộng trọn vẹn **Quận 1 + Quận 3 + Bình Thạnh** (`~28 km²`). | Bến Nghé/Bến Thành hội tụ đủ mọi bài toán khó nhất (chợ, đại lộ, nhà ống, hẻm, cao ốc, bờ sông, cầu). Khi pipeline `.ncchunk` chạy tốt trên `6.25 km²`, việc mở rộng ra Q1+Q3+Bình Thạnh chỉ là bài toán chạy batch dữ liệu và thêm landmark. |
| **ADR-002** | **LOCKED** | **Chiến lược Đồ họa:** Địa lý & Tỷ lệ đường/hẻm chính xác trước → Nâng cấp **Tropical PBR** (ánh sáng nhiệt đới, mưa & mặt đường ướt) theo lớp. | Dữ liệu hình học đường/hẻm/lô đất là móng nhà. Dùng vật liệu PBR chuẩn + ánh sáng nắng gắt/mưa ướt đặc trưng Sài Gòn giúp game có hồn ngay trên RTX 3060 mà không bị sa lầy làm asset AAA thủ công trước khi có gameplay. |
| **ADR-003** | **LOCKED** | **Kiến trúc Engine — 100% Rust-First:** Headless Rust Simulation Core + Bevy `0.20` (`wgpu` Vulkan 1.3/DX12 + `Avian3D 0.8` + `Feathers UI` + `WESL`). | Khai thác tối đa **36 luồng song song & 128 GB RAM** của Xeon E5-2699 v3 nhờ bộ lập lịch ECS song song tự động của Bevy và `Rayon` (tránh nghẽn đơn nhân `2.3 GHz`), biên dịch song song `-j 32` cực nhanh và chạy mượt nhiều Specialist Agents kiểm thử cùng lúc. |
| **ADR-004** | **LOCKED** | **Phương thức Phát triển — Wave-based Multi-Agent:**<br>• **Wave 1 (Foundation):** Lead Architect khóa `Cargo.toml`, `navicity-core` & `navicity-schema`.<br>• **Wave 2–4:** Phân luồng các Specialist Subagents song song theo ranh giới crate. | Dựng khung ban đầu bằng 1 kiến trúc sư duy nhất đảm bảo tính nhất quán tuyệt đối của hợp đồng API; sau khi hợp đồng cố định, các Specialist Subagents cho GIS, ProcGen, Shader, Traffic làm song song mà không gây xung đột. |
