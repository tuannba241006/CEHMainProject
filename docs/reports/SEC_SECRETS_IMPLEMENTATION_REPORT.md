# Báo cáo kỹ thuật SEC-SECRETS

## Mục tiêu và phạm vi

Mục 4.2.3 của Campus Event Hub tập trung vào quản lý thông tin bí mật, dữ liệu trong lỗi và nhật ký, cũng như khả năng truy vết. SEC-SECRETS-01 đến SEC-SECRETS-05 là mã triển khai dùng trong báo cáo. Đối chiếu SRS v3.1.3 gồm NFR-SEC-01 về phiên và xác thực, NFR-SEC-02 về HMAC, NFR-SEC-03 về TOTP/Kiosk, NFR-SEC-04 về dữ liệu cá nhân và NFR-RELI-01 về audit nghiệp vụ. Hợp đồng HTTP tham chiếu OpenAPI v3.2.3, nhất là lỗi xác thực, validation, throttle và `X-Request-Id` của Sanctum.

Phạm vi kiểm thử dùng baseline `9ba8f77` của `security/ceh-sec-secrets`, có các PR #55, #56 và #57. Toàn bộ PHP/MySQL chạy trong Docker project `ceh_sec_secrets_qa`. APP_KEY được sinh cho QA từ cấu hình mẫu. Database MySQL 8.4 `ceh_test` và volume Composer thuộc project riêng, đường dẫn source trỏ vào worktree SEC-SECRETS, các cổng QA không được publish. Frontend được kiểm thử với Node 22 theo CI.

## Security Gap Analysis

| Yêu cầu | Cơ chế trước triển khai | Nguồn | Khoảng trống | Mức độ | Biện pháp |
|---|---|---|---|---|---|
| SEC-SECRETS-01 | Laravel config đọc bí mật backend. HMAC lấy APP_KEY. Botkeep và scheduler dùng cấu hình/secret riêng. | `backend/config/{app,services,database,mail}.php`, `CryptoService.php`, workflow scheduler | Khóa ký thiếu có thể trở thành khóa rỗng. Một số dotenv lọt quy tắc ignore. Bundle API còn mật khẩu mặc định và token mock. Lịch sử Git chưa có phân loại scanner. | Cao | Kiểm tra khóa bằng cipher Laravel, bảo toàn byte hợp lệ, thêm ignore, tách demo và chạy scanner theo PR. |
| SEC-SECRETS-02 | Bootstrap có các nhánh JSON riêng cho validation, auth, 404, 403 và throttle. | `backend/bootstrap/app.php`, `BusinessException.php` | 403 có thể dùng message exception. Lỗi ngoài các nhánh đặc biệt đi qua renderer mặc định. Response 5xx trực tiếp cũng có thể mang dữ liệu nội bộ. | Cao | Tạo lỗi JSON an toàn trong phạm vi API, giữ status và header cần thiết. |
| SEC-SECRETS-03 | Laravel ghi Monolog theo kênh và log lỗi mặc định có thể chứa exception nguyên bản. | `backend/config/logging.php`, các job và dịch vụ đã rà soát | Một số nơi ghi raw exception message. Context, interpolation, SQL và formatter cần cùng ranh giới lọc. | Cao | Dùng processor trước serialize, giữ metadata lỗi, bảo vệ log dự phòng. |
| SEC-SECRETS-04 | Có nhật ký duyệt nghiệp vụ và hành vi auth/rate limit. | `AuditLogService.php`, `ApprovalAuditService.php`, `AuthController.php` | Chưa có bản ghi xác thực thống nhất để đối chiếu request. | Trung bình | Security audit JSON riêng, danh sách trường cố định, log sau khi kết quả thành công. |
| SEC-SECRETS-05 | BusinessException nhận ID từ header yêu cầu hoặc tự sinh. | `BusinessException.php`, `docs/openapi_v3.2.3.yml` | Client điều khiển ID và response khác không cùng nguồn truy vết. | Trung bình | UUID do server sinh, bổ sung response header và context có vòng đời request. |

## Kiến trúc và luồng xử lý

