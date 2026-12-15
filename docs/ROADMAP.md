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

## 3. Checklist Quản trị Tổng thể A–Z (`38/56` Hoàn thành — Tiến độ: `67.9%`)

### A. Foundation (`7/7` — HOÀN THÀNH)
- [x] Product specification (`GDD.md`)
- [x] Kiến trúc tổng thể & đặc tả kỹ thuật (`ARCHITECTURE.md`, `TDD.md`, `PERFORMANCE_BUDGET.md`, `CODING_STANDARDS.md`, `DATA_SOURCES.md`)
- [x] Rust toolchain (`rustup`, `rustc 1.100.1` stable + Visual Studio 2022 BuildTools MSVC trên Windows)
- [x] Bevy `0.20.1` application chạy cửa sổ 3D (`apps/navicity-game`) + Web Digital Twin (`apps/navicity-server` + `apps/navicity-web`)
- [x] Cargo workspace Wave 1 (`navicity-core`, `navicity-schema`, `navicity-world`, `navicity-geo-pipeline`, `navicity-cli`, `navicity-game`, `navicity-server`)
- [x] Git workflow & `.gitignore`
- [x] Automated testing & `clippy -D warnings` baseline (`10/10` pass, `0 warnings`)

### B. Geospatial (`7/7` — HOÀN THÀNH)
- [x] OSM data acquisition (`vietnam-latest.osm.pbf` `320 MB` Geofabrik chính thức cho cả `V1a` & `V1b`)
- [x] Coordinate transformation (`WGS84 → UTM 48N SAIGON_DATUM` chính xác `< 5 cm` tại Chợ Bến Thành)
- [x] GIS pipeline (`crates/navicity-geo-pipeline` hỗ trợ cả `osmpbf` `.osm.pbf` & Overpass JSON qua `navicity-cli compile-pbf`)
- [x] Road & 5-class Alley (`Hẻm`) extraction (`V1b`: `20.387` tuyến đường/hẻm gồm `9.242` hẻm thông!)
- [x] Building footprint extraction (`V1b`: `19.439` đa giác nhà thật đóng gói vào `784` file `.ncchunk` tổng `1.02 MB`)
- [x] Saigon River & canal water extraction (`60` vùng mặt nước gồm Sông Sài Gòn, Kênh Nhiêu Lộc – Thị Nghè)
- [x] Map topology validation & `saigon.ncgraph` CSR export (`V1b`: `32.419` nodes, `17.278` giao lộ, `867` đèn đỏ, `75.602` cạnh trong `1.93 MB` + ODbL `ATTRIBUTION.txt`)

### C. World Building (`5/7`)
- [ ] Terrain generator (DEM + embankment priors)
- [x] Road & lane-marking mesh generator (Direct `Float32Array` 1 draw call cho `20.387` tuyến)
- [x] Alley (`Hẻm`) 5-class differentiation (`C2` hẻm xe hơi, `C3` hẻm thông, `C4` hẻm nhỏ)
- [ ] Intersection & crosswalk detailed geometry
- [x] Saigon 7-archetype building generator (`19.439` khối đa giác thật + mặt tiền cửa sổ + `mái tôn`/`mái ngói`)
- [x] Bridge & cable-stayed landmark generator (Cầu Ba Son, các cầu bắc kênh/sông từ OSM)
- [x] Tropical parks & vegetation generator (`339` công viên thật + `10.000` cây xanh nhiệt đới instanced)

### D. Rendering (`5/6`)
- [x] Procedural Saigon facade + glowing night-window emissive materials (`21:00` city lights)
- [x] Physically based 24h Saigon tropical sunlight & sky cycle synced with Rust `SimClock`
- [x] Humid tropical sky atmosphere & dynamic monsoon fog density
- [x] Dynamic tropical weather state (`crates/navicity-urban`: Tự động mưa chiều `15:00–16:30`, Nắng, Mưa rào, Mưa lớn)
- [x] 3D Tropical Rain streaks (`3.500` hạt mưa) & wet reflective asphalt road materials (`roughness 0.86 → 0.12`)
- [ ] GPU-driven culling, chunk batching & `LOD0..HLOD` (Bevy Native)

### E. Gameplay (`3/7`)
- [x] Third-person player controller (`Đi Bộ` & `Lái Xe Máy` trên Web 3D tránh va chạm `19.439` tòa nhà thật qua Spatial Grid `32m`)
- [x] Smooth chase camera + Free-fly observer camera + 1-click Landmark Fly-To
- [ ] Character skeletal animation state machine
- [ ] World & shop interaction system
- [x] Motorbike vehicle controller (ga/lùi, nghiêng thân ôm cua, phanh `Space`, đèn pha đêm, đồng hồ `km/h`)
- [ ] Currency (`VNĐ`) & inventory
- [ ] Mission & urban activity system

### F. Intelligence (`4/8`)
- [ ] 4-Tier Simulation LOD manager (`Tier 0 .. Tier 3`)
- [x] Multimodal road/alley/sidewalk CSR graph navigation (`SaigonGraph`)
- [x] Hybrid Utility AI scorer (NPC chuyển trạng thái đi bộ, dạo công viên, ăn vỉa hè, chạy tìm mái hiên trú mưa)
- [ ] Hierarchical behavior state machine
- [x] 24-hour Saigon activity & sidewalk shift schedules (sáng cà phê/bánh mì, trưa văn phòng, chiều cao điểm, đêm quán nhậu)
- [ ] Social & sidewalk vendor interactions
- [x] Saigon `Sub-Lane Strip` motorbike & mixed traffic AI (`crates/navicity-traffic`: `1.500–2.000` xe, `867` đèn đỏ chỉnh chu kỳ `20–120s`, đóng đường quy hoạch & Heatmap kẹt xe)
- [ ] Urban order / traffic violation response AI

### G. City Simulation (`5/7`)
- [x] Macro Digital Twin population breakdown (`9.500.000` dân TP.HCM theo thời gian thực trên `Workstation128G`)
- [ ] Urban micro/macro economy ledger
- [x] Shophouse & 24h Saigon sidewalk vendor stalls (`Kinh tế vỉa hè` tự mở/đóng theo 3 ca & trời mưa)
- [ ] Household & housing assignment
- [x] Live commuting & rush-hour congestion flow (`CAO ĐIỂM` & đóng đường quy hoạch)
- [x] Rain/heat behavioral adaptation events (mưa làm giảm tốc xe `24%`, đóng 75% quán vỉa hè, NPC trú mưa)
- [x] Rush-hour & 24h Saigon urban rhythm cycles

### H. Production (`2/8`)
- [x] Quy chuẩn Tuân thủ Pháp luật Việt Nam (`docs/VIETNAM_LEGAL_COMPLIANCE.md`: NĐ 147/2024/NĐ-CP nhãn `12+` & nhắc `180 phút`, Luật TTATGTĐB 2024 & NĐ 168/2024 `12 điểm GPLX`, mũ bảo hiểm, biển số `NV-`, SHTT)
- [ ] Dual-profile world streaming (`Workstation128G` In-Memory Arena + `Consumer16G` LRU)
- [ ] `Criterion` benchmarks & Tracy frame profiling gates
- [ ] Deterministic save/load & simulation replay
- [ ] Headless integration test suite (`navicity-simulator`)
- [ ] Windows release build & asset packager
- [x] ODbL attribution hiển thị trực tiếp trên UI (`© OpenStreetMap contributors`) + `ATTRIBUTION.txt`
- [ ] Playable Saigon Demo Release & thủ tục thẩm định trước phát hành công khai
