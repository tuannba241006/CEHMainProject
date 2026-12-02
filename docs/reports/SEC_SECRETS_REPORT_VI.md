# 4.2.3. Quản lý thông tin bí mật, xử lý lỗi an toàn và lưu vết

Campus Event Hub xử lý dữ liệu xác thực, định danh vé, chứng nhận số và mã điểm danh. Các lớp xác thực và kiểm tra đầu vào của những mục trước đã giảm nhiều đường truy cập sai quyền. Mục này giảm rủi ro còn lại khi cấu hình thiếu, khi phần mềm phát sinh lỗi và khi phải điều tra sự cố. Năm mã SEC-SECRETS dùng để theo dõi triển khai trong báo cáo.

## Quản lý thông tin bí mật

**Vấn đề và nguy cơ.** Cơ chế HMAC trước đây lấy APP_KEY qua Laravel config và có thể chấp nhận chuỗi rỗng khi cấu hình thiếu. Tệp cấu hình cục bộ có thể được thêm nhầm vào Git. Mật khẩu demo và token giả lập là dữ liệu dễ nhận diện trong bản API nếu module demo vẫn nằm trong đồ thị build.

**Giải pháp và lý do.** Nhóm kiểm tra khóa tại điểm ký và xác minh bằng điều kiện mà cipher Laravel sử dụng. Cách này từ chối cấu hình không hợp lệ và giữ byte của khóa hợp lệ, nhờ đó các chữ ký đã phát hành vẫn có thể được kiểm tra. Quản lý cấu hình môi trường và kiểm tra lịch sử Git là hai lớp bổ trợ. Nhóm bổ sung quy tắc ignore cho dotenv và kiểm tra các commit của pull request bằng Gitleaks phiên bản ghim. Việc tách module demo tại thời điểm build giảm dữ liệu trong cả chunk chính lẫn chunk tải động. Giao diện tạo tài khoản nội bộ yêu cầu quản trị viên nhập mật khẩu khởi tạo và backend tiếp tục lưu hash kèm cờ đổi mật khẩu lần đầu.

**Triển khai và minh chứng.** Xem `CryptoService.php`, `CryptoKeyTest.php`, `.gitignore`, workflow `secret-scan.yml`, `frontend/src/api/client.ts` và `AdminPortal.tsx`. Bộ test dùng khóa giả lập ở cả dạng thô và base64, so sánh chữ ký bằng fixture tương thích, kiểm tra scanner với token giả lập và môi trường mẫu, đồng thời duyệt toàn bộ output API build có sourcemap.

**Hạn chế.** HMAC vẫn dùng APP_KEY chung với Laravel. NFR-SEC-02 mô tả khóa ký độc lập. Đổi khóa cần tương thích chữ ký cũ. TOTP cần giữ giá trị gốc cho phiên Kiosk và hiện chưa có mã hóa ở tầng model. Một đợt nâng cấp cần đánh giá bản ghi cũ, chiều dài ciphertext, vòng đời phiên và backup. Khả năng sử dụng các tài khoản demo thật cần được kiểm tra bởi chủ môi trường.

## Xử lý lỗi API an toàn

**Vấn đề và nguy cơ.** Khi lỗi phát sinh ở controller, cơ sở dữ liệu hoặc middleware, ngoại lệ có thể mang theo đường dẫn máy chủ, câu truy vấn và giá trị binding. Nếu debug bật nhầm ở production, bộ dựng lỗi mặc định có thể đưa thông tin kỹ thuật vào JSON trả cho người dùng.

**Giải pháp và nguyên lý.** Nhóm mở rộng handler tập trung và kiểm tra cả response lỗi được tạo trực tiếp. Validation truyền thông điệp công khai cho người dùng và phản hồi vẫn giữ status cùng header cần thiết. Với lỗi máy chủ, API trả thông báo chung và mã truy vết để bộ phận vận hành đối chiếu log. Giới hạn tại biên API cho phép giữ đầu ra debug ở local.

**Triển khai và minh chứng.** `backend/bootstrap/app.php` và `ApiResponseSecurity.php` thực hiện chuẩn hóa. `SafeErrorHandlingTest.php` dùng ngoại lệ SQL và response 5xx giả lập để kiểm tra dữ liệu nội bộ đã được loại, kiểm tra production debug, validation, 403 và CSRF thực tế.

**Hạn chế.** Các lỗi ngoài Laravel hoặc ngoài phạm vi API cần được kiểm tra theo tầng phục vụ riêng. Môi trường production vẫn phải dùng `APP_DEBUG=false`.

## Làm sạch thông tin nhạy cảm trong nhật ký