### 1. Quản lý bí mật

```mermaid
flowchart LR
  A["Biến môi trường backend"] --> B["Laravel config và config cache"]
  B --> C["CryptoService kiểm tra APP_KEY"]
  C --> D["Ký và xác minh vé, chứng nhận"]
  E["Cấu hình Vite API hoặc demo"] --> F["Đồ thị module theo build"]
  F --> G["Bản API chỉ chứa module API"]
```

### 2. Xử lý lỗi

```mermaid
flowchart TD
  A["HTTP request"] --> B["Middleware và route"]
  B --> C["Exception qua handler Laravel"]
  B --> D["Response trực tiếp"]
  C --> E["Giữ status và hợp đồng công khai"]
  D --> F["Chuẩn hóa 5xx và trace"]
  E --> F
  F --> G["HTTP response"]
```

### 3. Lọc thông tin log

```mermaid
flowchart LR
  A["Ứng dụng hoặc Laravel report"] --> B["Message, context và extra"]
  B --> C["Lọc và giảm exception thành metadata"]
  C --> D["Nội suy placeholder an toàn"]
  D --> E["Formatter và log sink"]
```

### 4. Security audit

```mermaid
flowchart LR
  A["Kết quả xác thực hoặc phân quyền"] --> B["SecurityAuditLog"]
  B --> C["Sự kiện có kết quả thành công sau response"]
  B --> D["Sự kiện thất bại tại điểm quyết định"]
  C --> E["Monolog daily JSON"]
  D --> E
  E --> F["security-YYYY-MM-DD.log"]
```

### 5. Request traceability

```mermaid
flowchart LR
  A["Request API, preflight hoặc Sanctum"] --> B["AssignRequestId sinh UUID"]
  B --> C["Request attribute và log context"]
  C --> D["Laravel handler và security audit"]
  D --> E["X-Request-Id và trace_id trên lỗi JSON"]
  E --> F["Dọn context theo request"]
```

## Chi tiết biện pháp và giới hạn

### Secrets Management

Backend tiêu thụ cấu hình đã nạp ở `config`, nên việc cache cấu hình dùng cùng nguồn giá trị. Backend DB, Redis và mail đọc cấu hình máy chủ. Scheduler đọc biến cấu hình và so sánh header bằng `hash_equals`. Git ignore bao phủ dotenv cục bộ và giữ file mẫu. Botkeep tự build API từ môi trường workflow hiện có. Kiosk token được băm ở tầng lưu trữ, chỉ giải trả token gốc lúc cấp phiên qua resource có allowlist. Vòng đời token Sanctum, reset token và OTP tiếp tục theo cơ chế hiện tại.

Vite dùng cờ build để tách bundle API và demo. Kiểm thử kiểm tra module graph cùng toàn bộ tệp build, gồm chunks và sourcemap sinh ra trong bài kiểm tra. Giao diện quản trị yêu cầu giá trị khởi tạo khi tạo mới. Backend vẫn áp dụng validation, hash và cờ bắt buộc đổi mật khẩu; các API caller cũ có thể bỏ trống để backend sinh ngẫu nhiên như trước. Cờ hiển thị nhân viên soát vé có nhánh email cũ ở `UserResource.php:30`; `StaffScanService.php:34` kiểm tra quyền quản trị, quyền đơn vị tổ chức hoặc phân công theo sự kiện. Tình trạng tài khoản demo trên production chưa được xác minh.

### Phân loại phát hiện trong lịch sử Git

Gitleaks v8.30.1 với `--redact=100` quét các commit dẫn tới baseline `9ba8f77`. Mười phát hiện dưới đây được đối chiếu theo dòng tại commit gốc. Kết quả mô tả phạm vi đã quét và loại phát hiện, không xác nhận tình trạng tài khoản hay cấu hình production.

