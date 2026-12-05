<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="UTF-8">
    <title>Chứng nhận tham gia sự kiện</title>
    <style>
        @page { margin: 32pt; }
        body { font-family: 'DejaVu Sans', sans-serif; color: #182647; font-size: 10pt; line-height: 1.25; }
        .certificate { border: 2pt solid #334c8a; padding: 16pt; text-align: center; }
        h1 { font-size: 20pt; margin: 18pt 0 14pt; }
        h2 { font-size: 16pt; overflow-wrap: break-word; }
        .name { font-size: 18pt; font-weight: bold; overflow-wrap: break-word; }
        .qr { width: 136pt; height: 136pt; margin: 14pt auto; }
        .url { font-size: 7pt; overflow-wrap: break-word; }
        .note { font-size: 9pt; color: #46516a; }
    </style>
</head>
<body>
<div class="certificate">
    <p>CAMPUS EVENT HUB</p>
    <h1>GIẤY CHỨNG NHẬN<br>THAM GIA SỰ KIỆN</h1>
    <p>Chứng nhận sinh viên</p>
    <div class="name">{{ $student->ho_ten }}</div>
    <p>MSSV: {{ $student->mssv }}</p>
    <p>Đã tham gia sự kiện</p>
    <h2>{{ $event->ten_su_kien }}</h2>
    <p>Đơn vị tổ chức: {{ $event->donViToChuc?->ten_don_vi ?? 'Chưa có dữ liệu' }}</p>
    <p>Tỷ lệ tham dự: {{ $result['ty_le_tham_du_pct'] === null ? 'Chưa có dữ liệu' : number_format($result['ty_le_tham_du_pct'], 0, ',', '.') . '%' }}</p>
    <p>Tỷ lệ hưởng ĐRL: {{ number_format($creditRate, 0) }}% · Điểm thực nhận CEH: {{ $result['diem_cong_thuc_nhan'] === null ? 'Chưa có dữ liệu' : number_format($result['diem_cong_thuc_nhan'], 2, ',', '.') }}</p>
    <p>Ngày cấp: {{ $certificate->ngay_cap?->timezone('Asia/Ho_Chi_Minh')->format('d/m/Y') ?? 'Chưa có dữ liệu' }}</p>
    <img class="qr" src="{{ $qrDataUri }}" alt="Mã QR tra cứu chứng nhận">
    <p class="url">{{ $verifyUrl }}</p>
    <p class="note">Quét mã QR để tra cứu tình trạng chứng nhận tại CEH.<br>Kết quả hoạt động CEH; điểm rèn luyện học kỳ theo quy trình của nhà trường.</p>
</div>
</body>
</html>
