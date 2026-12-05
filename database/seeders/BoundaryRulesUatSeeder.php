<?php

namespace Database\Seeders;

use App\Models\DangKy;
use App\Models\DanhGiaFeedback;
use App\Models\HangDoiWaitlist;
use App\Models\NhatKyKiemDuyet;
use App\Models\SuKien;
use App\Models\User;
use App\Services\CryptoService;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class BoundaryRulesUatSeeder extends Seeder
{
    public function run(): void
    {
        if (! app()->environment(['local', 'testing'])) {
            throw new \RuntimeException('Local UAT only.');
        }
        $host = User::where('email', 'clb.webdev@uit.edu.vn')->firstOrFail();
        $student = User::where('email', '21520001@gm.uit.edu.vn')->firstOrFail();
        $template = SuKien::findOrFail(308);
        $rows = DB::transaction(function () use ($host, $student, $template) {
            $rows = [];
            foreach (['REG_CLOSED', 'OFFER_ACTIVE', 'OFFER_EXPIRED', 'GRACE_PENDING', 'READY', 'LOCKED_LEGACY'] as $case) {
                $name = 'UAT-BOUNDARY: '.$case;
                $event = SuKien::where('ten_su_kien', $name)->first() ?? $template->replicate();
                $past = in_array($case, ['GRACE_PENDING', 'READY', 'LOCKED_LEGACY'], true);
                $start = $past ? now()->subHours(74) : ($case === 'REG_CLOSED' ? now()->addHours(2)->subMinutes(2) : now()->addHours(3));
                $event->fill([
                    'ten_su_kien' => $name, 'ma_don_vi_to_chuc' => $host->ma_don_vi_to_chuc,
                    'ngay_cong_bo' => $start->copy()->subDays(3), 'thoi_gian_bat_dau' => $start,
                    'thoi_gian_ket_thuc' => $start->copy()->addHours(2),
                    'thoi_gian_ket_thuc_thuc_te' => null, 'trang_thai' => $past ? 'COMPLETED' : 'PUBLISHED',
                    'cong_check_in_mo' => false, 'cong_check_out_mo' => false,
                    'thoi_gian_mo_cong_check_in' => null, 'da_dong_cong_thu_cong' => false,
                    'da_chot_drl' => $case === 'LOCKED_LEGACY', 'thoi_gian_chot_drl' => $case === 'LOCKED_LEGACY' ? now() : null,
                    'khong_gioi_han_slot' => false, 'so_luong_toi_da' => 1,
                    'so_ve_con_lai' => $case === 'REG_CLOSED' ? 1 : 0, 'so_slot_dong_bang' => 0,
                    'dieu_khoan_drl' => 'Dieu3', 'diem_drl_du_kien' => 5,
                ])->save();
                DanhGiaFeedback::where('ma_su_kien', $event->getKey())->delete();
                DangKy::where('ma_su_kien', $event->getKey())->delete();
                HangDoiWaitlist::where('ma_su_kien', $event->getKey())->delete();
                NhatKyKiemDuyet::where('ma_su_kien', $event->getKey())->delete();
                $ticket = null;
                if ($past) {
                    $uuid = (string) Str::uuid();
                    $ticket = DangKy::create([
                        'ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $student->getKey(),
                        'ma_ve_uuid' => $uuid, 'chu_ky_hmac' => app(CryptoService::class)->signTicket($uuid, $student->getKey(), $event->getKey()),
                        'trang_thai' => 'DaCheckOut', 'da_check_in' => true, 'da_check_out' => true,
                        'thoi_gian_check_in' => $start, 'thoi_gian_check_out' => $event->thoi_gian_ket_thuc,
                        'tham_gia_tron_ven' => true, 'ti_le_drl' => 1,
                        'han_an_han_feedback' => $case === 'READY' ? null : now()->addDay(),
                    ]);
                }
                $entry = null;
                if (str_starts_with($case, 'OFFER_')) {
                    $entry = HangDoiWaitlist::create([
                        'ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $student->getKey(), 'so_thu_tu' => 1,
                        'trang_thai' => 'OFFERED', 'thoi_gian_dang_ky' => now()->subHour(),
                        'han_chot_xac_nhan' => $case === 'OFFER_ACTIVE' ? now()->addMinutes(10) : now()->subMinute(),
                    ]);
                }
                $rows[] = [$case, $event->getKey(), $ticket?->getKey(), $entry?->getKey()];
            }

            return $rows;
        });
        $this->command->table(['Case', 'Event', 'Ticket', 'Waitlist'], $rows);
    }
}