| Finding ID | File | Commit | Secret Type | Classification | Risk | Resolution |
|---|---|---|---|---|---|---|
| GL-01 | `backend/database/seeders/E2EOps0405FixtureSeeder.php:357` | `7311974db933b3b23bc89c81c0c890a86d62522f` | generic-api-key, trường TOTP | Test fixture | Thấp trong dữ liệu E2E. Nếu chạy seeder trên môi trường thật, phiên Kiosk nhận khóa đã xuất hiện trong lịch sử. | Chỉ chạy seeder trong môi trường kiểm thử. Không thấy seeder được gọi từ seeder mặc định. Chủ môi trường cần kiểm tra riêng nếu từng chạy thủ công. |
| GL-02 | `frontend/src/test/tickets.service.test.ts:76` | `70f536437a302032160b30d7717cbef05d45dd7b` | generic-api-key, idempotency key | False positive | Thấp. Giá trị là mã đối chiếu request trong Vitest, dùng với API mock. | Giữ fixture và ghi nhận phân loại. |
| GL-03 | `backend/tests/Feature/SelfAttendanceAndOverrideTest.php:107` | `4d8435392f603d57ab2698513c39a50685f34a8e` | generic-api-key, trường TOTP | Test fixture | Thấp. Bản ghi phiên được tạo bởi kiểm thử PHP. | Giữ fixture trong test và kiểm soát database chạy test. |
| GL-04 | `.agents/scripts/tests/test_toolkit.py:65` | `5b5f663a8931f7df190c0220df3e1347a4ab1847` | stripe-access-token, mẫu đưa vào file tạm | Test fixture | Thấp. Test tạo mẫu để xác nhận bộ dò bí mật. | Giữ bằng chứng phân loại và đối chiếu theo commit nếu xuất hiện lại. |
| GL-05 | `.agents/manifest.lock.json:64` | `5b5f663a8931f7df190c0220df3e1347a4ab1847` | generic-api-key, SHA-256 thành phần | False positive | Thấp. Giá trị hex 64 ký tự nằm trong bảng checksum theo đường dẫn. | Giữ checksum phục vụ xác minh tính toàn vẹn. |
| GL-06 | `.agents/manifest.lock.json:65` | `5b5f663a8931f7df190c0220df3e1347a4ab1847` | generic-api-key, SHA-256 thành phần | False positive | Thấp. Giá trị hex 64 ký tự nằm trong bảng checksum theo đường dẫn. | Giữ checksum phục vụ xác minh tính toàn vẹn. |
| GL-07 | `.agents/manifest.lock.json:71` | `5b5f663a8931f7df190c0220df3e1347a4ab1847` | generic-api-key, SHA-256 thành phần | False positive | Thấp. Giá trị hex 64 ký tự nằm trong bảng checksum theo đường dẫn. | Giữ checksum phục vụ xác minh tính toàn vẹn. |
| GL-08 | `.agents/.ag-kit/manifest.json:73` | `5b5f663a8931f7df190c0220df3e1347a4ab1847` | generic-api-key, SHA-256 tệp | False positive | Thấp. Giá trị hex 64 ký tự nằm trong bảng checksum theo đường dẫn. | Giữ checksum phục vụ xác minh tính toàn vẹn. |
| GL-09 | `.agents/.ag-kit/manifest.json:74` | `5b5f663a8931f7df190c0220df3e1347a4ab1847` | generic-api-key, SHA-256 tệp | False positive | Thấp. Giá trị hex 64 ký tự nằm trong bảng checksum theo đường dẫn. | Giữ checksum phục vụ xác minh tính toàn vẹn. |
| GL-10 | `.agents/.ag-kit/manifest.json:80` | `5b5f663a8931f7df190c0220df3e1347a4ab1847` | generic-api-key, SHA-256 tệp | False positive | Thấp. Giá trị hex 64 ký tự nằm trong bảng checksum theo đường dẫn. | Giữ checksum phục vụ xác minh tính toàn vẹn. |

Workflow quét các commit thuộc pull request, báo trạng thái và mã thoát, đồng thời lưu tạm đầu ra Gitleaks ngoài log CI. Quy tắc mặc định được lấy từ bản binary ghim cố định. Kết quả quét dùng cho review PR và chưa được thiết lập thành branch protection. Không tạo allowlist cho mười phát hiện lịch sử.

