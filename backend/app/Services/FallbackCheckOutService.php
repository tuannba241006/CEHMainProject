<?php

namespace App\Services;

use App\Models\SuKien;
use Carbon\Carbon;

class FallbackCheckOutService
{
    public function __construct(protected AttendanceGateService $gates) {}

    public function run(?Carbon $at = null): int
    {
        $at ??= now();
        $opened = 0;
        SuKien::whereIn('trang_thai', ['PUBLISHED', 'HAPPENING'])
            ->where('cong_check_out_mo', false)
            ->whereNull('thoi_gian_ket_thuc_thuc_te')
            ->where('da_dong_cong_thu_cong', false)
            ->where('thoi_gian_ket_thuc', '<=', $at)
            ->where('thoi_gian_ket_thuc', '>', $at->copy()->subMinutes(15))
            ->orderBy('ma_su_kien')
            ->chunkById(100, function ($events) use (&$opened, $at): void {
                foreach ($events as $event) {
                    $event = $this->gates->reconcile($event, $at);
                    $opened += (int) $event->cong_check_out_mo;
                }
            }, 'ma_su_kien');

        return $opened;
    }
}
