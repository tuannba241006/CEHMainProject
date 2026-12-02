# Thiết kế SEC-SECRETS cho Campus Event Hub

Nhánh `security/ceh-sec-secrets`, baseline `9ba8f77`. SEC-SECRETS-01 đến SEC-SECRETS-05 là mã theo dõi triển khai cho mục 4.2.3. Các tham chiếu SRS gồm NFR-SEC-01 đến NFR-SEC-04 và NFR-RELI-01 theo phạm vi áp dụng của từng biện pháp.

## Phạm vi và tiêu chí

Bảo vệ thông tin bí mật ở biên API và biên ghi log, giữ khả năng đối chiếu yêu cầu với sự kiện bảo mật. Giữ tương thích với ứng dụng đang chạy, dữ liệu đã phát hành, SEC-AUTH, SEC-WEB và PKG-09. Kiểm chứng với dữ liệu giả lập và với MySQL `ceh_test` tách khỏi môi trường khác.

## Phân tích khoảng trống

| Yêu cầu | Hiện trạng | Nguồn | Khoảng trống | Mức độ | Hành động đề xuất |
|---|---|---|---|---|---|
| 01 | Secrets backend qua Laravel config. HMAC dùng khóa ứng dụng. Kiosk token lưu dạng băm. | `backend/config/{app,services,database,mail}.php`, `backend/app/Services/{CryptoService,KioskSessionService}.php` | HMAC chấp nhận khóa rỗng hoặc chuỗi base64 sai. Quy tắc ignore còn thiếu biến thể dotenv. Chưa thấy scanner trong workflow. TOTP cần truy xuất giá trị gốc khi tạo mã. | Cao cho khóa ký thiếu. Mức độ exposure của demo và TOTP cần xác minh thêm. | Từ chối ký và xác minh khi thiếu hoặc sai định dạng khóa. Giữ giá trị khóa hiệu lực của chữ ký đã cấp. Bổ sung ignore và đề xuất scan PR. Ghi nhận phương án quản lý TOTP at rest và tương thích bản ghi hiện tại. |
| 02 | Bootstrap có render riêng cho validation, auth, 403, 404 và throttle. | `backend/bootstrap/app.php`, `backend/app/Exceptions/BusinessException.php` | Một số response dùng exception message. Lỗi ngoài các nhánh đã định nghĩa có thể vào renderer mặc định. | Cao | Chuẩn hóa lỗi hệ thống API và lỗi HTTP ngoài danh sách công khai. Kiểm tra rõ production với debug bật. |
| 03 | Laravel có stack và các channel Monolog. | `backend/config/logging.php`, `backend/app/Jobs/{TransitionEventLifecycleJob,SendUpcomingEventReminderJob,ScanNoShowJob}.php`, `backend/app/Services/{BookingService,WaitlistService}.php` | Các đường ghi log hiện tại dùng raw exception message. Chưa có chính sách redaction tập trung. | Cao | Giữ metadata có cấu trúc và ngừng thu thập message exception tại nơi gọi. Che dữ liệu trước interpolation và serialization. |
| 04 | Có nhật ký nghiệp vụ và các điểm quyết định auth. | `backend/app/Services/{AuditLogService,ApprovalAuditService}.php`, `backend/app/Http/Controllers/Api/{AuthController,StepUpAuthController}.php` | Các sự kiện xác thực và phân quyền chưa có cùng hợp đồng dữ liệu và correlation. | Trung bình | Ghi sự kiện có cấu trúc vào channel chuyên dụng, với danh sách trường cố định. |
| 05 | BusinessException đọc X-Request-Id hoặc tự sinh UUID. | `backend/app/Exceptions/BusinessException.php:24`, `docs/openapi_v3.2.3.yml` | ID từ client được tin trực tiếp và các response khác thiếu ID đồng nhất. | Trung bình | Dùng UUID tạo phía server, truy cập từ request và chia sẻ ngữ cảnh log trong thời gian xử lý request. |

`UserResource.php:27` dùng so sánh email để đặt cờ giao diện soát vé. `StaffScanService.php:34` kiểm tra vai trò quản trị, quyền của đơn vị tổ chức hoặc phân công theo sự kiện. Build API baseline chứa một token giả lập từ `mockAdapter.ts:94` và một literal mật khẩu dùng ở cả danh sách đăng nhập demo và bước tạo tài khoản nội bộ trong `AdminPortal.tsx:241,1870,1902,1907`. Các đoạn trên có lịch sử tương ứng `70f536437a30` và `a2432590f21a`. Phát hiện trên bundle xác nhận khả năng đọc literal, còn tình trạng sử dụng tài khoản cần bằng chứng riêng. Việc tài khoản demo có trong dữ liệu production và giá trị biến Botkeep cần bằng chứng từ người quản trị môi trường.