### Khóa ký và TOTP

`CryptoService.php` lấy khóa từ `config('app.key')`, ánh xạ đến `APP_KEY`, cùng nguồn khóa mã hóa Laravel. SRS NFR-SEC-02 mô tả khóa ký độc lập. Chữ ký HMAC-SHA256 và chuỗi đầu vào được giữ nguyên để bảo toàn vé và chứng nhận đã cấp. Kiểm tra cấu hình từ chối khóa thiếu, rỗng, base64 không giải mã được và kích thước khóa không được cipher cấu hình hỗ trợ. Việc tách khóa cần có phương án xác minh chữ ký cũ. Quy trình triển khai phải cung cấp đúng khóa hiện có và thống nhất cấu hình trên mọi instance.

`KioskSessionService.php:30–36` băm token phiên bằng SHA-256 nhưng lưu giá trị TOTP base32 để sinh và xác minh mã. `PhienKiosk.php` không có cast mã hóa cho trường này. Cột hiện tại dài 64 ký tự. Mã hóa ứng dụng cần đánh giá kích thước ciphertext và khả năng đọc cả giá trị cũ lẫn mới trong lúc rollout. Vì phiên đang hoạt động phụ thuộc giá trị cũ, nhánh này chỉ đánh giá rủi ro và giữ tính tương thích dữ liệu. Sự bảo vệ của ổ đĩa và backup production cần xác minh với chủ môi trường.

### Safe Error Handling và Request Traceability

`AssignRequestId` chạy trước CORS và middleware bảo vệ route. Giá trị header đến từ client không được tái sử dụng. Response API có header `X-Request-Id`, lỗi JSON dạng object có `trace_id` giống header. Context phục vụ log được dọn theo từng request. Handler giữ validation, xác thực và mã nghiệp vụ có sẵn. Lỗi 5xx bất ngờ có thông báo chung và status phù hợp. Các mã 5xx công khai của scheduler và cấu hình đơn vị được giữ theo danh sách tường minh. Phạm vi bảo vệ gồm API và route Sanctum CSRF. Cấu hình vận hành vẫn phải đặt `APP_ENV=production` và `APP_DEBUG=false`.

### Sensitive Data Redaction

Processor xử lý structured context, extra, JSON, authorization, cookie, header cron, token trong query, dữ liệu SQL và ký tự điều khiển trước formatter. Exception được giảm thành class và metadata vị trí, bỏ dữ liệu message, stack và bindings của Laravel report. Pipeline dùng đầu vào an toàn cho interpolation. Các producer từng nối message exception được chuyển sang truyền throwable qua trường phù hợp. Phần xử lý text tự do dựa trên trường và cấu trúc đã biết. Chính sách producer vẫn cần tránh đưa bí mật không gắn nhãn vào log. Cơ chế `failed_jobs` của Laravel có thể lưu exception ngoài Monolog. Các logger ngoài Laravel, hạ tầng và lịch sử log có chính sách xử lý riêng.

### Security Audit Logging

Audit ghi login, logout, password change/reset, session revocation, xác thực lại và access denial vào kênh JSON daily. Luồng ghi success chạy sau response thành công và sau giao dịch nghiệp vụ tương ứng. Biên xem xét lỗi ghi kiểm tra channel chuyên dụng và chuyển thông điệp kỹ thuật cố định sang log ứng dụng khi có thể. Nếu cả hai sink gặp sự cố, hệ thống giữ kết quả xác thực hoặc từ chối truy cập. Rotation 14 tệp ngày, quyền tệp `0640` khi runtime và filesystem hỗ trợ, có khóa ghi theo handler. Administrator hạ tầng vẫn có quyền thay đổi tệp log.

## Minh chứng trước và sau

