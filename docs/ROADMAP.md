# NAVICITY — LỘ TRÌNH PHÁT TRIỂN A–Z & BẢNG THEO DÕI TIẾN ĐỘ (MASTER ROADMAP)

- **Phiên bản:** `1.0.0` (Phase 0 Locked — 2026-12-15)
- **Chiến lược thực thi:** 4 Sóng Kiến trúc (Waves 1–4) · 12 Sprints · 4 Cột mốc Bắt buộc (M1 → M4)

---

## 1. Kế hoạch Tác chiến 30 Ngày Đầu Tiên (`V1a: Bến Nghé – Bến Thành – Cầu Ba Son`)

Mục tiêu 30 ngày đầu: Đi từ con số 0 tới **Saigon City Prototype 3D chạy mượt 60 FPS** trên khu vực `2.5 km × 2.5 km` trung tâm Quận 1 nối qua sông Sài Gòn.

| Tuần | Mục tiêu Trọng tâm | Hạng mục Kỹ thuật Cụ thể | Đầu ra Kiểm chứng (Deliverable) |
| :---: | :--- | :--- | :--- |
| **Tuần 1**<br>*(Ngày 1–7)* | **Foundation & Wave 1 Workspace** | • Cài đặt Rust Stable + `lld` linker trên `DESKTOP-I0GEPDJ`<br>• Dựng Cargo Workspace Wave 1 (`navicity-core`, `navicity-schema`, `navicity-world`, `navicity-game`, `navicity-cli`)<br>• Cấu hình `TaskPoolOptions` 36 luồng, `WorldPos (UTM 48N)`, `PanOrbitCamera` + Free-fly Camera, Tracing HUD & nạp thử `.glb` | Cửa sổ 3D Bevy `0.20` chạy 60 FPS, hiển thị lưới tọa độ chuẩn tâm Bến Thành + HUD chẩn đoán. |
| **Tuần 2**<br>*(Ngày 8–14)* | **Saigon GIS Pipeline** | • Tải & cắt gói dữ liệu OSM `v1a_ben_nghe` (`6.25 km²`) + DEM<br>• Xây `navicity-geo-pipeline`: chiếu UTM 48N, hàn giao lộ, phân loại 5 cấp đường & **hẻm Sài Gòn (`C0..C4`)**<br>• Trích xuất footprint công trình, bờ sông Sài Gòn & xuất `saigon.ncgraph` | Bộ công cụ `navicity-cli import & validate` xuất ra đồ thị đường/hẻm sạch 100% có kiểm thử tự động. |
| **Tuần 3**<br>*(Ngày 15–21)* | **3D Saigon Generator (Wave 2)** | • Mở khóa `navicity-procgen`, `navicity-streaming`, `navicity-render`<br>• Sinh mặt đường nhựa, vỉa hè, **hẻm bê tông**, sông Sài Gòn & cầu Ba Son<br>• Sinh khối **nhà ống mặt tiền**, nhà trong hẻm, cao ốc Bến Nghé, gộp mesh vào `.ncchunk` (`256m`) + Floating Origin + ánh sáng nhiệt đới | Bay camera khắp khu Bến Thành – Nguyễn Huệ – Bạch Đằng – Cầu Ba Son 3D với `< 600 draw calls`. |
| **Tuần 4**<br>*(Ngày 22–30)* | **Living Slice Prototype** | • Mở khóa `navicity-physics` (`Avian3D` bubble `100m`) & `navicity-player`<br>• Nhân vật đi bộ trên vỉa hè & đi xuyên qua hẻm<br>• Bản mẫu NPC đi bộ đầu tiên & dòng xe máy thử nghiệm di chuyển trên đồ thị đường<br>• Đo benchmark thực tế trên Xeon E5-2699 v3 + RTX 3060 | **Milestone M1 Sớm (V1a Prototype):** Đi bộ & quan sát khu trung tâm Sài Gòn 3D sống động đầu tiên. |

---

## 2. Lộ trình 12 Giai đoạn & 4 Cột mốc Lớn (Master Milestones)

- **M1 — First City (Hoàn thành Phase 0 → Phase 4):** Pipeline `.ncchunk` hoàn chỉnh; mở rộng từ `V1a (6.25 km²)` ra trọn vẹn **`V1b: Quận 1 + Quận 3 + Bình Thạnh (~28 km²)`** với đầy đủ đường phố, mê cung hẻm, kênh Nhiêu Lộc – Thị Nghè, sông Sài Gòn, cầu và 7 hình thái kiến trúc.
- **M2 — Living City (Hoàn thành Phase 5 → Phase 8):** Vật liệu PBR nhiệt đới, chu kỳ ngày/đêm, mưa rào làm ướt mặt đường (`WESL`), điều khiển người chơi + lái xe máy, NPC đi bộ và **hệ thống giao thông dải làn xe máy (`Sub-Lane Strip Model`)** biết luồn đèn đỏ và rẽ tắt vào hẻm thông khi kẹt xe.
- **M3 — Smart City (Hoàn thành Phase 9 → Phase 10):** Bảng dân số phẳng quy mô hàng triệu người trên `128 GB RAM`, lịch trình 24h, kinh tế vỉa hè theo khung giờ, cửa hàng mở/đóng cửa, hội thoại, nhiệm vụ và hệ thống lưu/nạp trạng thái.
- **M4 — Open World & Digital Twin Platform (Hoàn thành Phase 11 → Phase 12):** Hoàn thiện HLOD tầm xa, mở rộng khả năng nạp toàn TP.HCM (`2.095 km²`), hoàn thiện `navicity-editor` (`Bevy Feathers`) + `navicity-simulator` headless, kiểm định bản quyền ODbL và đóng gói bản Demo `Consumer16G` + `Workstation128G`.