## Phương án được chọn từ yêu cầu

Mở rộng cơ chế hiện có tại bootstrap, middleware và Monolog. Phương án chuẩn hóa từng controller khiến cùng một hợp đồng lỗi và nguyên tắc lọc log phải triển khai nhiều lần. Một pipeline ghi log và lưu trữ mới cần tự quản lý lifecycle và quy trình triển khai. Các bổ sung tập trung có thể kiểm tra bằng hồi quy contract, kiểm tra output thực ghi và các luồng xác thực hiện hành.

## Thiết kế chi tiết

### Secrets và CI

- Bổ sung Git ignore cho các dạng dotenv phổ biến, kiểm tra file mẫu vẫn được Git nhận và kiểm tra file đang tracked riêng. Rà soát config cache, nguồn secret và build API theo cấu hình CI. Giữ khóa ký hiện hành có nội dung hợp lệ. Việc tách hoặc đổi khóa cần kế hoạch tương thích chữ ký đã phát hành.
- Đo scanner trên phạm vi PR, với binary/action phiên bản cố định từ nguồn chính thức và output đã che dữ liệu. Dùng fixture giả lập, kiểm tra kết quả file và vị trí mà không xuất giá trị. Đánh giá lịch sử bằng quy trình riêng và ghi nhận giới hạn nếu thiếu khả năng chạy. Các bước Botkeep và cấu hình production cần do chủ môi trường xác nhận.
- Kiểm tra cả dữ liệu demo cấu hình hiển thị và dữ liệu trong các nhánh import mock. Nếu bản API đóng gói mật khẩu demo, loại đường dẫn phụ thuộc khỏi build API sau khi xác minh yêu cầu sử dụng demo. Giữ chức năng demo cho build được chọn rõ ràng. Tách mock adapter khỏi dependency graph của build API. Với form tạo tài khoản nội bộ, yêu cầu quản trị viên nhập mật khẩu khởi tạo theo validation hiện có. Kiểm tra các thao tác cập nhật tài khoản và tài khoản demo hiện có.

### Lỗi API và correlation

- Cấp UUID ở middleware toàn cục cho API và `/sanctum/csrf-cookie` trước các đường trả lỗi sớm. Không giữ correlation ID phía client. Request attribute là nguồn ID của response và lỗi; context log được dọn sạch khi request kết thúc. Kiểm tra preflight, response trực tiếp và callback xử lý lỗi Laravel ở cả middleware pipeline lẫn lớp kernel để trả header nhất quán mà không cần tạo ID lần thứ hai.
- Giữ validation, mã nghiệp vụ và thông tin công khai từ các nhánh đã biết như CSRF, step-up và throttling. Dùng JSON an toàn cho HTTP 5xx, kể cả production bật debug. Rà soát HTTP exceptions và response 5xx tạo trực tiếp, preserve trạng thái và headers có ý nghĩa. So khớp `trace_id` với `X-Request-Id` và hợp đồng OpenAPI. Giữ thông tin cần thiết để gỡ lỗi local theo cơ chế Laravel.
- Khai báo cụ thể `X-Request-Id` qua CORS cho frontend dùng credential. Kiểm tra `Retry-After` và `Set-Cookie` vẫn có trong các response tương ứng.

### Application log và security audit

- Làm sạch Monolog context và extra đệ quy, trước khi nội suy message, bao gồm trường nhạy cảm, JSON, bearer, cookie, token qua URL và ký tự điều khiển. Giới hạn đầu vào lồng sâu. Đối tượng và exception được thay bằng metadata hữu ích có kiểm soát, gồm loại lỗi và vị trí nội bộ phù hợp, tránh gọi serializer tùy ý hoặc sao chép SQL bindings. Đưa `X-Cron-Secret` vào danh sách che dữ liệu. Kiểm tra output sau format của stack và channel trực tiếp, thứ tự processor và emergency path. Ghi nhận giới hạn của queue, `failed_jobs` và nơi lưu ngoài Monolog.
- Ghi log bằng các trường event, actor ID khi đã xác thực, outcome, route name, timestamp và trace ID. Bắt sự kiện login, logout, đổi/đặt lại mật khẩu, thu hồi phiên, step-up, từ chối quyền và giới hạn đăng nhập ở nơi đủ ngữ cảnh. Ghi audit thu hồi phiên khi khóa tài khoản quản trị sau khi thao tác thành công. Kiểm tra transaction thất bại và xác minh success xảy ra sau khi thao tác hoàn tất hoặc transaction commit. Nếu audit sink lỗi, request xác thực vẫn tiếp tục theo kết quả nghiệp vụ và thông báo kỹ thuật qua đường an toàn khi có thể. Tận dụng rate limit hiện có và kiểm tra các nguồn sự kiện có thể lặp với tần suất cao.