| Hạng mục | Baseline hoặc lượt RED | Sau triển khai |
|---|---|---|
| Lỗi API | Với fixture exception và debug bật, baseline hiển thị message và stack. | Fixture nhận HTTP 500, `INTERNAL_ERROR`, thông báo chung và UUID ở cả header và body. |
| Log | Một số job lấy `getMessage()`; report mặc định đưa throwable vào context. | Bài kiểm thử đọc output từ handler/formatter, giữ ID và metadata, kiểm tra các marker giả lập không còn trong nội dung. |
| Audit | Lượt RED không có sự kiện login, rate limit và password reset tại sink. | JSON có event và outcome cố định. Mật khẩu, email, reset token không xuất hiện trong output của fixture. |
| Trace | Lượt RED thiếu header, có đường dùng ID do client truyền. | UUID khác nhau giữa các lượt và liên kết được phản hồi với log. |
| Scanner | Lịch sử baseline có 10 phát hiện đã phân loại. | Workflow dùng rule ghim và dữ liệu giả lập, không in giá trị phát hiện. |

## Triển khai và rollback

- Xác nhận `APP_DEBUG=false`, APP_KEY hiện có và đồng nhất giữa các instance, cấu hình secret ngoài source, config cache, nguồn artifact API và cấu hình CORS thực tế.
- Xác nhận khả năng ghi và lưu giữ log theo policy, phạm vi tài khoản được đọc log, giám sát cảnh báo sink và quy trình với log, queue, backup.
- Kiểm tra mẫu vé/chứng nhận đã phát hành, Kiosk đang hoạt động, đăng nhập và step-up trên môi trường được chủ hệ thống phê duyệt.
- Khi rollback, dựng lại artifact ứng dụng từ commit đã xác định, giữ nguyên khóa, giữ audit logs theo chính sách lưu giữ và kiểm tra lại đường xác thực, chứng nhận, scheduler. Nhánh này không thêm migration.
- Người quản trị đánh giá dữ liệu demo đang sử dụng, kế hoạch tách khóa HMAC và mã hóa TOTP theo hướng tương thích. Gitleaks được theo dõi trên PR trước khi chủ repo quyết định áp dụng branch protection.

## Ma trận minh chứng

| Mã | File và dòng | Test hoặc lệnh tái hiện | Kết quả quan sát |
|---|---|---|---|
| SEC-SECRETS-01 | `backend/app/Services/CryptoService.php:13` | `CryptoKeyTest` | Chữ ký fixture hợp lệ vẫn xác minh được. Khóa thiếu hoặc sai bị từ chối. |
| SEC-SECRETS-01 | `.github/scripts/test-secret-scan.sh`, `.github/workflows/secret-scan.yml:1` | `bash .github/scripts/test-secret-scan.sh` | Chấp nhận placeholder. Bắt token tổng hợp ở commit thường và merge, không in giá trị. |
| SEC-SECRETS-01 | `frontend/scripts/verify-production-build.mjs:43`, `frontend/src/screens/admin/AdminPortal.tsx:1906` | `npm run test:bundle`, `admin-user-password.test.tsx`, `CreateInternalUserTest` | API không tải module demo. Form cần mật khẩu riêng và backend giữ cờ đổi lần đầu. |
| SEC-SECRETS-02 | `backend/bootstrap/app.php`, `backend/app/Support/ApiResponseSecurity.php:59` | `SafeErrorHandlingTest` | Cả exception lẫn 5xx trực tiếp có JSON an toàn, kể cả cấu hình debug production sai. |
| SEC-SECRETS-03 | `backend/app/Logging/SensitiveDataProcessor.php:39`, `backend/app/Logging/RedactingLogManager.php:10` | `SensitiveDataRedactionTest` | Đọc output đã format ở stack, direct, daily security, report mặc định và emergency. |
| SEC-SECRETS-04 | `backend/app/Services/SecurityAuditLog.php:50,62`, `backend/tests/Feature/Security/SecurityAuditLoggingTest.php:41,63,85,104,128` | `SecurityAuditLoggingTest` | Audit có cấu trúc, đối chiếu được trace, giới hạn sự kiện 429 và giữ kết quả xác thực khi sink lỗi. |
| SEC-SECRETS-05 | `backend/app/Http/Middleware/AssignRequestId.php:16`, `backend/app/Support/ApiResponseSecurity.php:20` | `RequestTraceabilityTest` | Theo dõi request liên tiếp, log mặc định sau exception, preflight và cookie Sanctum. |

