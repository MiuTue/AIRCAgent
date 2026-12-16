# Dữ liệu nguyên mẫu AIRC

## Mặt bằng và điểm trưng bày

`airc.json` giữ nguyên mã, tên, khu vực, chủ đề và thời lượng của bốn điểm trong đề. `priority` từ 1 đến 4 theo thứ tự ST, VR, QA, CAM. Các điểm bắt đầu ở trạng thái mở. Khi khách mô phỏng đóng một điểm, cập nhật trạng thái của phiên hiện tại để phiên mới có thể bắt đầu từ cùng dữ liệu gốc.

Tọa độ tính theo mét. X chạy sang phải, Y hướng lên, Z tăng về phía nam trên mặt bằng. Sảnh 10 × 10 m nằm giữa bốn phòng riêng. Bốn lối rộng 2,8 m dẫn tới SmartTravel ở phía bắc, VR/AR ở phía đông, Hỏi đáp trực quan ở phía nam và SmartCam ở phía tây. Khách xuất phát trong sảnh và nhìn về quầy đón tiếp. `front_xz` cho biết mặt biển hướng về lối tiếp cận. `fixtures` đặt nội thất tránh lối đi chính của mỗi phòng.

`position` của vật thể là tâm khối. `floor_position` và `approach_floor_position` nằm trên sàn. `min_xz`, `max_xz` và các đoạn tường dùng hệ chiếu nhìn từ trên. Màu sàn và màu nhấn phân biệt các khu vực. [Mặt bằng nhìn từ trên](../../FE/js/scene/floor-plan.png)

## Kho trích dẫn cục bộ

Mỗi đoạn trong `evidence.json` có `source_id`, mã điểm, loại thông tin, mã tài liệu, vị trí, đoạn trích và câu diễn giải. `EvidenceIndex.lookup(exhibit_id, question)` nhận câu hỏi tiếng Việt có hoặc không dấu. Công cụ lọc theo mã điểm và ưu tiên cụm từ cụ thể trong phòng đó. Câu hỏi về giá hoặc độ chính xác cần đoạn trích đúng loại. Dữ liệu thuộc `simulated_room_context` được ghi rõ là minh họa trên giao diện.

API `POST /api/exhibits/{exhibit_id}/ask` phục vụ hỏi tự do. Hỏi trong một phiên dùng thao tác `ask` và lưu một sự kiện `answer`. Thao tác hỏi giữ nguyên lượt xem và quỹ thời gian.

| Câu kiểm thử | Kết quả dự kiến |
|---|---|
| SmartTravel đề xuất gì? | Lịch trình theo ngày và chi tiết di chuyển, trích `ST-REPORT-TOUR-BUILDER`. |
| SmartTravel có độ chính xác bao nhiêu? | Báo thiếu số liệu và phương pháp đánh giá, `source_id: null`. |

Căn cứ về SmartTravel là báo cáo thực tập công khai. Bài viết của Viện CNTT dùng để xác nhận AIRC đã giới thiệu VQA và camera thông minh. Đoạn về VR mô tả phạm vi bản mô phỏng theo đề. Hồ sơ hiện chưa có tài liệu Giới thiệu AIRC ngày 16/02/2026 để đối chiếu thông số hoặc mô tả chính thức. [Báo cáo thực tập tại AIRC](https://www.scribd.com/document/990930901/Bao-Cao-Thuc-Tap) · [Bài viết của Viện CNTT, ĐHQGHN](https://iti.vnu.edu.vn/hop-tac-nghien-cuu-ung-dung-tri-tue-nhan-tao-trong-cong-nghe-y-te-so-voi-mobifone-global-va-omigroup/)

## Ghi nhật ký và dựng báo cáo

Tạo một `SessionLog` cho mỗi phiên FastAPI và giữ instance đó trong quản lý phiên của cùng worker. Lưu mốc `monotonic_ns()` khi nhận yêu cầu bắt đầu nếu API cần tính cả thời gian lập tuyến đầu. Gọi lớp ghi log sau khi chốt kết quả của thao tác và trước khi trả response. Mỗi lần cập nhật thay tệp JSON theo cách nguyên tử để luôn đọc được bản hoàn chỉnh. Phiên đang chạy được giữ trong bộ nhớ của worker. Nhật ký đã ghi có thể được đọc lại để dựng báo cáo bằng `build_session_report(log)`.

| Sự kiện | Nội dung lưu |
|---|---|
| `start` | Chủ đề chuẩn từ danh mục, ngân sách giây, chế độ dẫn khách. |
| `plan` | Các mã điểm còn lại theo thứ tự, lý do và mã điểm đóng nếu có. |
| `blocked` | Mã điểm vừa đóng. Cùng lần ghi luôn có `plan` kế tiếp, kể cả tuyến rỗng. |
| `open` | Mã điểm và thời lượng. Gọi sau khi thẻ sẵn sàng trả về. Mở lại thẻ trả `False` và chỉ tính thời lượng lần đầu. |
| `answer` | Mã điểm, `source_id` hoặc `null`, tên công cụ, loại câu hỏi, kết quả tra cứu và danh sách mã đoạn ứng viên. |
| `end` | Mã lý do kết thúc. |

Mỗi sự kiện có `seq` liên tục từ 1 và `t_ms` từ đồng hồ monotonic. Quỹ tham quan lấy từ `budget_s` trừ tổng `duration_s` của các sự kiện `open`. Câu hỏi nguyên văn, danh tính, thông tin xác thực, phản hồi mô hình và payload HTTP nằm ngoài dữ liệu lưu phiên. FE có thể hiện câu trả lời, trích dẫn và vết công cụ trực tiếp từ response.

Ví dụ dưới đây chạy từ thư mục `BE`. Các tuyến truyền vào là đầu ra mẫu để minh họa hợp đồng, sau này lấy từ bộ lập tuyến.

```python
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic_ns

from app.agent.tools.evidence import EvidenceIndex
from app.sessions.log import SessionLog

with TemporaryDirectory() as directory:
    started_ns = monotonic_ns()
    session = SessionLog(
        Path(directory), topic="Du lịch", budget_s=300, mode="adaptive",
        initial_route=["ST", "VR"], started_ns=started_ns,
    )
    evidence = EvidenceIndex()
    session.opened("ST")
    session.answer("ST", "SmartTravel đề xuất gì?", evidence)
    session.answer("ST", "SmartTravel có độ chính xác bao nhiêu?", evidence)
    session.block_and_plan("VR", ["QA"])
    session.opened("QA")
    report = session.end("completed")
    assert report["remaining_s"] == 90
```

[Nhật ký T2 mẫu](examples/example_session.json) · [Báo cáo tạo từ nhật ký T2 mẫu](examples/example_report.json)
