# ATM SHIELD

Ứng dụng tiếng Việt bằng HTML/CSS/JS, IndexedDB và service worker. Giao diện V2 đọc mã ATM và số tiền từ ảnh giấy ủy quyền trên thiết bị, có bước soát và xác nhận trước khi tạo phiên. Các mẫu tải/cassette đi kèm vẫn là dữ liệu minh họa, không phải quy ước nhận diện tải thật và không xác minh tiền vật lý bên trong tải.

Chạy bằng một static HTTP server hoặc GitHub Pages. Kiểm thử lõi: `npm test`. Kiểm thử trình duyệt: `python tests/browser.py` (cần Playwright Chromium).

Mỗi trình duyệt lưu dữ liệu riêng. Chuyển vai chỉ là mô phỏng, không phải xác thực hay phân quyền bảo mật. Chưa đồng bộ nhiều thiết bị. Mở online một lần trước khi dùng offline; dữ liệu có thể mất khi xóa bộ nhớ trang. Có xuất JSON/CSV để giữ báo cáo.

## Quét giấy ủy quyền và tạo phiên
Chạy `npm install --ignore-scripts` rồi `npm run prepare:ocr` trước khi dùng máy chủ tĩnh. Mở `field.html`, chọn **Quét giấy ủy quyền**, chọn nhóm/ngày/buổi, rồi chụp hoặc chọn ảnh. OCR xử lý ảnh trên thiết bị; tài nguyên được phục vụ cùng nguồn, tải lần đầu cần mạng. Không yêu cầu chữ DEMO. Mã ATM thật được giữ nguyên, kể cả số 0 đầu mã; không tự thêm tiền tố. Ảnh và văn bản OCR gốc không được lưu vào IndexedDB hay tải lên máy chủ. Chỉ danh sách đã soát và xác nhận được ghi vào phiên cục bộ.

Đọc nhóm **Loại máy / Cơ cấu → số máy, thành tiền, danh sách mã ATM** và bảng **Mã ATM / Số tiền**, có hoặc không có cột STT. Số máy và tổng tiền trên giấy được đọc độc lập, đối chiếu với các dòng nhận diện. Mã trùng, ký tự chưa rõ, thiếu dòng hoặc lệch tổng đều chặn tạo phiên. **Soát / sửa mã máy và số tiền** luôn có sẵn, kể cả khi chưa nhận ra bố cục; chỉ sửa theo giấy gốc, sau đó kiểm tra lại và xác nhận. Không suy ra cơ cấu cassette hoặc tải từ số tiền nguồn A.

Với ảnh chụp đọc cả trang chưa khớp, bộ quét dùng vị trí từ ngữ OCR để tìm từng nhóm, ô số lượng, thành tiền, từng mã ATM và hai dòng tổng. Các vùng số được đọc lại với ảnh gốc, tương phản và lọc sắc bút xanh; hai lượt đọc phải thống nhất. Không có tọa độ, mã máy hay số tiền ngân hàng đặt sẵn. Nhóm in sẵn để trống không sinh máy; tổng số máy và tổng tiền độc lập vẫn phải khớp toàn bộ danh sách. Đọc nhầm hoặc chưa thống nhất vẫn cần soát lại, không chọn một mã chỉ vì khớp tổng tiền.

Riêng ô số lượng nhóm chưa đọc rõ có thể đếm từ danh sách mã đã đọc, chỉ khi thành tiền nhóm đọc độc lập đúng bằng số mã nhân tiền mỗi máy và không có số lượng đọc được mâu thuẫn. Giao diện ghi rõ trường hợp này để cán bộ soát lại ô số lượng. Không áp dụng cách này cho mã máy, tiền mỗi máy hoặc hai dòng tổng cuối giấy.

`python tests/photographic_authorization_browser.py` kiểm ảnh giả lập nghiêng có nét khoanh/gạch và nhóm trống. Ảnh thật do người dùng cung cấp được kiểm riêng cục bộ; ảnh, OCR gốc và kết quả nghiệp vụ không đưa vào repository hoặc artifact CI.

Kiểm thử ảnh không có DEMO: `python tests/real_authorization_browser.py` dùng ảnh tổng hợp 6 nhóm / 12 mã, kiểm đúng từng cặp mã-số tiền và tạo phiên. Đây là fixture hư cấu, không phải nghiệm thu ảnh nghiệp vụ của người dùng. Chưa kiểm thử camera iPhone/Android thật hoặc mọi mẫu giấy; bố cục chưa đọc được cần soát theo giấy gốc. Trang V1 dẫn sang V2 để tạo phiên mới; nút quét mẫu V1 chỉ giữ cho checklist mô phỏng cũ.

