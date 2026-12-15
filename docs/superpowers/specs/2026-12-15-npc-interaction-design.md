# Thiết kế: NPC tương tác sống động quanh người chơi

- **Ngày:** 2026-12-15
- **Trạng thái:** Đã duyệt hướng (người dùng: "ok làm theo hướng đó đi")
- **Phạm vi:** `apps/navicity-web` (chính). Server Rust giữ nguyên trong vòng này.

## 1. Mục đích

Khi đi bộ hoặc lái xe trong game, người chơi thấy NPC "chết": không tương tác với nhau, không phản ứng với người chơi, và gần như không gặp ai. Mục tiêu là để Sài Gòn quanh người chơi cảm thấy sống động, có người qua lại và có chuyện xảy ra quanh mình, kiểu game thế giới mở.

## 2. Hiện trạng (lý do NPC thấy "chết")

1. **Mỗi người đi bộ chạy một mình** (`crates/navicity-urban`, `SaigonUrbanSim::step`). Họ đi dọc cạnh đồ thị và chọn ngẫu nhiên ở ngã tư, không biết vị trí của nhau. `SidewalkDining` chỉ giảm tốc độ xuống 0,12 tại chỗ, không đi tới quán.
2. **NPC không biết có người chơi.** WebSocket `/ws/telemetry` chỉ truyền một chiều server → trình duyệt (`handle_ws`). Tương tác duy nhất là bấm `[E]` để mở hội thoại soạn sẵn (`buildSaigonNpcDialogue`).
3. **Quá thưa.** V2 có ~93 km² mà chỉ 900 NPC, nên trung bình trong bán kính 100m quanh người chơi có chưa tới 1 người.
4. **Xe chỉ tương tác qua mật độ cạnh** (`navicity-traffic`): đông thì chậm. Xe không bám xe trước, không còi nhau, không nhường người đi bộ.

## 3. Mục tiêu

**G1. Đông người quanh người chơi.** Trong bán kính ~300m quanh người chơi luôn có khoảng 150–250 người đi bộ. Họ xuất hiện và biến mất ở rìa vùng, ngoài tầm nhìn. NPC từ server ở xa vẫn hiển thị như cũ.

**G2. NPC với NPC.**
- Một phần người đi theo nhóm 2–3 người, sát nhau, cùng tốc độ.
- Hai người gặp nhau thỉnh thoảng dừng lại, quay mặt vào nhau trò chuyện 4–10 giây, có bong bóng thoại ngắn tiếng Việt.
- Khách ngồi thật ở quán vỉa hè đang mở theo ca (sáng cà phê/bánh mì, trưa cơm, tối ăn đêm). Cô bán hàng đứng cạnh quán mời khách đi ngang.
- Người đi bộ tránh nhau trên vỉa hè, không đi xuyên qua nhau.

**G3. NPC với người chơi.**
- Xe người chơi lao tới gần với tốc độ cao: NPC nhảy né sang bên và la lên (bong bóng thoại).
- Bấm còi `H` gần: người phía trước quay lại nhìn rồi tránh sang bên.
- Va chạm: NPC ngã. Người xung quanh dừng lại, quay về phía vụ việc và bàn tán (bong bóng thoại), sau đó NPC đứng dậy đi tiếp.
- Vượt đèn đỏ ngay trước NPC **"Tuần tra Giao thông (Mô phỏng)"** đứng ở ngã tư có đèn: người tuần tra thổi còi (âm thanh + bong bóng). Phần phạt tiền dùng lại luồng `onTrafficViolation` đang có. Đồng phục hư cấu, không mô phỏng đồng phục hay phù hiệu CSGT thật (`docs/VIETNAM_LEGAL_COMPLIANCE.md` mục 3.2).
- Va chạm người đi bộ được ghi nhận là một lỗi giao thông (trừ điểm GPLX, phạt mô phỏng) để giữ tinh thần giáo dục, không khuyến khích hành vi nguy hiểm.

**G4. NPC với xe.**
- Người đi bộ băng qua đường tại ngã tư có đèn khi đèn của nút đó đang đỏ. Lúc đó xe trên mọi hướng vào nút đều dừng, nên "xe dừng cho người qua" xảy ra tự nhiên.
- Khi kẹt xe gần người chơi (nhiều xe đứng yên hoặc chậm), xe máy bấm còi inh ỏi.

**Thứ tự ưu tiên:** G1 → G3 → G2 → G4. Phần phản ứng với người chơi được ưu tiên vì người chơi cảm nhận rõ nhất.

## 4. Không làm (vòng này)

- Không sửa mô phỏng NPC hay xe trên server Rust, không đổi giao thức WebSocket.
- Không làm hoạt hình khung xương cho NPC: giữ NPC dạng instanced nhiều phần như hiện tại, chỉ thêm tư thế (đứng, ngồi, ngã, quay đầu).
- Không làm đánh nhau, truy đuổi hay cấp độ truy nã.
- Không lưu trạng thái đám đông vào save game.

## 5. Điều cấm (làm xong mà vi phạm thì coi như hỏng)

