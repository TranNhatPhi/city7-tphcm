# NAVICITY — GAME & URBAN PLATFORM DESIGN DOCUMENT (GDD)

- **Phiên bản:** `1.0.0` (Phase 0 Locked)
- **Tên dự án:** NaviCity
- **Thể loại:** 3D Open-World Living City Simulation & Digital Twin Platform
- **Bối cảnh:** Thành phố Hồ Chí Minh (Sài Gòn), Việt Nam — Thời hiện đại

---

## 1. Tầm nhìn Sản phẩm & Định vị Kép

NaviCity được thiết kế với **hai vai trò cộng sinh trên cùng một nền tảng**:

1. **Nền tảng Mô phỏng Đô thị (`NaviCity Urban Platform`):** Bản sao số (Digital Twin) sống động của TP.HCM, nơi địa lý thật, mạng lưới đường–hẻm, dòng xe máy, lịch trình sinh hoạt của hàng triệu người dân và kinh tế vỉa hè tự vận hành liên tục theo thời gian thực ngay cả khi không có người chơi can thiệp.
2. **Trò chơi Thế giới Mở (`navicity-game`):** Trải nghiệm nhập vai góc nhìn thứ ba (Third-Person Sandbox), nơi người chơi đi bộ trong những con hẻm nhỏ, lái xe máy luồn lách qua giờ cao điểm Sài Gòn, trú mưa dưới mái hiên nhà phố, tương tác với người dân, kinh doanh và thực hiện nhiệm vụ.

---

## 2. Ba Trụ cột Trải nghiệm (Core Pillars)

### Trụ cột 1: Địa lý Sài Gòn Chân thực (`Geographical Authenticity`)
- Tỷ lệ `1:1` theo đơn vị mét thực tế từ dữ liệu OpenStreetMap & DEM chiếu trên hệ **UTM Zone 48N**.
- Không gian đô thị phân lớp đúng chất Sài Gòn: **Đại lộ ven sông → Phố bàn cờ trung tâm Pháp thuộc → Nhà ống thương mại → Mê cung hẻm xe hơi, hẻm xe máy, hẻm thông → Kênh rạch & Cầu vượt**.
- Người dân Sài Gòn nhìn vào có thể nhận ra ngay trục Lê Lợi – Nguyễn Huệ, chợ Bến Thành, bờ sông Tôn Đức Thắng – cầu Ba Son, hay những con hẻm ngoằn ngoèo ở Quận 3 và Bình Thạnh.

### Trụ cột 2: Dòng chảy Xe máy & Nhịp thở Vỉa hè (`Saigon Street Pulse`)
- **Giao thông mang bản sắc Việt Nam:** Xe máy chiếm `80% – 85%` lưu lượng; biết luồn lách lên đầu vạch đèn đỏ, đan cài mềm dẻo qua vòng xoay, nép sát lề nhường xe buýt, và tràn vào **hẻm thông** khi đường lớn kẹt cứng.
- **Kinh tế mặt tiền & vỉa hè theo khung giờ 24h:**
  - `05:30 – 08:30`: Xe bánh mì, phở, cà phê bệt mở hàng; dòng xe đi làm đổ về Quận 1.
  - `09:00 – 11:30`: Phố thương mại hoạt động, shipper giao hàng len lỏi vào hẻm.
  - `11:30 – 13:30`: Cao điểm cơm trưa văn phòng quanh các tòa cao ốc.
  - `15:00 – 16:30`: Mưa rào nhiệt đới bất chợt — NPC mặc áo mưa hoặc tấp dưới mái hiên, mặt đường loang nước phản chiếu ánh đèn.
  - `17:00 – 19:00`: Giờ tan tầm — kẹt xe tại các nút giao lớn, dòng xe máy rẽ tắt qua mạng lưới hẻm.
  - `19:30 – 23:30`: Đèn bảng hiệu rực sáng, quán ăn đêm/quán nhậu vỉa hè nhộn nhịp, phố đi bộ đông người.
  - `00:00 – 05:00`: Thành phố lắng dịu, xe rác, xe tải tiếp hàng chợ đầu mối hoạt động.

### Trụ cột 3: Thế giới Tự vận hành (`Autonomous Living Ecosystem`)
- Mỗi khu phố có dân số, hộ gia đình, nơi làm việc, cửa hàng và nhu cầu thực.
- **Chế độ Quan sát Đô thị (`Observer / Digital Twin Camera`):** Người chơi (hoặc nhà nghiên cứu đô thị) có thể tách khỏi nhân vật để bay tự do, tua nhanh thời gian (`1x`, `5x`, `20x`), bật lớp phủ nhiệt mật độ giao thông và theo dõi hành trình một ngày của bất kỳ NPC nào.

---

## 3. Phạm vi Địa lý Chính thức theo ADR-001