Lịch sử V1.1.1: chọn vùng ảnh, tăng tương phản cục bộ, thử lại chế độ nhận diện bố cục khác nếu kết quả chưa hợp lệ. Văn bản OCR đặt trong mục chỉnh lỗi.

Lịch sử V1.1.2: tài nguyên tĩnh có phiên bản chống cache cũ; OCR thử thêm bố cục, giữ số đọc rõ nhưng không đoán ký tự. Giới hạn DEMO của bản cũ đã được bỏ ở luồng quét V2 hiện tại.

## V3 — Document Engine (thử nghiệm V1.2, Issue #4)
- Nhận dạng theo vùng của **mẫu giả lập SHIELD ROI DEMO**, không phải mẫu giấy ngân hàng. Đọc độc lập mã, cơ cấu, số máy và thành tiền mỗi nhóm, cùng hai dòng tổng. Không tự điền số thiếu.
- `tests/document_benchmark.py` so sánh OCR cả trang và OCR theo vùng trên cùng ảnh tổng hợp; ghi tỷ lệ đọc thành công và đối chiếu từng cặp với đáp án. Không lấy kết quả ảnh tổng hợp làm nghiệm thu thực địa.
- Hạn chế: tọa độ cố định chỉ hợp với mẫu thử; chưa hiệu chỉnh phối cảnh tự động, chưa benchmark engine OCR khác, chưa kiểm tra camera iOS/Android. Hai tổng khớp không chứng minh các mã máy đúng; yêu cầu đối chiếu từng dòng.
- Không đưa dữ liệu nghiệp vụ thật vào repo công khai; không gửi ảnh ra ngoài. Chưa được dùng vận hành.

Kết quả quét: bảng hai cột Mã ATM và Số tiền (đ), mỗi máy một dòng; hàng cuối TỔNG CỘNG là tổng tính từ các dòng. Số máy và tổng tiền đọc trên giấy được đối chiếu riêng, không tạo phiên nếu thiếu hoặc lệch. Tiền tố DEMO chỉ dành cho dữ liệu có đánh dấu DEMO; tài liệu không có dấu này giữ nguyên mã máy.

