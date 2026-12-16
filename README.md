# Hướng dẫn viên AI trong không gian AIRC

Chạy từ thư mục gốc với Docker Desktop bằng `docker compose up -d --build --wait`. Mở [triển lãm](http://localhost:5500/) hoặc [API](http://localhost:18000/docs). Xem [cấu hình và kiểm thử BE](BE/README.md), [điều khiển và kiểm tra WebXR](FE/README.md) và [nguồn dữ liệu](BE/data/README.md).

## Trình diễn T2

1. Chọn Du lịch, 300 giây rồi lập tuyến. Tuyến ban đầu là ST → VR.
2. Bấm SmartTravel, đợi tới vòng sáng rồi nhấn E. Khi mở thẻ thành công, quỹ còn 180 giây.
3. Chọn “SmartTravel đề xuất gì?” và xem trích dẫn. Chọn “SmartTravel có độ chính xác bao nhiêu?” và kiểm tra `source_id: null` trong vết công cụ.
4. Trong Mô phỏng đóng điểm, đóng VR. Điểm QA cùng chủ đề, chưa xem, đang mở và cần 90 giây nên được chọn. Mở thẻ QA, kết thúc và tải nhật ký.
5. Đối chiếu [nhật ký mẫu](BE/data/examples/example_session.json) và [báo cáo](BE/data/examples/example_report.json). T2 giữ tuyến dừng tại ST, còn 180 giây. Lập lại tuyến xem thêm QA và còn 90 giây. [Bảng T1–T4](BE/README.md) ghi kết quả giữ tuyến đạt 2/4 và lập lại tuyến đạt 4/4.

## Kiến trúc và giới hạn

LangGraph điều phối theo hành động. get_exhibit_status đọc trạng thái. Bộ luật tính tuyến từ dữ liệu hiện hành. Khi bật mô hình, LangChain ReAct gọi công cụ trạng thái và đề xuất tuyến để đối chiếu. Tuyến thực thi luôn do luật quyết định. Khi mở thẻ, hệ thống tiếp tục phần tuyến đã lập. Khi đóng điểm, hệ thống tính lại phần còn lại trong chế độ thích ứng. Công cụ làm nổi bật điểm trả mã cho cảnh 3D. Công cụ tra cứu bằng chứng tìm đoạn trích theo phòng và từ khóa. Mở Vết công cụ để xem tên, đầu vào và kết quả của hành động gần nhất.

Tra cứu từ khóa có thể bỏ sót câu hỏi diễn đạt khác. Có thể bổ sung bộ câu hỏi diễn đạt lại và đo tỷ lệ truy xuất đúng nguồn trước khi mở rộng từ đồng nghĩa. Chưa thử bằng kính thật. Bốn phòng mô phỏng thuộc hai nhóm Làm việc và Họp. Cần đối chiếu tài liệu AIRC 16/02/2026 và bộ tệp mẫu chính thức khi có.

## Phần có AI hỗ trợ

Codex hỗ trợ phân tích đề, viết mã FE và BE, tạo ngữ cảnh minh họa, soạn tài liệu và kiểm thử. Gemma trong ứng dụng hỗ trợ đề xuất tuyến. Câu trả lời lấy từ kho bằng chứng, có phân biệt ngữ cảnh mô phỏng.
