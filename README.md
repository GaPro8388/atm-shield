# ATM SHIELD V1 DEMO

DEMO tiếng Việt bằng HTML/CSS/JS thuần, IndexedDB và service worker. Chỉ dữ liệu hư cấu; không dùng quy ước nhận diện bao tiền thật. Không xác minh tiền thực tế trong bao.

Chạy bằng một static HTTP server hoặc GitHub Pages. Kiểm thử lõi: `npm test`. Kiểm thử trình duyệt: `python tests/browser.py` (cần Playwright Chromium).

Mỗi trình duyệt lưu dữ liệu riêng. Chuyển vai chỉ là mô phỏng, không phải xác thực hay phân quyền bảo mật. Chưa đồng bộ nhiều thiết bị. Mở online một lần trước khi dùng offline; dữ liệu có thể mất khi xóa bộ nhớ trang. Có xuất JSON/CSV để giữ báo cáo.

## Quét giấy ủy quyền DEMO
Chạy `npm install --ignore-scripts` rồi `npm run prepare:ocr` trước khi dùng máy chủ tĩnh. OCR xử lý ảnh trên thiết bị; tài nguyên OCR được phục vụ cùng nguồn, tải lần đầu cần mạng. Chỉ dùng giấy giả lập có chữ DEMO. Có thể tạo ảnh mẫu trực tiếp trong bộ quét. Soát từng mã, số tiền và tổng cộng trước khi tạo phiên. Không lưu ảnh hoặc văn bản OCR gốc vào IndexedDB. Chưa nghiệm thu trên thiết bị thật.

V1.1.1: chọn vùng ảnh, tăng tương phản cục bộ, thử lại chế độ nhận diện bố cục khác nếu kết quả chưa hợp lệ. Ưu tiên bảng mã máy/cơ cấu; văn bản OCR đặt trong mục chỉnh lỗi. Không nới điều kiện xác nhận dữ liệu giả lập và tổng tiền.

V1.1.2: phiên bản tài nguyên tĩnh chống cache cũ; OCR thử thêm bố cục, giữ ứng viên số rõ ràng nhưng không đoán ký tự. Với tài liệu DEMO, có thể chỉnh bảng trực tiếp và nhập lại tổng từ giấy gốc, bắt buộc xác nhận riêng. Không dùng tài liệu thật.
