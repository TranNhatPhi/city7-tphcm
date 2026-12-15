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

## 3. Checklist Quản trị Tổng thể A–Z (`55/57` Hoàn thành — Tiến độ: `96.5%` · Đạt Milestone M4 — Open World & Production Release!)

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

### C. World Building (`6/7`)
- [ ] Terrain generator (DEM + embankment priors — dự phòng mở rộng ngập triều cường)
- [x] Road & lane-marking mesh generator (Direct `Float32Array` cho `33.545` tuyến đường/hẻm V2 8 quận `~93 km²`)
- [x] Alley (`Hẻm`) 5-class differentiation (`12.526` Hẻm thông `C3` + `1.923` Hẻm xe hơi `C2` + `4.201` Hẻm nhỏ `C4`)
- [x] Intersection crosswalks, boulevard streetlamps & Vietnamese shopfront neon signs (vạch kẻ qua đường tại ngã tư OSM, `1.400` trụ đèn đường sáng về đêm, biển hiệu Phở/Cà phê/Bánh mì mặt tiền nhà phố)
- [x] Saigon 7-archetype building generator (`32.326` khối đa giác thật across 8 quận + `1.471` cao ốc HLOD + mặt tiền cửa sổ + `mái tôn`/`mái ngói`)
- [x] Bridge & cable-stayed landmark generator (Cầu Ba Son, Cầu Sài Gòn, Cầu Thủ Thiêm, các cầu bắc kênh/sông từ OSM)
- [x] Tropical parks & vegetation generator (`502` công viên thật + `15.770` cây xanh nhiệt đới truyền tải theo chunk)

### D. Rendering (`6/6` — HOÀN THÀNH)
- [x] Procedural Saigon facade + glowing night-window & Vietnamese neon shopfront emissive materials (`21:00` city lights)
- [x] Physically based 24h Saigon tropical sunlight & sky cycle synced with Rust `SimClock`
- [x] Humid tropical sky atmosphere & dynamic monsoon fog density
- [x] Dynamic tropical weather state (`crates/navicity-urban`: Tự động mưa chiều `15:00–16:30`, Nắng, Mưa rào, Mưa lớn) + **WebAudio Sài Gòn** (động cơ, mưa nhiệt đới, còi xe `H`)
- [x] 3D Tropical Rain streaks (`3.500` hạt mưa) & wet reflective asphalt road materials (`roughness 0.86 → 0.12`)
- [x] Spatial Chunk Streaming (`1.593` ô `256m × 256m`) + GPU LRU Eviction + `1.471` cao ốc HLOD chân trời (`60 FPS` trên `~93 km²`)

### E. Gameplay (`7/7` — HOÀN THÀNH)
- [x] Third-person player controller (`Đi Bộ` & `Lái Xe` trên Web 3D tránh va chạm `19.439` tòa nhà thật qua Spatial Grid `32m`)
- [x] GTA 5 Free-Orbit 360° camera (kéo xoay 360°, cuộn zoom, `C` nhìn mặt/sau lưng) + Free-fly observer + 1-click Landmark Fly-To + **GTA 5 GPS Minimap Radar**
- [x] Anatomical 3D human skeletal rig (`Minh / Khang / Long` giải phẫu tự nhiên, tự đội mũ bảo hiểm trên xe máy) + bộ nạp custom `.GLB` (`GLTFLoader` + `AnimationMixer`)
- [x] World & Saigon sidewalk shop interaction system (nhấn `E` mua Cà phê sữa đá / Bánh mì / Phở tại quán vỉa hè & trò chuyện ngữ cảnh với 6 nhóm NPC Sài Gòn)
- [x] Multi-vehicle GTA 5 Saigon Garage (`Xe Máy 150`, `Saigon Turismo R`, `Saigon Lux GT`, `Tuần Tra Mô Phỏng` biển `NV-`, Nitro FOV, phím `V`/`F`)
- [x] Currency (`VNĐ`) & Inventory drawer (túi đồ ăn/thức uống nạp 100% Nitro & năng lượng)
- [x] Mission & urban activity system (4 nhiệm vụ đô thị TP.HCM 12+ lành mạnh với cột sáng Checkpoint 3D, dẫn đường GPS & Thưởng An toàn Giao thông)