- Không để FPS tụt: phần đám đông và phản ứng phải nằm trong ngân sách `docs/PERFORMANCE_BUDGET.md` (NPC + traffic ≤ 2,5 ms/khung, sàn ≥ 55 FPS). Mỗi khung không được duyệt mọi cặp NPC (O(n²)), phải dùng lưới không gian.
- NPC không được đứng lại giữa lòng đường xe chạy, trừ lúc băng qua ở ngã tư khi đèn đỏ. Đi ngang lòng đường cắt ngang dọc theo vạch vỉa hè thì được.
- Hội thoại và bong bóng thoại phải lịch sự. Không nói tục, không xúc phạm (xem `docs/VIETNAM_LEGAL_COMPLIANCE.md`). Khi bị va chạm, NPC phàn nàn kiểu "Ê chạy từ từ thôi!", không chửi bậy.
- Không được làm hỏng tương tác `[E]` đang có với NPC và quán.
- Không bạo lực, không máu (`docs/VIETNAM_LEGAL_COMPLIANCE.md`). NPC ngã rồi tự đứng dậy.

## 6. Hướng tiếp cận

| Hướng | Mô tả | Đánh đổi |
|---|---|---|
| **A. Đám đông cục bộ trên trình duyệt** *(chọn)* | Trình duyệt tự sinh và mô phỏng 150–250 NPC quanh người chơi ở 60 Hz, dựa trên dữ liệu đường đã có trong scene (`roads`, `stalls`, `signals`, `vehicles`). Mọi phản ứng được tính tại chỗ. NPC server trong vùng này bị ẩn để không trùng. | Phản ứng tức thì, không đụng server. Đổi lại, đám đông chỉ tồn tại phía người chơi đó (chấp nhận được vì game đơn người chơi) và không thuộc mô phỏng headless deterministic. |
| B. Gửi vị trí người chơi lên server | Thêm kênh trình duyệt → server, server mô phỏng phản ứng. | Trễ 50ms+ ở 20 Hz làm động tác né bị giật. Server dùng chung cho mọi tab nên các người chơi dẫm chân nhau. Khối lượng Rust lớn. |
| C. Lai | Hành vi xã hội chạy trên server, phản ứng với người chơi chạy trên trình duyệt. | Phải đồng bộ hai nơi cho cùng một NPC. Phức tạp nhất. |

**Chọn A** (quyết định của Claude): đây là cách duy nhất cho phản ứng tức thì mà không cần đổi giao thức, và giữ server sạch theo quy tắc phân lớp ADR-003.

## 7. Quyết định cách làm (quyết định của Claude, người dùng chưa xét riêng)

- **Logic tách khỏi Three.js.** Mô phỏng đám đông (sinh/hủy, di chuyển trên vỉa hè, nhóm, trò chuyện, quán, né, ngã, băng qua đường, CSGT) là TypeScript thuần trong module riêng (ví dụ `src/crowd/`), nhận đầu vào là vị trí/tốc độ người chơi, sự kiện còi/va chạm, đèn, xe, quán, và xuất ra danh sách NPC kèm tư thế. Nhờ vậy có thể viết test cho logic mà không cần WebGL.
- **Test:** web hiện chưa có test runner, nên thêm `vitest` (dev dependency) để chạy test cho module logic.
- **Hiển thị:** tái dùng các `InstancedMesh` NPC đang có trong `SaigonViewport3D.tsx`, thêm tư thế qua ma trận (ngồi = hạ thấp + gập, ngã = xoay nằm, quay đầu = yaw). Bong bóng thoại dùng sprite/canvas hoặc lớp HTML, giới hạn số bong bóng hiển thị cùng lúc.
- **Dữ liệu vỉa hè:** sinh từ polyline `roads` có sẵn trong scene: lệch sang hai bên theo `width_m` cho C0/C1/C2 (kể cả đại lộ C0 như Lê Lợi), đi giữa hẻm với C3/C4. Lưới không gian dựng một lần khi nạp scene hoặc chunk.
- **Âm thanh:** thêm vào `SaigonAudioEngine` (đang tổng hợp âm thanh thủ tục, không dùng file) tiếng còi CSGT, tiếng la ngắn và còi xe máy khi kẹt.
- **Vùng ẩn NPC server:** NPC server nằm trong bán kính vùng đám đông cục bộ thì không vẽ.

## 8. Để lại cho người làm

- Thông số cụ thể như bán kính, ngưỡng tốc độ để né, tần suất trò chuyện, thời gian ngã: chọn sao cho trông tự nhiên rồi tinh chỉnh khi chơi thử.
- Nội dung câu thoại ngắn, viết theo tinh thần `buildSaigonNpcDialogue`.
- Bong bóng thoại dùng sprite 3D hay lớp HTML: chọn theo hiệu năng.

## 9. Tiêu chí xong

- Đứng yên ở một vỉa hè Q1 vào 8h sáng: trong khung nhìn thấy ≥ 30 người đi bộ, có nhóm, có người dừng trò chuyện, có khách ngồi quán.
- Lái xe máy lao vào đám đông: NPC né. Đâm trúng: NPC ngã và người xung quanh phản ứng.
- Bấm `H` sau lưng người đi bộ: họ quay lại và tránh.
- Vượt đèn đỏ trước người tuần tra: nghe còi thổi, thấy bong bóng thoại, bị phạt.
- Ngã tư có đèn: người đi bộ băng qua khi đèn đỏ.
- FPS trong các cảnh trên vẫn ≥ 55 trên máy workstation. Test logic đám đông chạy qua.