Để trình bày trước giảng viên, ưu tiên các tình huống SQL exception ở production debug, formatter kiểm tra token giả lập, audit rollback, và preflight cùng Sanctum. Sơ đồ ở trên đối chiếu với các điểm nguồn theo ma trận.

## Review và rủi ro còn lại

| Mức | Phát hiện | Xử lý hoặc giới hạn |
|---|---|---|
| Trung bình | Header kỹ thuật từ 5xx trực tiếp | Giới hạn header chuyển tiếp và kiểm tra response với header nội bộ giả lập. |
| Trung bình | Audit ghi lặp trong cửa sổ 429 và bỏ sót đường middleware thu hồi phiên | Đánh dấu cửa sổ bằng cache key dẫn xuất và ghi sự kiện khi đã xóa phiên kể cả response sau đó là lỗi. |
| Trung bình | Lọc log bỏ sót biến tên cấu hình hoặc bí mật đứng sau ngữ cảnh thường | Bổ sung tên trường cấu hình có thật và kiểm tra đầu ra formatter trên các kênh. |
| Trung bình | Quét PR bỏ sót nội dung phát sinh tại merge commit | Dùng diff theo cha đầu tiên ở merge, giữ phạm vi duyệt commit của PR. Fixture tạo merge để kiểm chứng. |
| Trung bình | APP_KEY dùng chung và TOTP tương thích dữ liệu cũ | Chủ môi trường cần kế hoạch quản lý khóa và mã hóa tương thích. |
| Thấp | Cảnh báo gửi email khi cấp tài khoản nhưng handler không gửi | Sửa thông báo thành yêu cầu đổi mật khẩu lần đầu. |
| Thấp | Workflow và script scanner thuộc checkout PR | Đánh giá các thay đổi scanner qua review tin cậy trước khi dùng làm branch protection. |
| Thấp | Giới hạn API mật khẩu hiện có tính theo ký tự, bcrypt có giới hạn byte | Ghi nhận giới hạn hiện hữu. Điều chỉnh policy cả API và UI cần có bước tương thích riêng. |
| Thông tin | Laravel có thể truyền context sang job phát sinh từ request | Bài kiểm thử xác nhận context được dọn giữa các yêu cầu HTTP. Kiểm thử không đánh giá worker dài hạn. |

Bản demo offline được chọn bằng `VITE_APP_MODE=demo`. Đặt thêm `VITE_SHOW_DEMO_LOGIN=true` nếu cần nút đăng nhập nhanh. Bản API loại đường gọi fallback sang mock. Bản `frontend/dist` được tạo lại vì Docker Compose mặc định phục vụ trực tiếp thư mục tracked này. Bản dành cho Compose giữ API tương đối và được kiểm tra 62 tệp với tám giá trị fixture, không có kết quả trùng.

## Kết quả kiểm thử

| Verification | Baseline | Final | Status | Evidence |
|---|---|---|---|---|
| Backend toàn bộ | 395 pass, 0 fail, 1.939 assertions, 63,644 s | 430 pass, 0 fail, 2.199 assertions, 66,098 s | Đạt | `vendor/bin/phpunit --colors=never` |
| Security | 35 pass, 0 fail, 95 assertions, 5,947 s | 70 pass, 0 fail, 353 assertions, 6,360 s | Đạt | `phpunit --filter Security` |
| FeedbackAndCertificateTest | 26 pass, 0 fail, 85 assertions, 5,353 s | 26 pass, 0 fail, 85 assertions, 19,232 s | Đạt | `phpunit --filter FeedbackAndCertificateTest` |
| Lọc log và hồi quy thu hồi phiên | — | 7 pass, 0 fail, 62 assertions, 5,053 s | Đạt | `SensitiveDataRedactionTest\|test_single_session_middleware` |
| Pint | 261 tệp | 274 tệp | Đạt | `vendor/bin/pint --test` |
| Composer và config cache | Composer đạt | Cả hai đạt | Đạt | `composer validate --no-check-publish` và `php artisan config:cache` |
| Frontend Vitest | 84 pass, 0 fail, 22 tệp, 2,95 s | 88 pass, 0 fail, 23 tệp, 3,33 s | Đạt | `npm test` |
| Frontend lint | Đạt | Đạt | Đạt | `npm run lint` |
| Frontend build API | Đạt, 3,51 s | Đạt, Vite 5,28 s | Đạt | `VITE_APP_MODE=api VITE_API_URL='' VITE_SHOW_DEMO_LOGIN=false npm run build` |
| Kiểm tra bundle API và demo | Fixture cũ còn trong API build | 1 pass, 0 fail, 15,20 s | Đạt | `npm run test:bundle` |
| Gitleaks v8.30.1 | 10 phát hiện lịch sử đã phân loại | 0 phát hiện trong phần thay đổi staged, bộ test tổng hợp đạt | Đạt cục bộ | `gitleaks git --staged --redact=100` và fixture CI |

