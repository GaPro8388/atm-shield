# ATM SHIELD V1 DEMO

DEMO tiếng Việt bằng HTML/CSS/JS thuần, IndexedDB và service worker. Chỉ dữ liệu hư cấu; không dùng quy ước nhận diện bao tiền thật. Không xác minh tiền thực tế trong bao.

Chạy bằng một static HTTP server hoặc GitHub Pages. Kiểm thử lõi: `npm test`. Kiểm thử trình duyệt: `python tests/browser.py` (cần Playwright Chromium).

Mỗi trình duyệt lưu dữ liệu riêng. Chuyển vai chỉ là mô phỏng, không phải xác thực hay phân quyền bảo mật. Chưa đồng bộ nhiều thiết bị. Mở online một lần trước khi dùng offline; dữ liệu có thể mất khi xóa bộ nhớ trang. Có xuất JSON/CSV để giữ báo cáo.

## Quét giấy ủy quyền DEMO
Chạy `npm install --ignore-scripts` rồi `npm run prepare:ocr` trước khi dùng máy chủ tĩnh. OCR xử lý ảnh trên thiết bị; tài nguyên OCR được phục vụ cùng nguồn, tải lần đầu cần mạng. Chỉ dùng giấy giả lập có chữ DEMO. Có thể tạo ảnh mẫu trực tiếp trong bộ quét. Soát từng mã, số tiền và tổng cộng trước khi tạo phiên. Không lưu ảnh hoặc văn bản OCR gốc vào IndexedDB. Chưa nghiệm thu trên thiết bị thật.

V1.1.1: chọn vùng ảnh, tăng tương phản cục bộ, thử lại chế độ nhận diện bố cục khác nếu kết quả chưa hợp lệ. Ưu tiên bảng mã máy/cơ cấu; văn bản OCR đặt trong mục chỉnh lỗi. Không nới điều kiện xác nhận dữ liệu giả lập và tổng tiền.

V1.1.2: phiên bản tài nguyên tĩnh chống cache cũ; OCR thử thêm bố cục, giữ ứng viên số rõ ràng nhưng không đoán ký tự. Với tài liệu DEMO, có thể chỉnh bảng trực tiếp và nhập lại tổng từ giấy gốc, bắt buộc xác nhận riêng. Không dùng tài liệu thật.

## V3 — Document Engine (thử nghiệm V1.2, Issue #4)
- Nhận dạng theo vùng của **mẫu giả lập SHIELD ROI DEMO**, không phải mẫu giấy ngân hàng. Đọc độc lập mã, cơ cấu, số máy và thành tiền mỗi nhóm, cùng hai dòng tổng. Không tự điền số thiếu.
- `tests/document_benchmark.py` so sánh OCR cả trang và OCR theo vùng trên cùng ảnh tổng hợp; ghi tỷ lệ đọc thành công và đối chiếu từng cặp với đáp án. Không lấy kết quả ảnh tổng hợp làm nghiệm thu thực địa.
- Hạn chế: tọa độ cố định chỉ hợp với mẫu thử; chưa hiệu chỉnh phối cảnh tự động, chưa benchmark engine OCR khác, chưa kiểm tra camera iOS/Android. Hai tổng khớp không chứng minh các mã máy đúng; yêu cầu đối chiếu từng dòng.
- Không đưa dữ liệu nghiệp vụ thật vào repo công khai; không gửi ảnh ra ngoài. Chưa được dùng vận hành.

Kết quả quét: bảng đúng hai cột Số máy và Số tiền (đ), mỗi máy một dòng; hàng cuối TỔNG CỘNG là tổng tính từ các dòng. Số máy nhận diện và hai tổng đọc từ giấy được đối chiếu riêng, không cho tạo checklist nếu thiếu hoặc lệch. Giữ tiền tố DEMO ở dữ liệu lưu, bỏ tiền tố trong bảng hiển thị.