## Kiểm chứng thiết kế

TDD với fixture giả lập cho exception SQL, lỗi HTTP, log đã format, UUID nhất quán, hai request liên tiếp, sự kiện thành công và thất bại, cùng cả hai trạng thái feature flag step-up. Chạy lại nhóm an ninh, FeedbackAndCertificateTest, toàn bộ backend, Pint, Composer và frontend. So sánh kết quả với baseline. Báo cáo kỹ thuật ghi đường dẫn và dòng source, kết quả thực chạy, giới hạn production và ma trận đóng góp. Báo cáo tiếng Việt giải thích lý do lựa chọn và cơ chế của từng nhóm.


## Baseline ghi nhận tại 9ba8f77

PHP 8.4.28, Composer 2.11.3 và MySQL 8.4 chạy trong project Docker `ceh_sec_secrets_qa`. Database `ceh_test` dùng volume và network riêng, không publish cổng. Build API baseline được lưu ở thư mục tạm để so khớp literal. Các build kiểm tra tiếp theo sử dụng outDir tạm vì repository theo dõi `frontend/dist`.

| Hạng mục | Kết quả | Thời gian đo được |
|---|---|---|
| Backend toàn bộ | 395 đạt, 0 lỗi, 1.939 assertions | 63,644 giây |
| Bộ lọc Security | 35 đạt, 0 lỗi, 95 assertions | 5,947 giây |
| FeedbackAndCertificateTest | 26 đạt, 0 lỗi, 85 assertions | 5,353 giây |
| Composer validate | Đạt | — |
| Laravel Pint | Đạt, 261 tệp | — |
| Frontend lint | Đạt | — |
| Frontend Vitest | 22 tệp, 84 test đạt, 0 lỗi | 2,95 giây |
| Frontend build API | Đạt, 3.013 modules được transform | 3,51 giây |
| Gitleaks v8.30.1 | Phát hiện token giả lập, chấp nhận placeholder và che token trong output lẫn báo cáo. Có 10 phát hiện trong lịch sử đi tới HEAD. Các vị trí nằm trong fixture, test và manifest. Xem xét từng phát hiện trước khi quyết định allowlist hoặc đánh giá sự cố. | — |

Các bộ lọc PHPUnit là tập con của lượt chạy toàn bộ. Node 22 theo CI phát cảnh báo engine cho một dependency yêu cầu Node 24. Cài dependency, lint, test và build vẫn thành công.

## Tham chiếu

- [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)
- [OWASP Error Handling Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html)
- [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)
- [Gitleaks v8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1)

## Phê duyệt và bổ sung

Thiết kế được phê duyệt với các tiêu chí sau. Bộ kiểm tra phải chứng minh tương thích chữ ký cũ và fail closed cho khóa rỗng, thiếu hoặc base64 sai. Khóa ký đang dùng APP_KEY, cần ghi nhận khác biệt với khóa độc lập theo SRS. TOTP at rest được đánh giá riêng để bảo toàn phiên Kiosk. Phân loại từng phát hiện Gitleaks bằng vị trí và commit, dùng fixture giả lập cho scanner CI. Bản API được kiểm tra toàn bộ output, gồm chunks và source map nếu sinh ra. Form Admin yêu cầu mật khẩu khi tạo tài khoản, giữ cơ chế đổi mật khẩu lần đầu.

Bộ test HTTP bao phủ response thường, validation, authentication, authorization, CSRF, step-up, throttle, SQL, exception bất ngờ, 5xx trực tiếp, preflight và Sanctum. Log kiểm chứng qua formatter và sink thực, bao gồm thứ tự interpolation, báo lỗi mặc định, context lồng sâu và vòng đời request liên tiếp. Kiểm chứng audit rollback, audit sink failure, dữ liệu actor đã xác thực và định dạng cố định. Giữ yêu cầu APP_DEBUG=false khi triển khai và ghi rõ phạm vi bảo vệ và giới hạn của log.
