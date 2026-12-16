# Backend AIRC

FastAPI cung cấp dữ liệu cảnh và phiên tham quan. LangGraph xử lý từng sự kiện trong phiên. Khi bật Ollama, vòng ReAct của LangChain đọc trạng thái qua công cụ và đề xuất tuyến. Bộ luật kiểm tra đề xuất và tiếp tục xử lý nếu mô hình lỗi, hết thời gian chờ hoặc trả tuyến sai.

## Chạy cục bộ

Từ thư mục gốc, `docker compose up -d --build` sẽ chạy backend ở [cổng 18000](http://localhost:18000/docs) và giao diện ở [cổng 5500](http://localhost:5500). Nhật ký trong container được giữ ở volume `airc_airc-sessions`. Compose mặc định gọi Ollama chạy trên máy host. Có thể đặt `AIRC_USE_OLLAMA=0` để chạy trực tiếp theo luật.

Từ thư mục `BE`, chạy trong PowerShell.

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe -m uvicorn app.main:app_factory --factory --host 127.0.0.1 --port 8000
```

Mở [Swagger UI](http://127.0.0.1:8000/docs) để chạy từng thao tác. Mặc định API dùng bộ luật. Để bật vòng ReAct, khởi động Ollama trên máy, tải model và đặt biến môi trường trước khi chạy Uvicorn.

```powershell
ollama pull gemma4:e2b
$env:AIRC_USE_OLLAMA = '1'
$env:AIRC_OLLAMA_MODEL = 'gemma4:e2b'
.venv\Scripts\python.exe -m uvicorn app.main:app_factory --factory --host 127.0.0.1 --port 8000
```

`AIRC_OLLAMA_URL` mặc định là `http://127.0.0.1:11434`. Nhật ký lưu trong `BE/runtime/sessions` hoặc thư mục cấu hình bằng `AIRC_LOG_DIR`. Chạy một worker để giữ phiên đang hoạt động trong bộ nhớ. Nhật ký đã lưu vẫn xuất được sau khi khởi động lại API. Khởi động lại backend sau khi sửa danh mục cảnh.

```text
BE/
├── app/
│   ├── api/           # Điểm truy cập HTTP và schema yêu cầu/phản hồi
│   ├── agent/
│   │   ├── models/    # Adapter LangChain cho mô hình local
│   │   ├── rules/     # Lọc điểm và tính tuyến theo ràng buộc của đề
│   │   └── tools/     # Đọc trạng thái, tra cứu căn cứ, đánh dấu điểm
│   └── sessions/     # Trạng thái phiên, sự kiện, báo cáo và xuất JSON
├── data/             # Dữ liệu cảnh, trích dẫn và bộ ca thử
└── tests/            # Kiểm thử nghiệp vụ và so sánh hai cách dẫn khách
```

## Luồng xử lý

Agent lập trước một tuyến tối đa hai điểm, rồi đánh dấu điểm đầu. Khi khách mở thẻ, phần tuyến còn lại tiến thêm một điểm. Khi nhận sự kiện đóng điểm, chế độ `adaptive` lập lại phần chưa đi dựa trên số giây và số lượt xem còn lại. Chế độ `fixed` giữ tuyến cho đến trước điểm đã đóng.

`AgentState` lưu hành động, chủ đề, quỹ còn lại, điểm đã xem, điểm đóng, phần tuyến còn lại và vết công cụ trong một lượt chạy. `SessionLog` giữ trạng thái giữa các lượt. Phản hồi `planner` cho biết `react_verified`, `rules_fallback`, `rules` hoặc `fixed`.

1. API cảnh cung cấp dữ liệu từ `airc.json`. Cảnh, công cụ và sự kiện dùng cùng mã điểm `ST`, `VR`, `QA`, `CAM`.
2. Agent lấy trạng thái hiện tại qua công cụ, xét điểm mở theo thứ tự ưu tiên và lọc theo chủ đề, điểm đã xem và quỹ thời gian còn lại. Cả chuyến có tối đa hai điểm và bỏ qua điểm vượt quỹ để xét điểm kế tiếp. Mô hình local có thể hỗ trợ hiểu lời nhập, sử dụng công cụ và giải thích. Lớp luật giữ quyền quyết định tuyến và xử lý bằng quy tắc khi mô hình tắt, lỗi, hết thời gian chờ hoặc trả đầu ra sai định dạng.
3. Khi thẻ mở thành công lần đầu, phiên mới ghi `open` và trừ thời lượng. Khi một điểm đóng, cập nhật trạng thái trong phiên, ghi `blocked` và lập lại phần tuyến còn lại. Ghi `plan` kể cả khi tuyến mới rỗng. Công cụ đánh dấu trả mã điểm cho FE, kèm tên hàm, đầu vào và kết quả để trình diễn.
4. Khi hỏi về triển lãm, công cụ tra cứu cung cấp `source_id` và trích dẫn nguyên văn. Nếu thiếu căn cứ, câu trả lời nêu phần còn thiếu và nhật ký ghi `source_id: null`.
5. Phiên xuất JSON gồm `session_id` ngẫu nhiên và danh sách `events`. Mỗi sự kiện có `seq`, `t_ms`, `type`. Nhật ký gồm `start`, `plan`, `blocked`, `open`, `answer`, `end` và loại trừ danh tính, câu hỏi nguyên văn, khóa API. Báo cáo đọc từ sự kiện để thể hiện tuyến ban đầu, thứ tự đã xem, lý do đổi tuyến và số giây còn lại.

## Kiểm thử theo đề

Chạy T1–T4 bằng cả chế độ giữ tuyến và chế độ lập lại tuyến, mỗi lượt dùng một phiên mới. Với T2, khách có 300 giây và xem `ST` trong 120 giây. Khi `VR` đóng, chế độ giữ tuyến dừng với 180 giây còn lại. Chế độ lập lại tuyến chọn `QA`, còn 90 giây sau khi khách mở thẻ.

| Ca | Giữ tuyến | Lập lại tuyến |
|---|---|---|
| T1 | ST → VR, còn 0 giây | ST → VR, còn 0 giây |
| T2 | ST, còn 180 giây | ST → QA, còn 90 giây |
| T3 | Dừng, còn 300 giây | VR → QA, còn 30 giây |
| T4 | Dừng, còn 120 giây | Dừng, còn 120 giây |

Theo tiêu chí còn lựa chọn hợp lệ thì phải tiếp tục, chế độ giữ tuyến đạt **2/4**, chế độ lập lại tuyến đạt **4/4**. Bộ kiểm thử sử dụng [scenarios.json](data/scenarios.json) và lưu hai vết hỏi đáp tại ST trong ca T2.

## API tham quan

| Phương thức | Đường dẫn | Dữ liệu |
|---|---|---|
| GET | `/api/scene` | Cảnh và trạng thái gốc. |
| POST | `/api/exhibits/{id}/ask` | `{"question":"VR khác AR thế nào?"}` để hỏi theo phòng ngoài phiên. |
| POST | `/api/sessions` | `{"topic":"Du lịch","budget_s":300,"mode":"adaptive"}` |
| POST | `/api/sessions/{id}/actions` | `{"action":"open","exhibit_id":"ST"}` |
| POST | `/api/sessions/{id}/actions` | `{"action":"block","exhibit_id":"VR"}` |
| POST | `/api/sessions/{id}/actions` | `{"action":"ask","exhibit_id":"ST","question":"SmartTravel đề xuất gì?"}` |
| POST | `/api/sessions/{id}/actions` | `{"action":"end"}` |
| GET | `/api/sessions/{id}/log` | Tải nhật ký JSON. |
| GET | `/api/sessions/{id}/report` | Báo cáo dựng từ nhật ký đã ghi. |

Mỗi response hành động có phần tuyến còn lại và quỹ thời gian. Trường `tools` ghi tên, đầu vào và kết quả của các công cụ `get_exhibit_status`, `lookup_evidence`, `highlight_exhibit` đã chạy trong lượt tương ứng.

## Dữ liệu, tra cứu và lưu phiên

[Hợp đồng dữ liệu](data/README.md) mô tả cấu trúc cảnh, kho trích dẫn và định dạng nhật ký. Chạy kiểm thử từ `BE` với `.venv\Scripts\python.exe -m unittest discover -s tests -v`.

Các tệp mẫu gốc `scenarios.json`, `example_session.json`, `README.txt`, `check_log.py` và tài liệu giới thiệu AIRC vẫn chưa có trong workspace. Ví dụ trong `data/examples/` dùng định dạng dựa trên yêu cầu trong file đề.
