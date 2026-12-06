<?php

namespace Database\Seeders;

use App\Models\DangKy;
use App\Models\NhatKyKiemDuyet;
use App\Models\SuKien;
use App\Models\User;
use App\Services\AttendanceGateService;
use App\Services\CryptoService;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class KioskUatSeeder extends Seeder
{
    public function run(): void
    {
        if (! app()->environment(['local', 'testing'])) {
            throw new \RuntimeException('Kiosk UAT fixtures are only available in local/testing.');
        }
        $rows = DB::transaction(function (): array {
            $template = SuKien::findOrFail(308);
            $host = User::where('email', 'clb.webdev@uit.edu.vn')->firstOrFail();
            $student = User::where('email', '21520001@gm.uit.edu.vn')->firstOrFail();
            $rows = [];
            $cases = [
                'CHECKIN' => [now()->subMinutes(10), now()->addMinutes(90)],
                'EARLY' => [now()->subHours(2), now()->addMinutes(20)],
                'FALLBACK' => [now()->subHours(2), now()->subMinute()],
                'EXPIRED' => [now()->subHours(3), now()->subMinutes(16)],
                'FUTURE' => [now()->addDay()->setTime(8, 0), now()->addDay()->setTime(11, 30)],
            ];
            foreach ($cases as $key => [$start, $end]) {
                $name = 'UAT-KIOSK: '.$key;
                $event = SuKien::where('ten_su_kien', $name)->first() ?? $template->replicate();
                $event->fill([
                    'ten_su_kien' => $name, 'ma_don_vi_to_chuc' => $host->ma_don_vi_to_chuc,
                    'ngay_cong_bo' => $start->copy()->subDay(), 'thoi_gian_bat_dau' => $start,
                    'thoi_gian_ket_thuc' => $end, 'thoi_gian_ket_thuc_thuc_te' => null,
                    'trang_thai' => 'PUBLISHED', 'cong_check_in_mo' => false,
                    'cong_check_out_mo' => $key === 'EXPIRED', 'thoi_gian_mo_cong_check_in' => null,
                    'da_dong_cong_thu_cong' => false, 'da_chot_drl' => false, 'thoi_gian_chot_drl' => null,
                    'khong_gioi_han_slot' => false, 'so_luong_toi_da' => 120, 'so_ve_con_lai' => 119, 'so_slot_dong_bang' => 0,
                ])->save();
                app(AttendanceGateService::class)->revokeSessions($event);
                NhatKyKiemDuyet::where('ma_su_kien', $event->getKey())->delete();
                $uuid = (string) Str::uuid();
                DangKy::updateOrCreate(['ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $student->getKey()], [
                    'ma_ve_uuid' => $uuid, 'chu_ky_hmac' => app(CryptoService::class)->signTicket($uuid, $student->getKey(), $event->getKey()),
                    'trang_thai' => 'DaDangKy', 'da_check_in' => false, 'da_check_out' => false,
                    'thoi_gian_dang_ky' => now(), 'thoi_gian_check_in' => null, 'thoi_gian_check_out' => null,
                    'ma_thiet_bi_check_in' => null, 'ma_thiet_bi_check_out' => null,
                    'nghi_van_gian_lan' => false, 'vi_pham_no_show' => false, 'ti_le_drl' => 0,
                ]);
                $rows[] = [$key, $event->getKey(), $start->toDateTimeString(), $end->toDateTimeString()];
            }

            return $rows;
        });
        $this->command->table(['Scenario', 'Event ID', 'Start', 'End'], $rows);
    }
}