---

## 3. Checklist Quản trị Tổng thể A–Z (`19/56` Hoàn thành — Tiến độ: `33.9%`)

### A. Foundation (`7/7` — HOÀN THÀNH)
- [x] Product specification (`GDD.md`)
- [x] Kiến trúc tổng thể & đặc tả kỹ thuật (`ARCHITECTURE.md`, `TDD.md`, `PERFORMANCE_BUDGET.md`, `CODING_STANDARDS.md`, `DATA_SOURCES.md`)
- [x] Rust toolchain (`rustup`, `rustc 1.100.1` stable + Visual Studio 2022 BuildTools MSVC trên Windows)
- [x] Bevy `0.20.1` application chạy cửa sổ 3D (`apps/navicity-game`) + Web Digital Twin (`apps/navicity-server` + `apps/navicity-web`)
- [x] Cargo workspace Wave 1 (`navicity-core`, `navicity-schema`, `navicity-world`, `navicity-geo-pipeline`, `navicity-cli`, `navicity-game`, `navicity-server`)
- [x] Git workflow & `.gitignore`
- [x] Automated testing & `clippy -D warnings` baseline (`10/10` pass, `0 warnings`)

### B. Geospatial (`7/7` — HOÀN THÀNH)
- [x] OSM data acquisition (`data/raw/v1a_ben_nghe.osm.json` — `4.1 MB`, `26.798` nodes, `6.221` ways)
- [x] Coordinate transformation (`WGS84 → UTM 48N SAIGON_DATUM` chính xác `< 5 cm` tại Chợ Bến Thành)
- [x] GIS pipeline (`crates/navicity-geo-pipeline/src/osm_compiler.rs` & `navicity-cli compile-osm`)
- [x] Road & 5-class Alley (`Hẻm`) extraction (`3.008` tuyến đường/hẻm: `279 C0`, `458 C1`, `117 C2`, `2.000 C3` gồm `1.432` hẻm thông, `154 C4`)
- [x] Building footprint extraction (`3.125` đa giác nhà thật Quận 1 đóng gói vào `114` file `.ncchunk` `rkyv + LZ4` tổng `180.2 KB`)
- [x] Saigon River & canal water extraction (`14` vùng mặt nước)
- [x] Map topology validation & `saigon.ncgraph` CSR export (`4.857` nodes, `2.315` giao lộ, `289` đèn giao thông, `11.412` cạnh, `292.4 KB` + ODbL `ATTRIBUTION.txt`)

### C. World Building (`0/7`)
- [ ] Terrain generator (DEM + embankment priors)
- [ ] Road & sidewalk mesh generator
- [ ] Alley (`Hẻm`) concrete & overhang generator
- [ ] Intersection & crosswalk generator
- [ ] Saigon 7-archetype building generator (`Nhà ống`, biệt thự, chung cư, cao ốc...)
- [ ] Bridge & overpass generator (Cầu Ba Son, Cầu Sài Gòn...)
- [ ] Tropical vegetation & street furniture generator

### D. Rendering (`0/6`)
- [ ] Tropical PBR materials & `BC7/BC5` texture arrays
- [ ] Physically based sun/sky lighting
- [ ] Humid sky atmosphere & day/night cycle
- [ ] Dynamic tropical weather state
- [ ] Rain simulation & `WESL` wet asphalt road shaders
- [ ] GPU-driven culling, chunk batching & `LOD0..HLOD`

### E. Gameplay (`0/7`)
- [ ] Third-person player controller
- [ ] Alley-aware smart camera + Free-fly observer camera
- [ ] Character skeletal animation state machine
- [ ] World & shop interaction system
- [ ] Motorbike & car vehicle controller (`Avian3D` 100m bubble)
- [ ] Currency (`VNĐ`) & inventory
- [ ] Mission & urban activity system

### F. Intelligence (`0/8`)
- [ ] 4-Tier Simulation LOD manager (`Tier 0 .. Tier 3`)
- [ ] Multimodal navigation (`SaigonGraph` ALT/CH + NavMesh tiles)
- [ ] Hybrid Utility AI scorer
- [ ] Hierarchical behavior state machine
- [ ] 24-hour NPC daily schedules
- [ ] Social & sidewalk vendor interactions
- [ ] Saigon `Sub-Lane Strip` motorbike & mixed traffic AI
- [ ] Urban order / traffic violation response AI

### G. City Simulation (`0/7`)
- [ ] SoA `CitizenTable` (`500k` Consumer / `9.5M` Workstation Digital Twin)
- [ ] Urban micro/macro economy
- [ ] Shophouse & street-vendor businesses
- [ ] Household & housing assignment
- [ ] Workplace & commuting OD matrix
- [ ] Rain/heat behavioral adaptation events
- [ ] Rush-hour & 24h Saigon urban rhythm cycles

### H. Production (`5/7` Docs Baseline Ready → `0/7` Runtime Prod)
- [ ] Dual-profile world streaming (`Workstation128G` In-Memory Arena + `Consumer16G` LRU)
- [ ] `Criterion` benchmarks & Tracy frame profiling gates
- [ ] Deterministic save/load & simulation replay
- [ ] Headless integration test suite (`navicity-simulator`)
- [ ] Windows release build & asset packager
- [ ] ODbL attribution & `ASSET_MANIFEST.toml` audit
- [ ] Playable Saigon Demo Release