Các lượt lọc PHPUnit là tập con của suite toàn bộ. Node 22 theo CI có cảnh báo engine về một dependency. Lint, Vitest và build hoàn thành. Số liệu ở đây đo trên QA cục bộ. GitHub Actions và deployment là các mốc riêng.

## Phân định đóng góp

| Work Package | Feature | Existing Team Code | My Contribution | Changed Files | Commit SHA | Verification |
|---|---|---|---|---|---|---|
| SEC-SECRETS-01 | Bí mật và build API | Laravel config, HMAC, UI quản trị, mock | Kiểm tra khóa, ignore, scanner, tách API/demo, bỏ mật khẩu mặc định | `CryptoService.php`, `.gitignore`, scanner scripts, workflow và nhóm file frontend | `680ee0142572b60280643cd3b52c8ff0fa60648e` | PHPUnit, Vitest, build và Gitleaks |
| SEC-SECRETS-02 | Lỗi an toàn | Exception handler, mã nghiệp vụ Laravel | Fallback an toàn, xử lý 5xx trực tiếp, giữ status và các header cần thiết | `bootstrap/app.php`, `ApiResponseSecurity.php`, `SafeErrorHandlingTest.php` | `680ee0142572b60280643cd3b52c8ff0fa60648e` | SafeErrorHandlingTest |
| SEC-SECRETS-03 | Redaction | Monolog, Laravel logging, job và service | Processor, emergency fallback, giảm dữ liệu exception, kiểm tra output thật | `app/Logging/`, `config/logging.php`, job/service và test formatter | `680ee0142572b60280643cd3b52c8ff0fa60648e` | SensitiveDataRedactionTest |
| SEC-SECRETS-04 | Security audit | Auth, step-up, thu hồi phiên và business audit | Kênh kỹ thuật riêng, sự kiện có schema và trace, bảo toàn kết quả auth khi sink lỗi | `SecurityAuditLog.php`, `SecurityEvent.php`, auth/admin controller, middleware và audit tests | `680ee0142572b60280643cd3b52c8ff0fa60648e` | SecurityAuditLoggingTest |
| SEC-SECRETS-05 | UUID truy vết | BusinessException và OpenAPI đã có request ID | Gắn UUID phía server và dọn context | `AssignRequestId.php`, `BusinessException.php`, `config/cors.php`, OpenAPI và trace tests | `680ee0142572b60280643cd3b52c8ff0fa60648e` | RequestTraceabilityTest |

Commit triển khai ở trên chứa danh sách tệp thay đổi đầy đủ. Bản đặc tả và kế hoạch nằm tại `docs/superpowers/`. Báo cáo kỹ thuật và báo cáo tiếng Việt là đóng góp tài liệu ở commit riêng theo sau commit triển khai. Các PR #55, #56, #57 và chức năng gốc không được tính là đóng góp mới.

## Kết luận

Năm nhóm biện pháp đã có mã nguồn và kiểm thử trên baseline QA cô lập. Phần xác minh cấu hình Botkeep, chính sách log production, các tài khoản demo đang hoạt động và quy trình tách khóa vẫn cần chủ môi trường xác nhận.