**Vấn đề và nguy cơ.** Các log JSON có thể mang ngữ cảnh lồng nhau, còn message có thể lấy trực tiếp exception, chứa SQL hoặc được điền bằng placeholder. Việc xử lý riêng từng lời gọi log dễ bỏ sót các channel ứng dụng và kênh dự phòng.

**Giải pháp và nguyên lý.** Nhóm dùng Monolog processor để lọc dữ liệu trước nội suy và format. Tên trường được chuẩn hóa để nhận diện các biến thể. Thông tin xác thực, cookie, token URL và bindings được thay bởi dấu che. Throwable được quy về metadata kỹ thuật. Các điểm ghi log đã biết truyền throwable có cấu trúc và dùng thông điệp nghiệp vụ tĩnh.

**Triển khai và minh chứng.** `SensitiveDataProcessor.php`, `ConfigureSecurityLogging.php`, `RedactingLogManager.php` và các call site là bằng chứng nguồn. `SensitiveDataRedactionTest.php` đọc log đã format từ channel trực tiếp và stack để kiểm tra tác động tới đầu ra thực tế.

**Hạn chế.** Nội dung tự do khó nhận diện nếu thiếu tên trường hoặc cấu trúc. Ứng dụng cần tránh ghi dữ liệu xác thực ngay tại nguồn. Bản ghi `failed_jobs` có đường lưu ngoại lệ riêng và cần chính sách xử lý phù hợp.

## Lưu vết sự kiện an toàn tài khoản

**Vấn đề và nguy cơ.** Audit nghiệp vụ hiện có tập trung vào thay đổi hệ thống. Sự kiện đăng nhập, thu hồi phiên và từ chối quyền cần một định dạng dự báo được để phân tích và liên kết lỗi.

**Giải pháp và nguyên lý.** Kênh security nhận các tên sự kiện và trường đã định nghĩa trước. ID tác nhân dùng dữ liệu nội bộ từ phiên được xác thực. Các lượt đăng nhập bị khóa lặp lại được giới hạn ghi theo cửa sổ đã có. Phản hồi thành công kích hoạt sự kiện đã chờ sau khi luồng xác thực hoặc giao dịch hoàn tất. Nếu kênh audit lỗi, log ứng dụng nhận thông báo kỹ thuật tối thiểu khi có thể.

**Triển khai và minh chứng.** Xem `SecurityAuditLog.php`, `SecurityEvent.php` và các điểm gọi tại controller, middleware. `SecurityAuditLoggingTest.php` đọc dòng JSON thực và đối chiếu UUID, kiểm tra rollback khi cập nhật mật khẩu, đăng nhập bị từ chối, thu hồi phiên và lỗi sink.

**Hạn chế.** Rotation cục bộ giữ 14 tệp ngày. Entitlement đọc và lưu trữ thuộc hệ thống vận hành. Giám sát tập trung và tính toàn vẹn có thể được bổ sung với kho log chuyên dụng có phân quyền.

## Truy vết HTTP giữa response và log

**Vấn đề và nguy cơ.** Cách dùng request ID từ client có thể tạo ID trùng, mang ký tự điều khiển hoặc làm sai liên kết bằng chứng. Những phản hồi trả sớm như CORS và lỗi session cũng cần cùng quy tắc.

**Giải pháp và nguyên lý.** Middleware sinh UUID phía server cho request trong phạm vi. Mã được lưu ở thuộc tính request và context Laravel, dùng cho lỗi JSON, header và audit. Khi hoàn tất request, lớp middleware xóa trường context do mình thiết lập.

**Triển khai và minh chứng.** Xem `AssignRequestId.php`, `BusinessException.php` và `config/cors.php`. `RequestTraceabilityTest.php` kiểm tra ID do client gửi, các request liên tiếp, header CORS, `Retry-After`, cookie Sanctum và khả năng đối chiếu body lỗi.

**Hạn chế.** Cơ chế phục vụ truy vết vận hành. Việc chuyển context sang job liên quan do Laravel quản lý. Môi trường nhiều instance cần giữ và tra cứu log trên phạm vi phù hợp để một mã truy vết có thể tìm thấy bản ghi tương ứng.

## Kết quả tổng hợp

Bộ hồi quy backend chạy 430 kiểm thử và 2.199 assertions, tăng từ 395 kiểm thử và 1.939 assertions của baseline. Frontend đạt 88 kiểm thử, tăng từ 84. Pint đạt trên 274 tệp và scanner không phát hiện bí mật trong thay đổi staged. Bảng kiểm thử, ma trận minh chứng theo dòng, phân loại mười phát hiện lịch sử, sơ đồ và phân định đóng góp được trình bày trong [báo cáo kỹ thuật SEC-SECRETS](SEC_SECRETS_IMPLEMENTATION_REPORT.md).
