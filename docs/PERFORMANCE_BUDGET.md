# NAVICITY — NGÂN SÁCH HIỆU NĂNG & CỔNG KIỂM THỬ (PERFORMANCE BUDGET)

- **Phiên bản:** `1.0.0` (Phase 0 Locked)
- **Máy trạm Phát triển Chuẩn (`Workstation128G`):** `DESKTOP-I0GEPDJ` — Intel Xeon E5-2699 v3 (`18 Nhân / 36 Luồng @ 2.30 GHz`, `45 MB L3`, `AVX2`) · `128 GB DDR4 Quad-Channel` · `NVIDIA RTX 3060 12 GB VRAM`
- **Cấu hình Đóng gói Demo (`Consumer16G`):** CPU 6 Nhân / 12 Luồng · `16 GB RAM` · GPU `8–12 GB VRAM`

---

## 1. Cấu hình Phân vùng Luồng Chuẩn trong Bevy (`TaskPoolOptions`)

Trên Xeon E5-2699 v3 (kiến trúc Haswell-EP 18 nhân chia 2 vòng Ring Bus), việc khởi tạo thread pool mặc định có thể sinh quá nhiều luồng đồng bộ gây nghẽn hàng rào (barrier contention). Cấu hình chuẩn bắt buộc trong `navicity-core`:

```rust
use bevy::app::TaskPoolOptions;
use bevy::tasks::TaskPoolThreadAssignmentPolicy;

pub fn workstation_36t_task_pools() -> TaskPoolOptions {
    TaskPoolOptions {
        min_total_threads: 4,
        max_total_threads: 36,
        io: TaskPoolThreadAssignmentPolicy {
            min_threads: 2,
            max_threads: 4,
            percent: 0.10,
            on_thread_spawn: None,
            on_thread_destroy: None,
        },
        async_compute: TaskPoolThreadAssignmentPolicy {
            min_threads: 2,
            max_threads: 16, // Chạy nền Meso/Macro 9.5M dân, tìm đường ALT/CH & giải nén Chunk
            percent: 0.45,
            on_thread_spawn: None,
            on_thread_destroy: None,
        },
        compute: TaskPoolThreadAssignmentPolicy {
            min_threads: 2,
            max_threads: 14, // Khớp nhân vật lý cho vòng lặp 60 Hz ECS & Avian3D, tránh tranh chấp FPU
            percent: 0.40,
            on_thread_spawn: None,
            on_thread_destroy: None,
        },
    }
}
```
*(Hệ thống tự động phát hiện `std::thread::available_parallelism()`: nếu `>= 24` CPUs sẽ áp dụng cấu hình `Workstation128G`, nếu `< 24` CPUs sẽ co tỷ lệ mềm dẻo về cấu hình `Consumer16G`).*

---

## 2. Ngân sách Khung hình 60 FPS (`16.67 ms` Wall-Clock @ `1920×1080` / `2560×1440`)

| Hệ thống | Ngân sách CPU (Đường găng đơn luồng) | Ngân sách GPU (`RTX 3060`) | Giới hạn Cứng (Hard Caps) |
| :--- | :---: | :---: | :--- |
| **Static City Geometry (Chunks + HLOD)** | `≤ 1.5 ms` | `≤ 4.0 ms` | `< 450` static draw calls; `< 3.5M` visible triangles sau GPU Culling. |
| **Instanced Vehicles, Props & Foliage** | `≤ 1.5 ms` | `≤ 2.5 ms` | `< 150` instanced batches; dùng Vertex Animation Texture (VAT) cho xe/người `> 100m`. |
| **Lighting, Shadows & Tropical Weather** | `≤ 0.5 ms` | `≤ 4.5 ms` | 3–4 Shadow Cascades; mặt đường ướt PBR bằng `WESL` shader; tắt ray-tracing mặc định. |
| **Tier-0 Physics (`Avian3D` 60 Hz)** | `≤ 2.8 ms` | — | Bán kính kích hoạt `100m`; tối đa `150` dynamic rigid-bodies cùng lúc. |
| **Tier-0 & Tier-1 Traffic + NPC (14 luồng)** | `≤ 2.5 ms` | — | Tối đa `1.600` thực thể 3D hiển thị; mảng phẳng SoA chia 14 mảnh không khóa. |
| **Poll `AsyncCompute` (Tier-2/3 + Chunk IO)** | `≤ 1.2 ms` | `≤ 0.8 ms` (upload) | Gắn tối đa `4 chunks` mới mỗi frame; trao đổi snapshot `O(1)` qua double-buffer. |
| **Player, Camera, Audio & UI** | `≤ 2.5 ms` | `≤ 0.8 ms` | Tối đa `32` nguồn âm thanh không gian hoạt động; âm nền đô thị trộn dạng ambient bed. |
| **Tổng cộng / Dự phòng an toàn** | **`≤ 12.5 ms` (`+4.17 ms` dư)** | **`≤ 12.6 ms` (`+4.07 ms` dư)** | **Sàn tối thiểu khi mưa bão + giờ cao điểm: `≥ 55 FPS` (không bao giờ rơi dưới `45 FPS`).** |