### 3.1. V1a — Vertical Slice 30 Ngày Đầu (`6.25 km²` — `10 × 10 Chunks` cỡ `256m`)
- **Tâm gốc `(0, 0)`:** Công trường Quách Thị Trang / Chợ Bến Thành (`10.7725° N, 106.6980° E`).
- **Khung giới hạn WGS84:** `Lon [106.6880° E .. 106.7120° E]`, `Lat [10.7615° N .. 10.7845° N]`.
- **Các địa danh & bài toán kỹ thuật hội tụ đủ trong V1a:**
  - **Trục đại lộ & phố đi bộ:** Lê Lợi, Nguyễn Huệ, Hàm Nghi, Tôn Đức Thắng.
  - **Kiến trúc đa dạng:** Chợ Bến Thành, Bitexco, Nhà hát Thành phố, Nhà thờ Đức Bà, dãy nhà ống thương mại Lý Tự Trọng / Pasteur, mạng hẻm khu Nguyễn Thái Bình / Cô Giang.
  - **Sông & Cầu:** Sông Sài Gòn, Bến Bạch Đằng, Cầu Ba Son nối sang đầu Thủ Thiêm.

### 3.2. V1b — Cụm Trung tâm Mở rộng (`~28 km²` — Milestone M1 → M4)
- **Phạm vi:** Trọn vẹn **Quận 1 + Quận 3 + Quận Bình Thạnh**.
- **Khung giới hạn WGS84:** `Lon [106.6650° E .. 106.7380° E]`, `Lat [10.7530° N .. 10.8250° N]`.
- **Điểm nhấn bổ sung:** Kênh Nhiêu Lộc – Thị Nghè (đường Hoàng Sa – Trường Sa), Ngã tư Hàng Xanh, Cầu Sài Gòn, khu Landmark 81 / Vinhomes Tân Cảng, khu chung cư Thanh Đa, mê cung hẻm Bàn Cờ (Q.3) và hẻm Xô Viết Nghệ Tĩnh / Bùi Đình Túy (Bình Thạnh).

---

## 4. Hệ thống Gameplay & Tương tác Người chơi

1. **Điều khiển Nhân vật (Phase 6):**
   - Góc nhìn thứ ba linh hoạt (tự động thu gần khi đi vào hẻm hẹp `< 2.5m` để không xuyên tường).
   - Đi bộ, chạy nhanh, bước lên vỉa hè, nhảy vượt chướng ngại thấp, ngồi ghế nhựa vỉa hè, tương tác cửa hàng/NPC.
2. **Điều khiển Phương tiện (Phase 6 & Phase 8):**
   - **Xe máy (Trọng tâm số 1):** Cảm giác lái linh hoạt ở tốc độ thấp (`5 – 25 km/h`) để luồn hẻm và lách kẹt xe, nghiêng thân xe khi ôm cua ở tốc độ trung bình (`30 – 60 km/h`), bóp còi, bật xi-nhan, dựng chân chống đỗ vỉa hè.
   - **Ô tô / Taxi / Xe buýt:** Vật lý treo 4 bánh (raycast suspension), cảm nhận rõ sự chật chội khi đi vào hẻm xe hơi `C2`.
3. **Vòng lặp Tương tác Đô thị (Phase 9 & Phase 10):**
   - Tiền tệ (`VNĐ`), mua đồ ăn/thức uống vỉa hè, thuê/mua chỗ ở, nhận việc giao hàng / chạy xe công nghệ / nhiệm vụ cốt truyện khám phá các góc khuất Sài Gòn.
   - Hệ thống trật tự đô thị (vượt đèn đỏ, đi ngược chiều, va chạm giao thông).

---

## 5. Định hướng Mở rộng Ngoài Game (Platform Extensions)

Vì tầng `Layer 1 (Headless Platform)` tách rời hoàn toàn khỏi `navicity-game`:
- **Mô phỏng Kịch bản Giao thông:** Thử nghiệm phân luồng 1 chiều, điều chỉnh chu kỳ đèn tín hiệu tại Hàng Xanh, hoặc đánh giá tác động khi đóng một cây cầu.
- **Quy hoạch & Ngập nước Đô thị:** Kết hợp mô hình DEM chiều cao thực (`0.5m – 10m`) với lượng mưa lớn + triều cường sông Sài Gòn để mô phỏng ngập cục bộ và sự dịch chuyển lộ trình của người dân.

---

## 6. Tuân thủ Pháp luật Việt Nam & Đạo đức Nội dung (12+ Lành mạnh)

Toàn bộ cơ chế gameplay, phương tiện, nhân vật và bản đồ của **NaviCity** tuân thủ nghiêm [VIETNAM_LEGAL_COMPLIANCE.md](VIETNAM_LEGAL_COMPLIANCE.md):
- **Nghị định 147/2024/NĐ-CP:** Phân loại độ tuổi **`12+`** hiển thị liên tục, khuyến cáo sức khỏe **`180 phút/ngày`** (nhắc mỗi 30 phút); tuyệt đối không vũ khí, bạo lực, máu me hay cờ bạc.
- **Luật TTATGTĐB 2024 & Nghị định 168/2024/NĐ-CP:** Tự động đội **mũ bảo hiểm** khi lái xe máy, hệ thống **12 điểm GPLX**, cảnh báo vượt đèn đỏ và tốc độ nội đô `60 km/h` kèm thưởng An toàn Giao thông.
- **Sở hữu trí tuệ & Đo đạc Bản đồ:** Dùng tên xe hư cấu & biển số mô phỏng **`NV-`**, không giả mạo phù hiệu công vụ thật, tôn trọng chủ quyền lãnh thổ Việt Nam và ghi công **`© OpenStreetMap contributors (ODbL)`**.
