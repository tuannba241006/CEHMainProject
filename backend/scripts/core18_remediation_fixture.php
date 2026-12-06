<?php

use App\Models\DonViToChuc;
use App\Models\User;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;

require __DIR__.'/../vendor/autoload.php';
$app = require __DIR__.'/../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
set_exception_handler(static function (Throwable $error): void {
    fwrite(STDERR, 'Remediation fixture stopped: '.get_class($error).' at line '.$error->getLine().PHP_EOL);
    exit(1);
});
$key = $argv[1] ?? '';
if (! preg_match('/^fix-[a-z0-9-]{1,26}$/', $key) || ! app()->environment('local')
    || DB::selectOne('SELECT DATABASE() AS name')->name !== 'ceh'
    || config('mail.mailers.smtp.host') !== 'mailpit') {
    throw new RuntimeException('Only owned fix-* fixture on local ceh/Mailpit is allowed.');
}
$file = storage_path('app/ceh-demo-'.$key.'.json');
$m = json_decode(file_get_contents($file), true, flags: JSON_THROW_ON_ERROR);
if (isset($m['custom_units'])) {
    echo json_encode($m, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    exit;
}
foreach (['host', 'faculty'] as $role) {
    if (User::findOrFail($m['owners'][$role]['id'])->email !== 'demo.'.$key.'.'.$role.'@example.test') {
        throw new RuntimeException('Fixture owner mismatch.');
    }
}
$m = DB::transaction(function () use ($m, $key): array {
    $faculty = DonViToChuc::create(['ten_don_vi' => 'Khoa FIX '.$key, 'ma_dinh_danh' => 'FIX-F-'.$key, 'loai_don_vi' => 'Khoa', 'hoat_dong' => true]);
    $host = DonViToChuc::create(['ten_don_vi' => 'CLB FIX '.$key, 'ma_dinh_danh' => 'FIX-H-'.$key, 'loai_don_vi' => 'CLB', 'ma_don_vi_cha' => $faculty->getKey(), 'hoat_dong' => true]);
    $wrong = DonViToChuc::create(['ten_don_vi' => 'Khoa khác FIX '.$key, 'ma_dinh_danh' => 'FIX-W-'.$key, 'loai_don_vi' => 'Khoa', 'hoat_dong' => true]);
    User::findOrFail($m['owners']['faculty']['id'])->update(['ma_don_vi_to_chuc' => $faculty->getKey()]);
    User::findOrFail($m['owners']['host']['id'])->update(['ma_don_vi_to_chuc' => $host->getKey()]);
    $actor = User::findOrFail($m['owners']['faculty']['id'])->replicate();
    $actor->email = 'demo.'.$key.'.wrongfaculty@example.test';
    $actor->ma_don_vi_to_chuc = $wrong->getKey();
    $actor->save();
    $m['owners']['wrongfaculty'] = ['id' => $actor->getKey(), 'email' => $actor->email, 'role' => 'ToChuc'];
    $m['custom_units'] = ['faculty' => $faculty->getKey(), 'host' => $host->getKey(), 'wrongfaculty' => $wrong->getKey()];
    DB::table('su_kien')->whereIn('ma_su_kien', array_values($m['events']))->where('ten_su_kien', 'like', 'CEH-DEMO-'.$key.'%')->update(['ma_don_vi_to_chuc' => $host->getKey()]);

    return $m;
});
file_put_contents($file, json_encode($m, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
echo json_encode($m, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