## Giao diện điểm nạp V2 (nhánh thử nghiệm)
- Chạy `npm install --ignore-scripts`, `npm run prepare:ocr`, rồi `npm run preview:field`; mở `http://127.0.0.1:8787/atm-shield/field.html`. Máy chủ xem thử chỉ phục vụ tệp tĩnh cho máy tính hiện tại.
- Đầu ngày: bấm **Quét giấy ủy quyền** ngay đầu trang chủ → chọn nhóm/ngày/buổi → chụp hoặc chọn ảnh → soát mã máy, số tiền và tổng tiền → **Xác nhận & tạo phiên**. Nút quét luôn hiển thị ở trang chủ, kể cả khi đang xem vai KSV; thao tác khởi tạo chuyển sang giao diện CBGN. Quét ảnh giấy DEMO tạo thẳng danh sách nguồn A của V2; không nhập lại từng ATM. Sau khi tạo, danh sách máy, số tiền từng máy và tổng cộng hiển thị ngay để phân điểm nạp.
- Nhập tay và dữ liệu minh họa nằm trong mục dự phòng, đóng ban đầu. Chỉ sửa những chỗ OCR chưa đọc đúng theo giấy gốc. Thiếu/lệch số máy hoặc tổng tiền chưa được tạo phiên. Mỗi phiên vẫn cần cán bộ soát và xác nhận; không tự điền cơ cấu cassette hay mẫu tải từ số tiền OCR. Ảnh và văn bản OCR gốc không được lưu vào bản ghi phiên.
- KSV nhập độc lập bốn cassette. CBGN chọn **một tải chứa cả bốn cassette** cho máy đang nạp; mẫu Trăng/Sao/Mây chỉ là dữ liệu hư cấu, không có quy ước nhận diện thật.
- Kết quả chéo chỉ mở khi hai vai cùng xác nhận; CBGN còn xác nhận sau nạp riêng từng máy. Sai lệch và kiểm tra lại giữ trong lịch sử; không đổi phân bổ sau khi bắt đầu nhập.
- Cơ cấu từng cassette so với kế hoạch A giả lập có phiên bản. Dấu hiệu trên tải chỉ mô phỏng cơ cấu danh định, không chứng minh tiền thực tế trong tải.
- Giao diện mới lưu ở bản ghi `v2-field` trong IndexedDB, tách bản ghi `main` của V1. Không tự chuyển đổi lịch sử bốn bao cũ sang mô hình một tải.
- Kiểm thử giao diện: `python tests/field_browser.py`; quét ảnh thực bằng bộ OCR vào phiên V2: `python tests/field_ocr_browser.py`; kiểm thử nghiệp vụ: `npm test`. Chưa nghiệm thu trên thiết bị iPhone/Android thật. V1 vẫn giữ luồng quét và bản ghi cũ riêng.
- Nguồn A nhận số tiền từ kết quả quét đã soát; nhập tay dự phòng hỗ trợ dấu phân cách hàng nghìn, không giới hạn ở ba mức tiền DEMO. Nút **Nạp dữ liệu minh họa** chỉ dùng khi chủ động thử bộ mẫu; không ghi đè danh sách đang nhập.
- Danh mục cơ cấu tổng tiền riêng có thể đặt tại `.qa/authorization-presets.local.json`, dạng `{ "amounts": [...] }`. Form có lựa chọn cho từng máy, không chọn sẵn; vẫn cho nhập số tiền khác. Thư mục này bị Git bỏ qua; máy chủ xem thử chỉ nhúng danh mục trên loopback `127.0.0.1`. Không chép danh mục nghiệp vụ vào repo hay artifact công khai.
- Số tiền ủy quyền không tự quyết định mệnh giá/số tờ hoặc nhận diện tải. Nếu chưa có cấu hình cassette và tải tương ứng, hệ thống lưu đúng nguồn A nhưng khóa xác nhận hoàn thành; không tự dùng cấu hình minh họa để báo khớp.
- Danh mục cục bộ có thể thêm `cassetteSetup` với `version: 1` và `options`: bốn danh sách mệnh giá cho bốn hộp. Hộp có một lựa chọn được cố định; nhiều lựa chọn yêu cầu KSV chọn rõ, không chọn sẵn hoặc suy ngược từ nguồn A. Máy mới lưu bản cấu hình riêng; máy cũ chưa bắt đầu có nút áp dụng trong giao diện KSV. Số tờ luôn trống ban đầu. KSV có thể xác nhận số tờ và mệnh giá đã kiểm; thiếu cơ cấu số tờ chuẩn hoặc nhận diện tải vẫn chưa kết luận khớp hay cho hoàn tất máy.
