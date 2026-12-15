# NAVICITY — NGUỒN DỮ LIỆU ĐỊA LÝ, QUY CHUẨN ÁNH XẠ & GIẤY PHÉP (DATA SOURCES)

- **Phiên bản:** `1.0.0` (Phase 0 Locked)

---

## 1. Danh mục Nguồn Dữ liệu Chính thức

| Loại dữ liệu | Nguồn cung cấp | Định dạng gốc | Mục đích sử dụng trong NaviCity | Giấy phép |
| :--- | :--- | :---: | :--- | :--- |
| **Mạng lưới đường, hẻm, công trình, sông rạch, POI** | **OpenStreetMap** (qua Geofabrik `vietnam-latest.osm.pbf` cắt theo BBox TP.HCM) | `.osm.pbf` | Nguồn hình học chính cho `SaigonGraph`, footprint nhà cửa, cầu, kênh rạch, cửa hàng. | **ODbL 1.0** |
| **Cao độ Địa hình (DEM)** | **Copernicus DEM GLO-30** (`30m`) + hiệu chỉnh cao độ chuẩn ven sông/kênh TP.HCM | GeoTIFF (`.tif`) | Sinh lưới địa hình nền (`0.5m – 16m` ở nội đô), độ dốc mố cầu và mô phỏng ngập nước. | Mở (Copernicus Free & Open) |
| **Ranh giới Hành chính Quận / Phường** | Dữ liệu ranh giới OSM (`admin_level=6, 8`) đối chiếu thống kê dân số công khai TP.HCM | `.geojson` | Phân bổ mật độ dân số Tier 3, quy tắc chiều cao nhà phố và kiểu kiến trúc đặc trưng từng quận. | **ODbL 1.0** |
| **Công trình Biểu tượng & Modular Kits** | Tự dựng bằng **Blender** hoặc thư viện CC0 đã kiểm duyệt | `.glb` (glTF 2.0) | Landmark (Chợ Bến Thành, Bitexco, Landmark 81, Cầu Ba Son), xe máy, cây nhiệt đới, prop vỉa hè. | **Proprietary / CC0** |

---

## 2. Khung Cắt Dữ liệu Địa lý (`Bounding Boxes`)

Để quá trình phát triển nhanh gọn, `navicity-cli` hỗ trợ cắt trực tiếp từ `vietnam-latest.osm.pbf` theo 3 cấu hình chuẩn:

| Cấu hình Bản đồ | Min Lon (`West`) | Min Lat (`South`) | Max Lon (`East`) | Max Lat (`North`) | Diện tích xấp xỉ |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **`v1a_ben_nghe`** (30 ngày đầu) | `106.6880` | `10.7615` | `106.7120` | `10.7845` | `~6.25 km²` (`10×10` chunks) |
| **`v1b_central_core`** (Q1+Q3+Bình Thạnh) | `106.6650` | `10.7530` | `106.7380` | `10.8250` | `~28.0 km²` (lọc theo polygon quận) |
| **`hcmc_full_twin`** (Toàn TP.HCM) | `106.3550` | `10.3760` | `107.0260` | `11.1600` | `~2.095 km²` |

---

## 3. Quy tắc Ánh xạ Tag OpenStreetMap sang Mô hình Đô thị Sài Gòn

### 3.1. Phân loại Đường & Hẻm (`SaigonGraph RoadClass`)
Dữ liệu OSM tại Việt Nam không phải lúc nào cũng gắn đúng `service=alley` cho hẻm. Bộ phân loại của `navicity-geo-pipeline` kết hợp cả tag lẫn hình học (bề rộng, tên đường có dấu `/`, kết nối cụt/thông):

1. **`C0_Arterial`:** `highway IN (motorway, trunk, primary)` hoặc `lanes >= 4` kèm phân cách.
2. **`C1_UrbanStreet`:** `highway IN (secondary, tertiary)` hoặc `highway = residential` có `name` là tên đường chính (không bắt đầu bằng `"Hẻm"` / `"Đường số"` hẹp) và `width >= 7.0m`.
3. **`C2_CarAlley` (*Hẻm xe hơi*):** `highway IN (residential, unclassified, living_street, service)` có tên chứa `"Hẻm"` hoặc không tên, bề rộng ước lượng `3.5m <= width < 7.0m`.
4. **`C3_BikeAlley` (*Hẻm xe máy*):** `service = alley` hoặc `highway IN (residential, service, living_street)` có `1.5m <= width < 3.5m` (hoặc `highway = footway` nhưng nằm trong khu dân cư có tag `motorcycle = yes`).
5. **`C4_MicroAlley` (*Hẻm đi bộ / Lối nội bộ*):** `highway IN (footway, path, steps)` hoặc `width < 1.5m`.

### 3.2. Quy tắc Ước lượng Chiều cao & Số tầng Khi Thiếu Tag OSM
Thứ tự ưu tiên khi xác định chiều cao công trình:
1. Nếu có `height` hợp lệ (`2.5m .. 470.0m`) → dùng trực tiếp.
2. Nếu có `building:levels` → `height_m = ground_floor_m (3.8m) + (levels - 1) * upper_floor_m (3.3m)`.
3. **Fallback tất định theo Hình thái & Vị trí (`Deterministic Saigon Zoning Prior`):**
   - Mặt tiền đường `C0/C1` tại Quận 1 / Quận 3:
     - Diện tích `< 120 m²`, mặt tiền `< 6m` → `ShophouseTube` cao `3 – 6 tầng` (xác định bằng `ChaCha8Rng` theo `osm_id`).
     - Diện tích `> 600 m²` trong vùng CBD Bến Nghé → `ModernTower` hoặc khối thương mại `8 – 28 tầng` (trừ trường hợp nằm trong danh sách bảo tồn biệt thự/công trình Pháp cổ).
   - Mặt tiền hẻm `C2/C3` tại Quận 1 / Quận 3 / Bình Thạnh:
     - Diện tích `20 – 80 m²` → `AlleyHouse` cao `2 – 4 tầng`.

---

## 4. Kiến trúc Tuân thủ Giấy phép ODbL (Open Database License Compliance)

Để đảm bảo sản phẩm thương mại / bản Demo phát hành hoàn toàn hợp pháp:
1. **Tách biệt Cơ sở dữ liệu Địa lý Phái sinh và Tài sản Game Độc quyền:**
   - Dữ liệu biên dịch từ OSM (`data/compiled/saigon.ncgraph` và lớp hình học địa lý dẫn xuất từ OSM) được tách thành tầng dữ liệu riêng, kèm tệp ghi công bắt buộc `ATTRIBUTION.txt`: *"Map data © OpenStreetMap contributors, available under the Open Database License (ODbL)"* hiển thị rõ trong màn hình About/Credits của game.
   - Mã nguồn công cụ chuyển đổi dữ liệu OSM hoặc tập dữ liệu địa lý phái sinh luôn sẵn sàng công bố theo điều khoản Share-Alike của ODbL đối với phần Database địa lý, trong khi **Engine Rust, AI Simulation, Shaders, Gameplay code và các mô hình 3D Blender / Textures / Audio tự sản xuất** là tài sản độc lập (Produced Work / Separate Proprietary Assets), không bị nhiễm ODbL.
2. **Kiểm tra Nguồn gốc Asset (`Asset Provenance Manifest`):** Mọi mô hình `.glb`, texture và âm thanh đưa vào `assets/` phải khai báo nguồn gốc và giấy phép trong `assets/ASSET_MANIFEST.toml`.
