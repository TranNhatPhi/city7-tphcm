# NAVICITY — QUY CHUẨN LẬP TRÌNH RUST/BEVY & QUẢN TRỊ MULTI-AGENT (CODING STANDARDS)

- **Phiên bản:** `1.0.0` (Phase 0 Locked)
- **Áp dụng cho:** Mọi lập trình viên và toàn bộ Specialist AI Agents trong Google Antigravity

---

## 1. Ma trận Phân quyền Sở hữu Crate (`Multi-Agent Crate Ownership`)

Theo quyết định **ADR-004**, mỗi Agent chỉ được phép ghi/sửa trong phạm vi crate được giao. Mọi giao tiếp liên phân hệ phải đi qua hợp đồng dữ liệu tại `navicity-core` và `navicity-schema`:

| Vai trò Agent | Quyền Ghi / Sở hữu Trực tiếp | Quyền Đọc (Chỉ tham chiếu API) | Cấm tuyệt đối |
| :--- | :--- | :--- | :--- |
| **Lead Architect** | `Cargo.toml` (root), `.cargo/`, `docs/`, `crates/navicity-core`, `crates/navicity-schema` | Toàn bộ workspace | — |
| **GIS & Data Agent** | `crates/navicity-geo-pipeline`, `apps/navicity-cli` | `navicity-core`, `navicity-schema` | Import `bevy::render` hoặc tự sửa schema `.ncchunk` |
| **World & ProcGen Agent** | `crates/navicity-world`, `crates/navicity-procgen`, `crates/navicity-streaming` | `navicity-core`, `navicity-schema` | Đọc trực tiếp file `.osm.pbf` ở runtime |
| **Render & Tech-Art Agent** | `crates/navicity-render`, `assets/shaders/`, `apps/navicity-editor` | `navicity-core`, `navicity-world`, `navicity-streaming` | Đặt logic mô phỏng giao thông/kinh tế trong shader/render |
| **Traffic & NPC AI Agent** | `crates/navicity-traffic`, `crates/navicity-npc`, `crates/navicity-urban`, `apps/navicity-simulator` | `navicity-core`, `navicity-world` | Gắn phụ thuộc `wgpu`, cửa sổ hoặc gọi đồng bộ LLM trong vòng lặp |
| **Gameplay & Physics Agent** | `crates/navicity-physics`, `crates/navicity-player`, `crates/navicity-gameplay`, `apps/navicity-game` | Các crate Tầng 1 & Tầng 2 | Bật `Avian3D` RigidBody ngoài bán kính bong bóng `100m` |

---

## 2. Quy chuẩn Ngôn ngữ Rust & Tối ưu Bộ nhớ Đệm (Data-Oriented Rust)

1. **Không Panic trong Runtime (`Zero Runtime Panics`):**
   - Cấm dùng `.unwrap()` và `.expect()` trong các crate thư viện (`crates/*`), trừ bên trong `#[cfg(test)]` hoặc khi có bất biến toán học được chứng minh kèm chú thích `// INVARIANT: ...`.
   - Các crate thư viện định nghĩa lỗi tường minh bằng `thiserror::Error`; tầng ứng dụng CLI (`navicity-cli`, `navicity-simulator`) có thể dùng `anyhow::Result`.
2. **Thiết kế Hướng Dữ liệu (`SoA > Pointer-Chasing OOP`):**
   - Không dùng `Box<dyn Trait>`, `Arc<Mutex<...>>` hay `HashMap` bên trong vòng lặp nóng chạy mỗi khung hình (`60 Hz`).
   - Sử dụng chỉ mục mảng phẳng có kiểu (`NodeId(u32)`, `EdgeId(u32)`, `CitizenId(u32)`), `Vec` liên tục trong bộ nhớ và `SmallVec` để tận dụng tối đa `45 MB L3 Cache` và tập lệnh `AVX2` của Xeon E5-2699 v3.
3. **An toàn Tọa độ Tuyệt đối:**
   - Luôn sử dụng `GeoCoord`, `WorldPos` (`f64`) và `LocalRenderPos` (`f32`) từ `navicity-core`. Không truyền `[f32; 3]` trần trụi qua ranh giới hàm khi biểu diễn vị trí thế giới.
4. **Tính Tất định (`Determinism`):**
   - Không duyệt `std::collections::HashMap` ở nơi thứ tự duyệt ảnh hưởng kết quả mô phỏng (phải dùng `BTreeMap`, `IndexMap`, hoặc mảng sắp xếp theo ID).
   - Luôn sinh số ngẫu nhiên từ `ChaCha8Rng` có seed rõ ràng.

---

## 3. Quy chuẩn Thiết kế Bevy `0.20` ECS

1. **Mỗi Crate là một `Plugin` Gọn Sạch:**
   - Mỗi crate runtime chỉ xuất ra một `pub struct NaviCity<Domain>Plugin` đăng ký `SystemSet`, `Resource`, `Message`/`Event` rõ ràng.
2. **Tránh Hệ thống Độc quyền (`Exclusive Systems &mut World`):**
   - Hệ thống nhận `&mut World` sẽ chặn đứng cả `14 luồng` của `ComputeTaskPool` trên Xeon E5-2699 v3! Chỉ dùng `Commands` song song (`ParallelCommands`) hoặc hàng đợi double-buffer.
3. **Giới hạn Truy vấn (`Archetype Hygiene`):**
   - Không thêm/xóa hàng nghìn Component trên ECS Entities mỗi frame gây phân mảnh Archetype. Đối với trạng thái thay đổi liên tục (như đèn xi-nhan, tốc độ, trạng thái phanh), cập nhật trường dữ liệu bên trong Component hoặc cờ bit (`bitflags`) thay vì `insert/remove` marker component.
4. **Quy ước Shader `WESL`:**
   - Đặt toàn bộ custom shaders trong `assets/shaders/` theo chuẩn mô-đun `WESL` của Bevy `0.20`, tách rõ hàm tính độ ướt mặt đường (`wetness.wesl`) và biến thể bảng màu nhà phố (`saigon_palette.wesl`).

---

## 4. Cấu hình Tăng tốc Biên dịch trên Máy trạm 36 Luồng

Trong `.cargo/config.toml` của dự án:
- Sử dụng `rust-lld` linker trên Windows để giảm thời gian liên kết binary Bevy từ hàng chục giây xuống `~1–2 giây`.
- Bật tối ưu hóa `opt-level = 1` cho code dự án và `opt-level = 3` cho toàn bộ dependencies (`[profile.dev.package."*"]`) — vì máy có `36 luồng + 128 GB RAM`, lần build đầu của dependencies chỉ mất vài chục giây nhưng đổi lại game chạy ở chế độ `dev` mượt ngay ở `60 FPS`!
- Quy trình kiểm tra bắt buộc trước khi merge nhánh của bất kỳ Agent nào:
  ```powershell
  cargo fmt --all -- --check
  cargo clippy --workspace --all-targets -- -D warnings
  cargo test --workspace
  ```
