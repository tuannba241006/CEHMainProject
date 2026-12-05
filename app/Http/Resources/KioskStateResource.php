<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class KioskStateResource extends JsonResource
{
    /**
     * Transform the resource into an array.
     *
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $now = now();
        $start = $this->thoi_gian_bat_dau;
        $end = $this->thoi_gian_ket_thuc;
        $checkinAt = $start->copy()->subMinutes(30);
        $checkoutAt = $end->copy()->subMinutes(25);
        $expiry = $end->copy()->addMinutes(15);
        $expired = $now->gte($expiry);
        $live = in_array($this->trang_thai, ['PUBLISHED', 'HAPPENING'], true) && ! $expired;
        $early = $now->gte($checkoutAt) && $now->lt($end);
        $checkoutStarted = $this->cong_check_out_mo || $this->thoi_gian_ket_thuc_thuc_te !== null;
        $unavailable = $expired ? 'Đã hết thời gian điểm danh.' : 'Sự kiện chưa được công bố hoặc đã kết thúc/hủy.';
        $next = collect([$checkinAt, $checkoutAt, $end, $expiry])->filter(fn ($time) => $time->gt($now))->sortBy(fn ($time) => $time->timestamp)->first();

        return [
            'ma_su_kien' => (int) $this->ma_su_kien,
            'ten_su_kien' => $this->ten_su_kien,
            'ten_phong' => $this->phongHoiTruong?->ten_phong,
            'trang_thai' => $this->trang_thai,
            'thoi_gian_bat_dau' => $start->toIso8601String(),
            'thoi_gian_ket_thuc' => $end->toIso8601String(),
            'thoi_gian_ket_thuc_thuc_te' => $this->thoi_gian_ket_thuc_thuc_te?->toIso8601String(),
            'thoi_gian_mo_cong_check_in' => $this->thoi_gian_mo_cong_check_in?->toIso8601String(),
            'thoi_gian_het_han_diem_danh' => $expiry->toIso8601String(),
            'cong_check_in_mo' => (bool) $this->cong_check_in_mo,
            'cong_check_out_mo' => (bool) $this->cong_check_out_mo,
            'da_dong_cong_thu_cong' => (bool) $this->da_dong_cong_thu_cong,
            'next_transition_at' => $live ? $next?->toIso8601String() : null,
            'allowed_actions' => [
                'start_session' => $live,
                'close_gates' => $live && ! $this->da_dong_cong_thu_cong,
                'check_in' => [
                    'allowed' => $live && ! $checkoutStarted && $now->gte($checkinAt) && ! $this->cong_check_in_mo,
                    'available_at' => $checkinAt->toIso8601String(),
                    'reason' => ! $live ? $unavailable : ($checkoutStarted ? 'Check-in đã kết thúc vì sự kiện đã chuyển sang Check-out.' : ($now->lt($checkinAt) ? 'Chưa đến giờ mở Check-in.' : ($this->cong_check_in_mo ? 'Cổng Check-in đang mở.' : null))),
                ],
                'check_out' => [
                    'allowed' => $live && $now->gte($checkoutAt) && ! $this->cong_check_out_mo,
                    'confirmation_required' => $early && ! $this->cong_check_out_mo,
                    'available_at' => $checkoutAt->toIso8601String(),
                    'reason' => ! $live ? $unavailable : ($now->lt($checkoutAt) ? 'Chỉ được mở Check-out trong 25 phút cuối.' : ($this->cong_check_out_mo ? 'Cổng Check-out đang mở.' : null)),
                ],
            ],
        ];
    }
}
