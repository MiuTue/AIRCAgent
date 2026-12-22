# Hướng dẫn viên AI trong không gian AIRC

Chạy từ thư mục gốc với Docker Desktop bằng `docker compose up -d --build --wait`. Mở [triển lãm](http://localhost:5500/) hoặc [API](http://localhost:18000/docs). Xem [cấu hình và kiểm thử BE](BE/README.md), [điều khiển và kiểm tra WebXR](FE/README.md) và [nguồn dữ liệu](BE/data/README.md).

## Trình diễn T2

1. Chọn Du lịch, 300 giây rồi lập tuyến. Tuyến ban đầu là ST → VR.
2. Bấm SmartTravel, đợi tới vòng sáng rồi nhấn E. Khi mở thẻ thành công, quỹ còn 180 giây.
3. Chọn “SmartTravel đề xuất gì?” và xem trích dẫn. Chọn “SmartTravel có độ chính xác bao nhiêu?” và kiểm tra `source_id: null` trong vết công cụ.
4. Trong Mô phỏng đóng điểm, đóng VR. Điểm QA cùng chủ đề, chưa xem, đang mở và cần 90 giây nên được chọn. Mở thẻ QA, kết thúc và tải nhật ký.
5. Đối chiếu [nhật ký mẫu](BE/data/examples/example_session.json) và [báo cáo](BE/data/examples/example_report.json). T2 giữ tuyến dừng tại ST, còn 180 giây. Lập lại tuyến xem thêm QA và còn 90 giây. [Bảng T1–T4](BE/README.md) ghi kết quả giữ tuyến đạt 2/4 và lập lại tuyến đạt 4/4.

## Kiến trúc và công cụ

Các nút trong [LangGraph](BE/app/agent/graph.py) gọi công cụ theo quy tắc xác định trước cho từng thao tác của khách. [Bộ lập tuyến dựa trên luật](BE/app/agent/rules/planner.py) nhận kết quả đọc trạng thái, xét các điểm đang mở, đúng chủ đề và chưa xem theo thứ tự ưu tiên. Nếu một điểm vượt quỹ, bộ lập tuyến xét điểm tiếp theo. Cả chuyến có tối đa hai điểm.

Khi khách mở thẻ lần đầu, hệ thống trừ thời lượng và chuyển sang điểm kế tiếp. Khi một điểm tạm đóng, chế độ giữ tuyến (`fixed`) dừng trước điểm đó nếu nó nằm trên tuyến. Chế độ lập lại tuyến (`adaptive`) tính lại phần chưa đi theo quỹ và số lượt còn lại. Giao diện dùng `adaptive`. API và bộ kiểm thử hỗ trợ cả hai chế độ.

Trong chế độ `adaptive`, khi bật Ollama và còn lượt xem, Gemma có thể gọi thêm `get_exhibit_status` qua LangChain ReAct để đề xuất tuyến. Hệ thống đối chiếu đề xuất với tuyến đã tính. Bộ luật luôn quyết định tuyến thực thi. Khi tắt Ollama hoặc khi gọi mô hình gặp lỗi, LangGraph vẫn gọi đủ các công cụ theo từng thao tác.

| Công cụ | Khi nào gọi và dữ liệu sử dụng | Kết quả |
| --- | --- | --- |
| `get_exhibit_status` | Khi bắt đầu, mở thẻ hoặc đóng điểm. Đọc chủ đề, các điểm đã xem và các điểm đã đóng trong phiên. | Danh sách điểm cùng chủ đề chưa xem, kèm trạng thái, độ ưu tiên và thời lượng. |
| `highlight_exhibit` | Sau khi lập tuyến, cập nhật tuyến hoặc mở thẻ. Nhận mã điểm tiếp theo. | Mã điểm và tọa độ tiếp cận để cảnh 3D đánh dấu. Giá trị `null` yêu cầu xóa dấu. |
| `lookup_evidence` | Khi khách hỏi. Dùng mã điểm và từ khóa trong câu hỏi để tra kho bằng chứng cục bộ. | Câu trả lời, trích dẫn và `source_id`. Khi thiếu căn cứ, công cụ nêu dữ liệu còn thiếu và trả `source_id: null`. |

Mở **Vết công cụ** sau mỗi thao tác để xem tên hàm, đầu vào và kết quả. Với câu hỏi, vết công cụ hiển thị loại câu hỏi thay cho nội dung nguyên văn. [Mã các công cụ](BE/app/agent/tools/tour.py)

## Kiểm tra WebXR

### Bật giả lập trên Chrome cho macOS

1. Cài [Immersive Web Emulator của Meta](https://chromewebstore.google.com/detail/immersive-web-emulator/cgffilbpcibhmcfbgggfhfolhkfbhmik) và ghim tiện ích lên thanh công cụ Chrome.
2. Khi ứng dụng đã chạy, mở [AIRC trên localhost](http://localhost:5500/). Nhấn biểu tượng tiện ích và bật giả lập cho trang này. Đợi trang tải lại.
3. Nhấn `Command + Option + I` để mở DevTools. Trong thẻ **WebXR**, chọn **Meta Quest 3** nếu có và dùng chế độ tay cầm (**Controllers**).
4. Kiểm tra dòng trạng thái **Desktop / VR** và nút **Vào VR**. Nếu nút vẫn bị vô hiệu hóa, xem phần kiểm tra bằng Console bên dưới.

Nếu dùng kính thật, mở ứng dụng qua HTTPS trên trình duyệt của kính. Ứng dụng yêu cầu chế độ `immersive-vr` và không gian tham chiếu `local-floor`.

### Thử di chuyển, mở thẻ và hỏi đáp

1. Chọn **Du lịch**, nhập **300** giây, bấm **Lập tuyến tham quan** rồi **Vào VR**. Kiểm tra cảnh 3D và bảng hướng dẫn viên xuất hiện.
2. Dùng bảng điều khiển của trình giả lập để xoay kính. Kiểm tra góc nhìn thay đổi theo hướng xoay. Dùng cần điều khiển trên tay cầm để đi tới vòng sáng tại SmartTravel (ST).
3. Hướng tia trỏ vào **Mở thẻ ST** trên bảng hướng dẫn rồi bóp cò (**Trigger**). Lần mở đầu tiên trừ 120 giây.
4. Dùng tia trỏ chọn **SmartTravel đề xuất gì?**. Kiểm tra câu trả lời và mã nguồn trích dẫn `ST-REPORT-TOUR-BUILDER`.
5. Bấm **Thoát VR** để trở về giao diện máy tính. Kiểm tra quỹ còn **180 giây** và điểm tiếp theo là **VR**. Lượt hỏi đáp không trừ thời gian.

### Kiểm tra bằng Console khi nút Vào VR bị mờ

Trong DevTools, mở thẻ **Console** của trang AIRC và chạy lệnh sau.

```javascript
await navigator.xr?.isSessionSupported("immersive-vr")
```

| Kết quả | Ý nghĩa và bước tiếp theo |
| --- | --- |
| `true` | Trình duyệt báo hỗ trợ phiên VR. Thử **Vào VR** để kiểm tra việc mở phiên với `local-floor`. |
| `false` | WebXR có sẵn nhưng chế độ VR chưa khả dụng. Kiểm tra thiết bị hoặc bật giả lập cho đúng trang rồi tải lại. |
| `undefined` | Trang chưa có API WebXR. Kiểm tra địa chỉ `localhost` hoặc HTTPS và quyền chạy tiện ích trên trang. |

Chưa thử bằng kính thật. [Mã tích hợp WebXR](FE/js/webxr/headset.js) · [Hướng dẫn điều khiển](FE/README.md)

## Hạn chế và hướng khắc phục

Tra cứu từ khóa có thể bỏ sót câu hỏi diễn đạt khác. Có thể bổ sung bộ câu hỏi diễn đạt lại và đo tỷ lệ truy xuất đúng nguồn trước khi mở rộng từ đồng nghĩa. Bốn phòng mô phỏng thuộc hai nhóm Làm việc và Họp. Cần đối chiếu tài liệu AIRC 16/02/2026 và bộ tệp mẫu chính thức khi có.

## Phần có AI hỗ trợ

Codex hỗ trợ viết mã, tạo ngữ cảnh minh họa, soạn tài liệu và kiểm thử. Gemma trong ứng dụng hỗ trợ đề xuất tuyến. Câu trả lời lấy từ kho bằng chứng, có phân biệt ngữ cảnh mô phỏng.
