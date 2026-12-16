# Frontend AIRC

Frontend AIRC dùng HTML, CSS, Three.js và WebXR. Cảnh lấy mặt bằng và tọa độ từ API. Bảng hướng dẫn hiển thị tuyến, điểm tiếp theo, số giây còn lại, thẻ trưng bày, đoạn trích, vết công cụ và nút tải nhật ký.

```text
FE/
├── index.html        # Trang tham quan
├── css/              # Kiểu trình bày cho trang và bảng điều khiển
└── js/
    ├── api/          # Gọi BE để lấy cảnh và điều khiển phiên
    ├── scene/        # Dựng 3D, chọn điểm, di chuyển bằng chuột và bàn phím
    ├── webxr/        # Kiểm tra hỗ trợ và điều khiển phiên VR
    └── ui/           # Form, thẻ giới thiệu, vết công cụ và báo cáo
```

Cảnh mở tại sảnh giữa. Bốn lối đi dẫn vào phòng SmartTravel, VR/AR, Hỏi đáp trực quan và SmartCam. Bảng hướng dẫn viên nằm ở góc trên phải và có nút thu gọn. Khi khách bước vào phòng, bảng tự đổi nội dung và câu hỏi gợi ý theo phòng đó. Hỏi tự do gọi API tra cứu riêng. Trong phiên, câu hỏi được lưu vết, còn thời lượng chỉ trừ khi khách đến vùng đánh dấu và mở thẻ điểm theo tuyến.

[Mặt bằng nhìn từ trên](js/scene/floor-plan.png) minh họa tọa độ trong [`airc.json`](../BE/data/airc.json). `rooms` dựng sàn, `walls` dựng tường và va chạm, `portals` đặt khung cửa và biển hai mặt. Biển dùng `front_xz` để quay về phía người đi vào. Trạm dùng `display.position` và `display.front_xz`. `fixtures` mô tả nội thất từng phòng. Nút đi tự động tìm đường cho nhân vật qua các cửa dựa trên tường và nội thất. Chạy `npm test` để thử đường đi giữa mọi cặp phòng.

## Chạy trên máy

Từ thư mục gốc, chạy `docker compose up -d --build`, rồi mở [Không gian AIRC](http://localhost:5500). Swagger của backend ở [cổng 18000](http://localhost:18000/docs). Có thể đổi cổng host bằng `AIRC_FE_PORT` hoặc `AIRC_BE_PORT`. Compose kết nối Ollama trên Windows qua `host.docker.internal:11434`.

Khi phát triển FE ngoài Docker, chạy `npm ci` và `npm run dev` từ thư mục này. Proxy mặc định nối tới backend Docker ở cổng 18000. Đặt `AIRC_BACKEND_URL` nếu chạy backend bằng Uvicorn ở cổng khác.

## Thao tác tham quan

1. Chọn chủ đề và thời gian, rồi bấm **Bắt đầu tham quan**.
2. Dùng **WASD hoặc phím mũi tên** để đi, kéo chuột để nhìn quanh. Có thể dùng **Đi đến trạm** để tự đi qua các lối mở. Thiết bị cảm ứng có thêm cụm nút điều hướng.
3. Bước vào phòng để gõ câu hỏi hoặc chọn gợi ý. Tới vòng sáng của điểm được agent đánh dấu và nhấn **E**, chọn mô hình trạm hoặc bấm **Mở thẻ** để ghi lượt xem.
4. Để thử T2, mở ST rồi dùng **Mô phỏng đóng điểm** để đóng VR. Kiểm tra tuyến đổi sang QA. Bấm **Kết thúc** để hiện nút tải nhật ký.

## Kiểm tra WebXR

Bật kính hoặc bộ giả lập WebXR, dùng trình duyệt có hỗ trợ immersive VR rồi mở trang qua `localhost` hoặc HTTPS. Nút **Vào VR** được bật khi trình duyệt báo hỗ trợ. Trong kính, dùng cần điều khiển để di chuyển và tia trỏ để chọn trạm hoặc nút trên bảng hướng dẫn 3D. Bảng này có nút mở thẻ và các câu hỏi gợi ý của điểm đang xem. Khi dùng kính truy cập từ một thiết bị khác, cần địa chỉ HTTPS mà kính có thể truy cập.

Mô-đun tích hợp kính nằm trong [headset.js](js/webxr/headset.js).