## Giao diện điểm nạp V2 (nhánh thử nghiệm)
- Chạy `npm install --ignore-scripts`, `npm run prepare:ocr`, rồi `npm run preview:field`; mở `http://127.0.0.1:8787/atm-shield/field.html`. Máy chủ xem thử chỉ phục vụ tệp tĩnh cho máy tính hiện tại.
- Đầu ngày: bấm **Quét giấy ủy quyền** ngay đầu trang chủ → chọn nhóm/ngày/buổi → chụp hoặc chọn ảnh → soát mã máy, số tiền và tổng tiền → **Xác nhận & tạo phiên**. Nút quét luôn hiển thị ở trang chủ, kể cả khi đang xem vai KSV; thao tác khởi tạo chuyển sang giao diện CBGN. Quét ảnh giấy ủy quyền tạo thẳng danh sách nguồn A của V2; không nhập lại từng ATM. Sau khi tạo, danh sách máy, số tiền từng máy và tổng cộng hiển thị ngay để phân điểm nạp.
- Nhập tay và dữ liệu minh họa nằm trong mục dự phòng, đóng ban đầu. Chỉ sửa những chỗ OCR chưa đọc đúng theo giấy gốc. Thiếu/lệch số máy hoặc tổng tiền chưa được tạo phiên. Mỗi phiên vẫn cần cán bộ soát và xác nhận; không tự điền cơ cấu cassette hay mẫu tải từ số tiền OCR. Ảnh và văn bản OCR gốc không được lưu vào bản ghi phiên.
- KSV nhập độc lập bốn cassette. CBGN chọn **một tải chứa cả bốn cassette** cho máy đang nạp; mẫu Trăng/Sao/Mây chỉ là dữ liệu hư cấu, không có quy ước nhận diện thật.
- Kết quả chéo chỉ mở khi hai vai cùng xác nhận; CBGN còn xác nhận sau nạp riêng từng máy. Sai lệch và kiểm tra lại giữ trong lịch sử; không đổi phân bổ sau khi bắt đầu nhập.
- Cơ cấu từng cassette so với kế hoạch A giả lập có phiên bản. Dấu hiệu trên tải chỉ mô phỏng cơ cấu danh định, không chứng minh tiền thực tế trong tải.
- Giao diện mới lưu ở bản ghi `v2-field` trong IndexedDB, tách bản ghi `main` của V1. Không tự chuyển đổi lịch sử bốn bao cũ sang mô hình một tải.
- Kiểm thử giao diện: `python tests/field_browser.py`; quét ảnh mẫu và ảnh không có DEMO vào V2: `python tests/field_ocr_browser.py`, `python tests/real_authorization_browser.py`; kiểm thử nghiệp vụ: `npm test`. Chưa nghiệm thu trên thiết bị iPhone/Android thật. V1 vẫn giữ luồng quét và bản ghi cũ riêng.
- Nguồn A nhận số tiền từ kết quả quét đã soát; nhập tay dự phòng hỗ trợ dấu phân cách hàng nghìn, không giới hạn ở ba mức tiền DEMO. Nút **Nạp dữ liệu minh họa** chỉ dùng khi chủ động thử bộ mẫu; không ghi đè danh sách đang nhập.
- Danh mục cơ cấu tổng tiền riêng có thể đặt tại `.qa/authorization-presets.local.json`, dạng `{ "amounts": [...] }`. Form có lựa chọn cho từng máy, không chọn sẵn; vẫn cho nhập số tiền khác. Thư mục này bị Git bỏ qua; máy chủ xem thử chỉ nhúng danh mục trên loopback `127.0.0.1`. Không chép danh mục nghiệp vụ vào repo hay artifact công khai.
- Số tiền ủy quyền không tự quyết định mệnh giá/số tờ hoặc nhận diện tải. Nếu chưa có cấu hình cassette và tải tương ứng, hệ thống lưu đúng nguồn A nhưng khóa xác nhận hoàn thành; không tự dùng cấu hình minh họa để báo khớp.
- Danh mục cục bộ có thể thêm `cassetteSetup` với `version: 1` và `options`: bốn danh sách mệnh giá cho bốn hộp. Hộp có một lựa chọn được cố định; nhiều lựa chọn yêu cầu KSV chọn rõ, không chọn sẵn hoặc suy ngược từ nguồn A. Máy mới lưu bản cấu hình riêng; máy cũ chưa bắt đầu có nút áp dụng trong giao diện KSV. Số tờ luôn trống ban đầu. KSV có thể xác nhận số tờ và mệnh giá đã kiểm; thiếu cơ cấu số tờ chuẩn hoặc nhận diện tải vẫn chưa kết luận khớp hay cho hoàn tất máy.

## OCR – kiểm soát định danh máy (thử nghiệm)
- Đọc lại ảnh với hai chế độ nhận diện; không kết luận theo tổng tiền hoặc số máy. So sánh nguyên mã (kể cả số 0 đầu), số tiền từng máy và hai tổng. Nếu không thống nhất chỉ giữ các cặp xuất hiện ở tất cả lượt đọc, chặn tạo phiên tự động; cán bộ chụp lại hoặc sửa bảng theo giấy gốc. Đọc mã riêng không ép whitelist chữ số và từ chối các kết quả có ký tự/mã khác nhau.
- Hai lượt OCR có thể cùng đọc sai; luôn cần soát giấy gốc. Đây không phải nghiệm thu điện thoại thực tế. Chỉ sử dụng giấy giả lập trên môi trường công khai.

## P0 – Bộ quét ảnh và cổng soát mã (15/12/2026)
- Tái sử dụng tiền xử lý đã kiểm thử ở PR #6: cân nghiêng nhẹ theo dòng chữ, bù nền theo vùng làm lượt đọc dự phòng, giới hạn độ phân giải và giữ ảnh màu. Thêm căn phối cảnh bốn góc do người dùng chọn khi ảnh chụp xéo (chưa tự phát hiện góc); không sửa nội dung chữ số. Công thức ánh xạ phối cảnh nghịch và nội suy song tuyến tính, tham khảo tài liệu OpenCV. Nghiên cứu: https://tesseract-ocr.github.io/tessdoc/ImproveQuality.html và https://docs.opencv.org/3.4/da/d6e/tutorial_py_geometric_transformations.html.
- Sau OCR ảnh, ngay cả hai lượt thống nhất, CBGN phải nhập mã nhìn trực tiếp từ giấy cho từng dòng; nếu không khớp (kể cả số 0 đầu) khóa tạo phiên. Sau chỉnh bảng hoặc đổi ảnh, mọi xác nhận cũ mất hiệu lực. Không sao chép mã từ OCR. Cần soát số tiền và hai tổng theo giấy gốc. Tính năng này tăng thao tác nhưng là gate độc lập khi chưa có danh mục mã máy được phê duyệt. Không chứng minh OCR tuyệt đối chính xác, không thay thế quy trình nghiệp vụ.
- Không dùng giấy thật trên môi trường công khai. Cần nghiệm thu trên ảnh giả lập tái hiện lỗi và điện thoại thật; không coi bộ ảnh tổng hợp là chứng nhận thực địa.

