<?php

namespace App\Services;

use App\Exceptions\BusinessException;
use App\Models\NhatKyKiemDuyet;
use App\Models\PhienKiosk;
use App\Models\SuKien;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

class AttendanceGateService
{
    public function reconcile(SuKien $event, ?Carbon $at = null): SuKien
    {
        return DB::transaction(function () use ($event, $at): SuKien {
            $event = SuKien::lockForUpdate()->findOrFail($event->getKey());
            $at ??= now();
            $live = in_array($event->trang_thai, ['PUBLISHED', 'HAPPENING'], true);

            if ($live && $at->gte($event->thoi_gian_ket_thuc->copy()->addMinutes(15))) {
                $event->update(['trang_thai' => 'COMPLETED', 'cong_check_in_mo' => false, 'cong_check_out_mo' => false]);
                $this->revokeSessions($event, $at);
            } elseif (! $live) {
                if ($event->cong_check_in_mo || $event->cong_check_out_mo) {
                    $event->update(['cong_check_in_mo' => false, 'cong_check_out_mo' => false]);
                }
                $this->revokeSessions($event, $at);
            } elseif ($at->gte($event->thoi_gian_ket_thuc)
                && ! $event->cong_check_out_mo
                && $event->thoi_gian_ket_thuc_thuc_te === null
                && ! $event->da_dong_cong_thu_cong) {
                $event->update(['cong_check_in_mo' => false, 'cong_check_out_mo' => true, 'thoi_gian_ket_thuc_thuc_te' => $event->thoi_gian_ket_thuc]);
                NhatKyKiemDuyet::create([
                    'ma_su_kien' => $event->getKey(), 'nguoi_thuc_hien' => null,
                    'hanh_dong' => 'AUTO_OPEN_CHECKOUT', 'trang_thai_truoc' => $event->trang_thai,
                    'trang_thai_sau' => $event->trang_thai,
                    'ly_do' => 'Hệ thống tự động mở cổng Check-out khi đến giờ kết thúc kế hoạch.',
                ]);
            }

            if ($event->cong_check_in_mo && $this->hasCheckoutStarted($event)) {
                $event->update(['cong_check_in_mo' => false]);
            }

            return $event;
        }, 3);
    }

    public function hasCheckoutStarted(SuKien $event): bool
    {
        return $event->cong_check_out_mo || $event->thoi_gian_ket_thuc_thuc_te !== null;
    }

    public function revokeSessions(SuKien $event, ?Carbon $at = null): void
    {
        PhienKiosk::where('ma_su_kien', $event->getKey())->where('da_thu_hoi', false)
            ->update(['da_thu_hoi' => true, 'thoi_gian_thu_hoi' => $at ?? now()]);
    }

    public function assertOperable(SuKien $event): void
    {
        if (! in_array($event->trang_thai, ['PUBLISHED', 'HAPPENING'], true)
            || now()->gte($event->thoi_gian_ket_thuc->copy()->addMinutes(15))) {
            throw new BusinessException('INVALID_STATE_TRANSITION', 'Sự kiện không còn trong thời gian được phép điểm danh.', null, 409);
        }
    }

    public function assertAccepting(SuKien $event, bool $checkOut): void
    {
        if (! in_array($event->trang_thai, ['PUBLISHED', 'HAPPENING'], true)
            || now()->gte($event->thoi_gian_ket_thuc->copy()->addMinutes(15))
            || (! $checkOut && now()->lt($event->thoi_gian_bat_dau->copy()->subMinutes(30)))
            || (! $checkOut && $this->hasCheckoutStarted($event))
            || ! ($checkOut ? $event->cong_check_out_mo : $event->cong_check_in_mo)) {
            throw new BusinessException('GATE_CLOSED', $checkOut ? 'Cổng Check-out đang đóng.' : 'Cổng Check-in đang đóng.', null, 409);
        }
    }
}