---

## 3. Ngân sách Chi tiết Hình học theo Cấp LOD (`Geometry & Texture Budget`)

| Đối tượng | `LOD0` (`0 – 60m`) | `LOD1` (`60 – 180m`) | `LOD2` (`180 – 600m`) | `LOD3 / HLOD` (`> 600m`) |
| :--- | :---: | :---: | :---: | :---: |
| **Nhà ống Sài Gòn (1 căn)** | `400 – 900 tris` (gộp vào Chunk) | `120 – 250 tris` (gộp vào Chunk) | Khối hộp gộp cả dãy phố (`< 40 tris/căn`) | Gộp vào Sector HLOD Mesh |
| **Hero Landmark (`.glb`)** | `15.000 – 45.000 tris` | `5.000 – 12.000 tris` | `1.500 – 3.000 tris` | `300 – 800 tris` (Skyline silhouette) |
| **Xe máy + Người lái** | `2.500 – 4.000 tris` (Skeletal) | `800 – 1.200 tris` (VAT) | `180 – 300 tris` (Instanced VAT) | Ẩn (chuyển sang Meso Tier 2) |
| **Ô tô / Xe buýt** | `4.000 – 8.000 tris` | `1.200 – 2.500 tris` | `250 – 500 tris` | Ẩn (chuyển sang Meso Tier 2) |
| **NPC Đi bộ** | `2.500 – 3.500 tris` (Skeletal) | `700 – 1.000 tris` (VAT) | `120 – 200 tris` (Billboard/VAT) | Ẩn (chuyển sang Meso Tier 2) |

---

## 4. Cổng Kiểm thử Benchmark Bắt buộc (`Automated CI Performance Gates`)

Mỗi PR tác động vào tầng mô phỏng hoặc streaming phải vượt qua bộ đo `cargo bench` (`Criterion`) trên máy trạm phát triển:

1. **`bench_chunk_zero_copy_load`:** Giải nén `LZ4` + ánh xạ `rkyv` một ô `.ncchunk` (`256m × 256m` vùng Bến Thành) phải đạt **`< 0.8 ms`** trên 1 worker thread.
2. **`bench_sublane_traffic_step`:** Cập nhật `1.500` xe máy/ô tô Tier 0+1 trong 1 tick `60 Hz` (trên 14 luồng `Compute`) phải đạt **`< 1.8 ms`**.
3. **`bench_meso_citywide_step`:** Cập nhật `50.000` phương tiện Meso Tier 2 trên đồ thị `SaigonGraph` (trên 16 luồng `AsyncCompute`) phải đạt **`< 8.0 ms`** (tức dư sức chạy ở tần số `10 – 20 Hz` ở hậu cảnh).
4. **`bench_citizen_schedule_9m`:** Duyệt hàng đợi sự kiện chuyển trạng thái lịch trình cho `9.500.000` dân TP.HCM phải đạt **`< 15.0 ms / giây mô phỏng`**.
