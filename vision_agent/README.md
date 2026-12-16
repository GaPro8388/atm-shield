# SHIELD VISION AGENT — thử nghiệm cục bộ

Đây là nhánh nghiên cứu độc lập với PR #12. Không thay đổi cơ chế A–B–C.
Chỉ dữ liệu giả lập. Không đưa giấy ủy quyền thật, dữ liệu ngân hàng, khóa hay ảnh lên GitHub hoặc máy chủ không được phê duyệt.

## Chạy trên máy thử nghiệm (Python 3.10/3.11, Node 20+)
Tại thư mục gốc repo, sau khi checkout nhánh feature/vision-agent-local:

    python -m venv .venv
    # Windows PowerShell: .venv\Scripts\Activate.ps1
    # Linux: source .venv/bin/activate
    python -m pip install -r vision_agent/requirements.txt
    npm install --ignore-scripts --no-audit --no-fund
    npm run prepare:ocr
    python -m unittest vision_agent.test_agent
    npm test
    python -m vision_agent.server

Mở http://127.0.0.1:8765/field.html trên chính máy đó, tạo phiên và chọn ảnh giả lập. Nút Nhận diện ảnh tự gọi Vision Agent chỉ ở host này. Lần đầu PaddleOCR có thể tải trọng số; cần cài và xác minh mô hình trước khi xử lý dữ liệu được phép. Dịch vụ không lưu ảnh, không ghi nội dung yêu cầu ra log, không có CORS hoặc endpoint ngoài loopback. Không mở port ra Internet hoặc LAN. Chưa có xác thực nghiệp vụ, chưa phải production.

## Qwen tùy chọn (không bắt buộc)
Cài Ollama, tắt chức năng cloud và chặn egress theo chính sách môi trường, tải trước qwen2.5vl:3b bằng ollama pull qwen2.5vl:3b. Chạy Ollama cục bộ tại 127.0.0.1:11434. Đặt biến SHIELD_VISION_MODEL=qwen2.5vl:3b trước khi khởi động agent (PowerShell: $env:SHIELD_VISION_MODEL='qwen2.5vl:3b'; Linux: export SHIELD_VISION_MODEL=qwen2.5vl:3b). Không sử dụng model cloud. Qwen chỉ đối chiếu, không thêm mã hoặc số tiền vào danh sách. Mâu thuẫn chuyển sang soát tay.

PaddleOCR đọc tiếng Việt trên ảnh màu và ảnh tăng tương phản OpenCV, ghép các ô theo vị trí. Bộ kiểm tra hiện tại đối chiếu hai lượt và hai tổng in độc lập. Nếu không đủ, giữ một danh sách tạm để soát tay; không tự tạo phiên. Cán bộ vẫn phải nhập lại mã độc lập và xác nhận tiền/tổng trước khi gọi Session Engine V2.

## Giới hạn và nghiệm thu
- Chưa đánh giá tốc độ, độ chính xác model thật trên bộ mẫu mới; kiểm thử mock không thay thế inference.
- Yêu cầu bộ ảnh giả lập đủ nhóm trống, chữ số đầu 0, cột xa, ảnh nghiêng, mờ, bóng đổ; xác minh 100% cặp trên các ảnh được chấp nhận, không tự tạo phiên từ kết quả sai.
- Cần triển khai máy chủ riêng được phê duyệt, xác thực, TLS, phân quyền và kiểm thử iPhone/Android trước khi dùng thực tế. GitHub Pages chỉ chạy frontend cũ, không gọi dịch vụ này.
- Không phát hành bản này lên main trước khi có bằng chứng inference thật và duyệt kiến trúc.

Tài liệu: https://www.paddleocr.ai/main/en/version3.x/pipeline_usage/OCR.html ; https://ollama.com/library/qwen2.5vl ; https://ollama.com/blog/structured-outputs .

### Sửa lỗi nghiệm thu CPU
Tắt oneDNN (`enable_mkldnn=False`) để tránh lỗi PIR ArrayAttribute trên PaddlePaddle 3.3.1. Cố định phiên bản phụ thuộc chính; cần chạy inference thật để xác nhận. Tham khảo https://github.com/PaddlePaddle/Paddle/issues/77340 .