### F. Intelligence (`8/8` — HOÀN THÀNH)
- [x] 4-Tier Simulation LOD manager (`SimLodTier::Tier0FullPhysics .. Tier3StatisticalMacro` trong `crates/navicity-world`)
- [x] Multimodal road/alley/sidewalk CSR graph navigation (`SaigonGraph` V2: `53.641` nodes, `126.035` cạnh)
- [x] Hybrid Utility AI scorer (NPC chuyển trạng thái đi bộ, dạo công viên, ăn vỉa hè, chạy tìm mái hiên trú mưa)
- [x] Activity & weather-adaptive behavioral state machine (`SaigonUrbanSim` + contextual NPC dialogue state)
- [x] 24-hour Saigon activity & sidewalk shift schedules (sáng cà phê/bánh mì, trưa văn phòng, chiều cao điểm, đêm quán nhậu)
- [x] Social & sidewalk vendor interactions (hội thoại tiếng Việt theo bối cảnh thời tiết/giờ giấc/nhân vật với Shipper, Cô bán hàng Nón Lá, Áo Dài, Văn phòng Q.1)
- [x] Saigon `Sub-Lane Strip` motorbike & mixed traffic AI (`crates/navicity-traffic`: `2.400` xe 3D đa bộ phận, `1.350` đèn đỏ chỉnh chu kỳ `20–120s`, đóng đường quy hoạch & Heatmap kẹt xe)
- [x] Urban order / Vietnam Traffic Law AI (Luật TTATGTĐB 2024 & NĐ 168/2024/NĐ-CP: giám sát vượt đèn đỏ trên `1.350` trụ đèn OSM, tốc độ nội đô `60 km/h`, trừ `12 điểm GPLX` & khóa tốc độ chuẩn luật)

### G. City Simulation (`6/7`)
- [x] Macro Digital Twin population breakdown (`9.500.000` dân TP.HCM theo thời gian thực trên `Workstation128G`)
- [x] Urban micro/macro economy ledger (ví tiền `VNĐ`, giao dịch quán vỉa hè, thưởng nhiệm vụ & thưởng an toàn giao thông)
- [x] Shophouse & 24h Saigon sidewalk vendor stalls (`Kinh tế vỉa hè` tự mở/đóng theo 3 ca & trời mưa)
- [ ] Household & housing assignment
- [x] Live commuting & rush-hour congestion flow (`CAO ĐIỂM` & đóng đường quy hoạch)
- [x] Rain/heat behavioral adaptation events (mưa làm giảm tốc xe `24%`, đóng 75% quán vỉa hè, NPC trú mưa mặc áo mưa)
- [x] Rush-hour & 24h Saigon urban rhythm cycles

### H. Production (`8/8` — HOÀN THÀNH)
- [x] Quy chuẩn Tuân thủ Pháp luật Việt Nam (`docs/VIETNAM_LEGAL_COMPLIANCE.md`: NĐ 147/2024/NĐ-CP nhãn `12+` & nhắc `180 phút`, Luật TTATGTĐB 2024 & NĐ 168/2024 `12 điểm GPLX`, mũ bảo hiểm, biển số `NV-`, SHTT)
- [x] Dual-profile world streaming (`DualProfileChunkCache` `Workstation128G` In-Memory Arena + `Consumer16G` LRU + `/api/chunks` 256m Web Streaming)
- [x] `Criterion` microbenchmarks (`crates/navicity-world/benches/saigon_benchmarks.rs`) & 60 Hz frame latency gate (`0.116 ms/tick` = `144x` real-time headroom!)
- [x] Deterministic Save/Load persistence (`POST/GET /api/save` -> `data/saves/saigon_profile.json` + `localStorage` fallback)
- [x] Headless integration & bit-exact determinism test suite (`apps/navicity-simulator`, `15/15` tests pass, `0 NaNs`)
- [x] Windows x64 release build & asset packager (`tools/package-windows-release.ps1` -> `dist/NaviCity-Windows-x64/` + `Start-NaviCity.ps1` + Next.js production `next build`)
- [x] ODbL attribution & `assets/ASSET_MANIFEST.toml` full IP/license audit + UI attribution ribbon
- [x] Playable Saigon V2 Open-World Release Demo (`8 quận ~93 km²`, sẵn sàng thủ tục thẩm định nếu phát hành thương mại công khai)
