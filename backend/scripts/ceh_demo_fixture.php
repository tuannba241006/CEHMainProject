<?php

use App\Models\DangKy;
use App\Models\SuKien;
use App\Models\User;
use App\Services\CryptoService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

require __DIR__.'/../vendor/autoload.php';
$app = require __DIR__.'/../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
set_exception_handler(static function (Throwable $error): void {
    // Never print a failed insert containing a password hash or other fixture secrets.
    fwrite(STDERR, 'Demo fixture failed: '.get_class($error).' ['.$error->getCode().'] at '.basename($error->getFile()).':'.$error->getLine().PHP_EOL);
    exit(1);
});

// Intentionally local only. Never run this helper as a production CD hook.
if (! app()->environment('local') || DB::connection()->getDatabaseName() !== 'ceh'
    || DB::selectOne('SELECT DATABASE() AS name')->name !== 'ceh'
    || config('database.connections.mysql.host') !== 'db'
    || config('mail.default') !== 'smtp' || config('mail.mailers.smtp.host') !== 'mailpit') {
    throw new RuntimeException('Only local ceh/db with Mailpit is authorized by this helper.');
}
$mode = $argv[1] ?? 'inspect';
$key = $argv[2] ?? 'rehearsal-20261205';
if (! preg_match('/^[a-z0-9][a-z0-9-]{0,31}$/', $key)) {
    throw new RuntimeException('Use an explicit short alphanumeric rehearsal key.');
}
$prefix = 'CEH-DEMO-'.$key;
$manifestPath = storage_path('app/ceh-demo-'.$key.'.json');
$sources = [
    'admin' => User::where('email', 'admin@uit.edu.vn')->firstOrFail(),
    'faculty' => User::where('email', 'canbo.httt@uit.edu.vn')->firstOrFail(),
    'host' => User::where('email', 'clb.webdev@uit.edu.vn')->firstOrFail(),
    'student' => User::where('email', '21520001@gm.uit.edu.vn')->firstOrFail(),
];

