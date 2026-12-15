# NaviCity — TP.HCM 3D Open-World City Simulation & Digital Twin Platform

**NaviCity** là nền tảng mô phỏng đô thị 3D & **Digital Twin** thời gian thực cho Thành phố Hồ Chí Minh, xây dựng bằng **Rust (Edition 2024)**, **Bevy 0.20** (native 3D) và **Next.js 15 + Three.js** (Web 3D Digital Twin & Open-World Console).

---

## Quy mô Dữ liệu Địa lý Thật TP.HCM (V2 — 8 Quận Trung Tâm `~93 km²`)
Biên dịch trực tiếp từ gói dữ liệu chính thức Geofabrik `vietnam-latest.osm.pbf`, chiếu hệ tọa độ phẳng **UTM Zone 48N** lấy tâm gốc `(0, 0)` tại **Chợ Bến Thành** (sai số `< 5 cm`):
- **Phạm vi 8 Quận/Khu đô thị:** Quận 1 · Quận 3 · Bình Thạnh · Quận 4 · Quận 5 (Chợ Lớn) · Quận 10 · Phú Nhuận · Thủ Thiêm (TP. Thủ Đức)
- **32.326 tòa nhà đa giác thật** + đường chân trời **HLOD** & **1.283 ô không gian `256m × 256m`** truyền tải theo luồng (**Spatial Chunk Streaming + GPU LRU Eviction**)
- **33.545 tuyến đường & hẻm 5 cấp (`C0..C4`)** gồm **12.526 Hẻm thông**, **53.641 nút giao đồ thị CSR**, **1.350 đèn giao thông OSM**, **502 công viên**, **15.770 cây xanh nhiệt đới** & **148 vùng mặt nước** (Sông Sài Gòn, Kênh Nhiêu Lộc – Thị Nghè, Kênh Tàu Hủ – Bến Nghé)
- **2.400 xe giao thông AI đa khối** (xe máy luồn đèn đỏ `Sub-Lane Strip`, rẽ hẻm thông tránh kẹt xe, ô tô nhiều màu, xe buýt xanh TP.HCM) + **900 NPC đường phố Việt Nam** (Shipper công nghệ, Cô bán hàng đội Nón Lá, Áo Dài, Văn phòng Q.1, tự trùm áo mưa khi mưa lớn) + **9,5 triệu dân TP.HCM** mô phỏng chu kỳ 24h

## Tính năng Nổi bật
- **Nhân vật 3D giải phẫu tự nhiên & GTA 5 Character Switcher (`Minh · Khang · Long`):** Camera xoay tự do **360°** (kéo chuột / cuộn zoom / phím `C`), tự đội **mũ bảo hiểm 3/4** khi đi xe máy, hỗ trợ nạp trực tiếp model **`.GLB`** chuẩn xương (`GLTFLoader` + `AnimationMixer`).
- **Garage 4 Phương tiện & WebAudio Sài Gòn:** *Xe Máy Sài Gòn 150*, *Saigon Turismo R*, *Saigon Lux GT*, *Tuần Tra Mô Phỏng* (phím `V` đổi xe, `F` lên/xuống xe, `Shift` Nitro FOV, `H` bấm còi, âm thanh động cơ & mưa nhiệt đới tổng hợp WebAudio).
- **Gameplay Đô thị & Kinh tế (`12+` Lành mạnh):** Minimap GPS Radar góc dưới trái, 5 Nhiệm vụ TP.HCM với Cột sáng Checkpoint 3D, tương tác **`E`** mua Cà phê sữa đá / Bánh mì / Phở tại quán vỉa hè hoặc trò chuyện tiếng Việt với NPC, ví **`VNĐ`**, Túi đồ và **Lưu / Nạp trạng thái** qua Rust API (`data/saves/saigon_profile.json`).
- **Tuân thủ Pháp luật Việt Nam (`docs/VIETNAM_LEGAL_COMPLIANCE.md`):** Nhãn **`12+`** & khuyến cáo **`180 phút/ngày`** (NĐ 147/2024/NĐ-CP), giám sát **12 điểm GPLX**, vượt đèn đỏ & giới hạn nội đô `60 km/h` (Luật TTATGTĐB 2024 & NĐ 168/2024/NĐ-CP), biển số mô phỏng **`NV-`** và ghi công **`© OpenStreetMap contributors (ODbL)`**.

---

## Khởi chạy & Đóng gói
```powershell
# 1. Chạy bằng Docker Compose (Khuyến nghị — tự dựng cả Rust Server + Web 3D)
docker compose up --build -d

# 2. Hoặc khởi chạy trực tiếp trên Windows bằng 1 lệnh
.\Start-NaviCity.ps1

# 3. Chạy kiểm thử tự động & xác minh tính tất định mô phỏng Headless (V2 8 Quận)
.\target\release\navicity-simulator.exe

# 4. Chạy Benchmark Criterion đo hiệu năng thực tế
cargo bench -p navicity-world

# 5. Đóng gói bản phát hành Windows x64 Release -> dist\NaviCity-Windows-x64\
.\tools\package-windows-release.ps1
```

### Chia sẻ ra Internet bằng Cloudflare Tunnel (Docker)
Stack Docker có gateway Caddy ở `http://localhost:3000` gom web + API + WebSocket về **một địa chỉ**, nên tunnel chỉ cần trỏ vào gateway.

```powershell
# Quick tunnel (đã bật mặc định cùng `docker compose up -d`), lấy link công khai *.trycloudflare.com:
docker compose up -d
docker compose logs cloudflared | Select-String trycloudflare.com

# Named tunnel trên tên miền riêng: tạo tunnel trong Cloudflare Zero Trust,
# trỏ Public Hostname tới service http://navicity-gateway:8080, chép token vào .env (xem .env.example)
docker compose stop cloudflared
docker compose --profile tunnel-named up -d cloudflared-named

# Tắt tunnel (chỉ chạy nội bộ localhost:3000)
docker compose --profile tunnel-named stop cloudflared cloudflared-named
```
> Bật tunnel là **công khai** game cho bất kỳ ai có link (kể cả API điều khiển mô phỏng). Tắt tunnel khi không cần chia sẻ.

## Tài liệu Dự án
- [ARCHITECTURE.md](docs/ARCHITECTURE.md) · [GDD.md](docs/GDD.md) · [TDD.md](docs/TDD.md)
- [VIETNAM_LEGAL_COMPLIANCE.md](docs/VIETNAM_LEGAL_COMPLIANCE.md) · [DATA_SOURCES.md](docs/DATA_SOURCES.md) · [ASSET_MANIFEST.toml](assets/ASSET_MANIFEST.toml)
- [PERFORMANCE_BUDGET.md](docs/PERFORMANCE_BUDGET.md) · [CODING_STANDARDS.md](docs/CODING_STANDARDS.md) · [ROADMAP.md](docs/ROADMAP.md)
