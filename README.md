# NaviCity — TP.HCM 3D Open-World City Simulation & Digital Twin Platform

**NaviCity** là nền tảng mô phỏng đô thị mở rộng cho Thành phố Hồ Chí Minh xây dựng bằng **Rust** và **Bevy `0.20`**, tách biệt hoàn toàn tầng **Headless Urban Simulation Platform** (dành cho Digital Twin, quy hoạch đô thị và mô phỏng giao thông) khỏi tầng **3D Open-World Game**.

## Kiến trúc & Tài liệu Kỹ thuật (Phase 0 Locked)
- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — Kiến trúc 4 tầng, phân rã Cargo Workspace & 4 ADR đã chốt
- [GDD.md](docs/GDD.md) — Thiết kế sản phẩm & phạm vi bản đồ `V1a` / `V1b`
- [TDD.md](docs/TDD.md) — Đặc tả kỹ thuật Rust/Bevy, định dạng nhị phân `.ncgraph` / `.ncchunk`
- [DATA_SOURCES.md](docs/DATA_SOURCES.md) — Nguồn dữ liệu OSM/DEM & tuân thủ giấy phép ODbL
- [PERFORMANCE_BUDGET.md](docs/PERFORMANCE_BUDGET.md) — Ngân sách 60 FPS & phân vùng 36 luồng CPU
- [CODING_STANDARDS.md](docs/CODING_STANDARDS.md) — Quy chuẩn Data-Oriented Rust & quản trị Multi-Agent
- [ROADMAP.md](docs/ROADMAP.md) — Lộ trình 30 ngày đầu tiên & Checklist A–Z

## Lệnh nhanh (Wave 1)
```powershell
# Kiểm tra toàn bộ workspace & chạy unit tests headless
cargo test --workspace

# Chạy công cụ CLI địa lý
cargo run -p navicity-cli -- info

# Khởi chạy ứng dụng 3D NaviCity
cargo run -p navicity-game
```