function demoSnapshot(array $manifest): array
{
    $ids = array_values($manifest['events'] ?? []);
    $ticketIds = DB::table('dang_ky')->whereIn('ma_su_kien', $ids)->pluck('ma_dang_ky');
    $out = ['database' => 'ceh', 'server_time' => now()->toIso8601String(), 'manifest' => $manifest];
    foreach (['su_kien', 'dang_ky', 'dat_phong', 'su_kien_dong_to_chuc', 'danh_gia_feedback', 'nhan_vien_check_in', 'nhat_ky_kiem_duyet', 'v_danh_sach_drl'] as $table) {
        $out[$table] = DB::table($table)->whereIn('ma_su_kien', $ids)->get()->map(function ($row) {
            foreach (array_keys((array) $row) as $field) {
                if (preg_match('/hmac|token|secret|thiet_bi/i', $field)) {
                    unset($row->$field);
                }
            }

            return $row;
        });
    }
    $out['chung_nhan'] = DB::table('chung_nhan')->whereIn('ma_dang_ky', $ticketIds)->get();
    $out['nhat_ky_diem_danh'] = DB::table('nhat_ky_diem_danh')->whereIn('ma_dang_ky', $ticketIds)->get();

    return $out;
}
if ($mode === 'inspect') {
    echo json_encode(['database' => 'ceh', 'server_time' => now()->toIso8601String(), 'mail' => 'smtp/mailpit',
        'existing' => file_exists($manifestPath), 'sources' => array_map(fn ($u) => ['id' => $u->getKey(), 'unit' => $u->ma_don_vi_to_chuc, 'faculty' => $u->khoa], $sources)], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    exit;
}
if ($mode === 'snapshot') {
    if (! file_exists($manifestPath)) {
        throw new RuntimeException('Prepare the explicit rehearsal key first.');
    }
    echo json_encode(demoSnapshot(json_decode(file_get_contents($manifestPath), true, flags: JSON_THROW_ON_ERROR)), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    exit;
}
if ($mode !== 'prepare') {
    throw new RuntimeException('Supported: inspect, prepare, snapshot. No reset or production mode.');
}
if (file_exists($manifestPath)) {
    // Resume the same rehearsal; never reset an already exercised business state.
    $existing = json_decode(file_get_contents($manifestPath), true, flags: JSON_THROW_ON_ERROR);
    foreach ($existing['events'] as $id) {
        if (! SuKien::whereKey($id)->where('ten_su_kien', 'like', $prefix.'%')->exists()) {
            throw new RuntimeException('Saved manifest no longer matches its owned events. Inspect before reusing.');
        }
    }
    foreach ($existing['owners'] as $owner) {
        if (! User::whereKey($owner['id'])->where('email', $owner['email'])->exists()) {
            throw new RuntimeException('Saved manifest no longer matches its owners.');
        }
    }
    echo file_get_contents($manifestPath);
    exit;
}
if (DB::table('su_kien')->where('ten_su_kien', 'like', $prefix.'%')->exists()
    || DB::table('tai_khoan')->where('email', 'like', 'demo.'.$key.'.%')->exists()) {
    throw new RuntimeException('Partial fixture detected; inspect it, do not create a duplicate.');
}
$baseline = ['database' => 'ceh', 'server_time' => now()->toIso8601String(), 'prefix' => $prefix, 'prefix_events' => [], 'prefix_users' => []];
file_put_contents(storage_path('app/ceh-demo-'.$key.'-before.json'), json_encode($baseline, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
$manifest = DB::transaction(function () use ($sources, $key, $prefix): array {
    $m = ['key' => $key, 'prefix' => $prefix, 'database' => 'ceh', 'prepared_at' => now()->toIso8601String(),
        'purpose' => 'Three separate timelines for a five-minute business demonstration; seeded attendance is a precondition, not a live check-in result.',
        'owners' => [], 'events' => [], 'tickets' => []];
    $baseMssv = 29950000 + (crc32($key) % 900) * 10;
    $roles = ['admin', 'faculty', 'host', 'student', 'staff', 'student2', 'student3', 'student4', 'student5'];
    foreach ($roles as $index => $role) {
        $student = $role === 'staff' || str_starts_with($role, 'student');
        $source = $sources[$student ? 'student' : $role];
        $mssv = $student ? (string) ($baseMssv + $index) : null;
        if ($mssv && User::where('mssv', $mssv)->exists()) {
            throw new RuntimeException('MSSV allocation collision; choose another explicit rehearsal key.');
        }
        $displayNames = ['admin' => 'Quản trị Demo', 'faculty' => 'Cán bộ Khoa Demo', 'host' => 'Ban tổ chức Demo',
            'student' => 'Nguyễn Minh An', 'staff' => 'Nhân viên soát vé Demo', 'student2' => 'Trần Hoài Bình',
            'student3' => 'Lê Mai Anh', 'student4' => 'Phạm Quang Minh', 'student5' => 'Võ Gia Hân'];
        $u = User::create(['email' => 'demo.'.$key.'.'.$role.'@example.test', 'mssv' => $mssv,
            'ho_ten' => $displayNames[$role],
            'mat_khau' => $source->mat_khau, 'loai_tai_khoan' => $source->loai_tai_khoan,
            'ma_don_vi_to_chuc' => $student ? null : $source->ma_don_vi_to_chuc,
            'ma_khoa' => $source->ma_khoa, 'khoa' => $source->khoa, 'lop_sinh_hoat' => $source->lop_sinh_hoat,
            'dong_y_nghi_dinh_13' => true, 'thoi_gian_dong_y_nd13' => now(), 'buoc_doi_mat_khau' => false, 'hoat_dong' => true]);
        $m['owners'][$role] = ['id' => $u->getKey(), 'email' => $u->email, 'mssv' => $mssv,
            'role' => $u->loai_tai_khoan, 'credential_source' => $source->email];
    }
    $m['room'] = DB::table('phong_hoi_truong')->insertGetId(['ten_phong' => $prefix.' — Hội trường thực hành', 'co_so' => 'CoSo1', 'suc_chua_toi_da' => 100, 'trang_thai' => 'KhaDung']);
    $template = SuKien::where('ten_su_kien', 'CORE18N-20261205 BOOK')->firstOrFail();
    foreach (['MANAGEMENT', 'OPS', 'POST'] as $kind) {
        $start = match ($kind) {
            'OPS' => now()->subMinutes(10), 'POST' => now()->subHours(51), default => now()->addDays(3)->startOfHour()
        };
        $end = match ($kind) {
            'OPS' => now()->addMinutes(20), 'POST' => now()->subHours(49), default => $start->copy()->addHours(2)
        };
        $event = $template->replicate();
        $event->fill(['ten_su_kien' => $prefix.' | '.match ($kind) {
            'MANAGEMENT' => 'Ngày hội công nghệ', 'OPS' => 'Thực hành điểm danh', default => 'Kết quả sau sự kiện'
        },
            'mo_ta' => 'Chương trình thực hành tổ chức sự kiện, điểm danh và ghi nhận kết quả tham gia.',
            'ma_don_vi_to_chuc' => $sources['host']->ma_don_vi_to_chuc, 'ma_phong' => $m['room'],
            'ngay_cong_bo' => now()->subMinute(), 'thoi_gian_bat_dau' => $start, 'thoi_gian_ket_thuc' => $end,
            'thoi_gian_ket_thuc_thuc_te' => null, 'trang_thai' => match ($kind) {
                'OPS' => 'HAPPENING', 'POST' => 'COMPLETED', default => 'DRAFT'
            },
            'khong_gioi_han_slot' => false, 'so_luong_toi_da' => 10, 'so_ve_con_lai' => $kind === 'POST' ? 5 : ($kind === 'OPS' ? 9 : 10),
            'so_slot_dong_bang' => 0, 'thoi_diem_het_ve' => null, 'cong_check_in_mo' => false, 'cong_check_out_mo' => false,
            'thoi_gian_mo_cong_check_in' => null, 'da_dong_cong_thu_cong' => false, 'da_chot_drl' => false, 'thoi_gian_chot_drl' => null,
            'dieu_khoan_drl' => 'Dieu3', 'diem_drl_du_kien' => 5])->save();
        $m['events'][$kind] = $event->getKey();
        if ($kind !== 'MANAGEMENT') {
            DB::table('dat_phong')->insert(['ma_su_kien' => $event->getKey(), 'ma_phong' => $m['room'], 'thoi_gian_bat_dau' => $start, 'thoi_gian_ket_thuc' => $end, 'trang_thai' => 'CONFIRMED']);
            foreach ($kind === 'POST' ? ['student', 'student2', 'student3', 'student4', 'student5'] : ['student'] as $role) {
                $uuid = (string) Str::uuid();
                $past = $kind === 'POST';
                $submitted = $past && $role !== 'student';
                $ticket = DangKy::create(['ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $m['owners'][$role]['id'], 'ma_ve_uuid' => $uuid,
                    'chu_ky_hmac' => app(CryptoService::class)->signTicket($uuid, $m['owners'][$role]['id'], $event->getKey()),
                    'trang_thai' => $past ? 'DaCheckOut' : 'DaDangKy', 'thoi_gian_dang_ky' => $start->copy()->subDay(),
                    'da_check_in' => $past, 'da_check_out' => $past, 'thoi_gian_check_in' => $past ? $start : null, 'thoi_gian_check_out' => $past ? $end : null,
                    'tham_gia_tron_ven' => $past, 'ti_le_drl' => $past ? 1 : 0, 'da_feedback' => $submitted, 'du_dieu_kien_drl' => $submitted,
                    'han_an_han_feedback' => $past && ! $submitted ? now()->addDay() : null]);
                $m['tickets'][$kind.'_'.$role] = $ticket->getKey();
                if ($submitted) {
                    DB::table('danh_gia_feedback')->insert(['ma_su_kien' => $event->getKey(), 'ma_dang_ky' => $ticket->getKey(), 'diem_noi_dung' => 4, 'diem_dien_gia' => 4, 'diem_to_chuc' => 5, 'y_kien_dong_gop' => 'Nội dung hữu ích và tổ chức rõ ràng.', 'thoi_gian_gui' => $end->copy()->addHour()]);
                }
            }
        }
    }
    $m['ops_recommended_before'] = now()->addMinutes(15)->toIso8601String();
    $m['seeded_preconditions'] = ['OPS' => 'One registered ticket; no check-in/out or Staff assignment yet.', 'POST' => 'Five attended tickets; four historical feedback entries; one pending feedback with active grace. No certificate or DRL lock seeded.'];

    return $m;
});
file_put_contents($manifestPath, json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
echo json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