## Vision Agent Web — thử nghiệm không cần máy chủ
Nhánh feature/vision-agent-web dùng PaddleOCR.js PP-OCRv6 tiếng Việt và ONNX Runtime Web WASM một luồng. GitHub Actions build và tải model từ nguồn chính thức, đóng gói model và runtime trong GitHub Pages cùng nguồn. Ảnh xử lý trên trình duyệt, không gửi ảnh lên GitHub/AI cloud. `npm install`, `npm run prepare:ocr`, `npm run prepare:vision`, sau đó chạy máy chủ static để test. Có nút Vision Agent riêng trong scanner để không thay thế OCR hiện tại trước nghiệm thu. Kiểm thử inference thật và tạo phiên phải PASS; chưa xác nhận Safari iOS hay bộ ảnh khó. Chỉ giấy giả lập. Không cần laptop/VPS để chạy bản Pages sau khi phát hành. Qwen/Ollama không chạy trong bản này.

### Vision Web: đọc vùng mã bằng hai engine
PaddleOCR phát hiện bố cục và đọc cơ cấu/tổng; Tesseract đọc lại vùng mã trên pixel ở hai ảnh chuẩn bị khác nhau. Không sửa chữ số bằng độ dài hay tổng tiền. Các lượt không thống nhất chỉ hiển thị nháp, soát mã và hai tổng độc lập trước tạo phiên. Chưa công nhận kết quả trên thiết bị thật cho đến khi nghiệm thu.

### NeuroVision V4: chụp/chọn ảnh rồi nhận diện
Mở `neurovision-preview.html`, bấm **Chụp ảnh** hoặc **Chọn ảnh**, rồi **Nhận diện ảnh**. PaddleOCR tìm các vùng chỉ chứa số; V4 đọc pixel của từng vùng. Bảng hiển thị ảnh cắt cạnh kết quả để soát. Vùng hai bộ đọc không thống nhất hiện **Cần soát**, giữ riêng kết quả thô V4 và không thay bằng số của bộ dò vùng. Nếu một khung chứa nhiều cụm số mà chưa tách được theo khoảng trắng trên ảnh, khung đó được giữ ở trạng thái chưa đọc. Không đoán độ dài mã, không cắt bớt chữ số hoặc suy ra mã theo tổng tiền.

**Sửa vùng đọc** là lựa chọn dự phòng, đóng ban đầu; không cần khoanh tay để bắt đầu quét. Tài nguyên cùng nguồn, ảnh không tải lên máy chủ. Trang này chỉ liệt kê vùng số: chưa ghép thành cặp mã ATM/số tiền, không tạo phiên hoặc tự xác nhận tổng. Bộ dò có thể bỏ sót vùng chứa cả chữ và số, chữ viết tay hoặc ảnh mờ. Canvas trang giới hạn 3 triệu pixel / cạnh dài 2000; vùng được đọc tuần tự, tối đa 120 vùng; giải phóng bộ dò trước khi tải V4.

Kiểm thử `python tests/neurovision_preview_browser.py` chạy bộ dò và ONNX thật trên Chromium/WebKit, kiểm thao tác không khoanh tay, chọn ảnh/camera, giữ số 0 đầu, kết quả bất đồng, quét lại, sửa vùng dự phòng và xóa kết quả cũ. Ảnh Arial độc lập đã bộc lộ V4 đọc nhầm `1` thành `4`; các kết quả bất đồng phải bị giữ để soát. Đây là nghiệm thu luồng thao tác và xử lý bất đồng, chưa phải chứng nhận độ chính xác toàn tài liệu hoặc iPhone thật.
