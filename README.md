# ATM SHIELD V1 DEMO

DEMO tiếng Việt bằng HTML/CSS/JS thuần, IndexedDB và service worker. Chỉ dữ liệu hư cấu; không dùng quy ước nhận diện bao tiền thật. Không xác minh tiền thực tế trong bao.

Chạy bằng một static HTTP server hoặc GitHub Pages. Kiểm thử lõi: `npm test`. Kiểm thử trình duyệt: `python tests/browser.py` (cần Playwright Chromium).

Mỗi trình duyệt lưu dữ liệu riêng. Chuyển vai chỉ là mô phỏng, không phải xác thực hay phân quyền bảo mật. Chưa đồng bộ nhiều thiết bị. Mở online một lần trước khi dùng offline; dữ liệu có thể mất khi xóa bộ nhớ trang. Có xuất JSON/CSV để giữ báo cáo.
