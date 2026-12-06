<?php

namespace App\Http\Resources;

use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class DrlRecordResource extends JsonResource
{
    /**
     * Transform the resource into an array matching OpenAPI DrlRecord schema.
     *
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'ma_dang_ky' => isset($this->ma_dang_ky) ? (int) $this->ma_dang_ky : null,
            'ty_le_tham_du_pct' => $this->ty_le_tham_du_pct === null ? null : (float) $this->ty_le_tham_du_pct,
            'ti_le_drl' => $this->ti_le_drl === null ? null : (float) $this->ti_le_drl,
            'co_the_nhan_chung_nhan' => (bool) $this->co_the_nhan_chung_nhan,
            'da_chot_drl' => (bool) $this->da_chot_drl,
            'stt' => (int) $this->stt,
            'mssv' => (string) $this->mssv,
            'ho_ten' => (string) $this->ho_ten,
            'lop_sinh_hoat' => $this->lop_sinh_hoat ? (string) $this->lop_sinh_hoat : null,
            'khoa' => $this->khoa ? (string) $this->khoa : null,
            'ten_su_kien' => (string) $this->ten_su_kien,
            'dieu_drl' => (string) $this->dieu_drl,
            'diem_cong_thuc_nhan' => $this->diem_cong_thuc_nhan === null ? null : (float) $this->diem_cong_thuc_nhan,
            'thoi_gian_vao' => $this->thoi_gian_vao ? Carbon::parse($this->thoi_gian_vao)->setTimezone('+07:00')->toIso8601String() : null,
            'thoi_gian_ra' => $this->thoi_gian_ra ? Carbon::parse($this->thoi_gian_ra)->setTimezone('+07:00')->toIso8601String() : null,
            'thoi_luong_tham_du_phut' => $this->thoi_luong_tham_du_phut === null ? null : (int) $this->thoi_luong_tham_du_phut,
            'ghi_chu_tham_du' => $this->ghi_chu_tham_du ? (string) $this->ghi_chu_tham_du : null,
        ];
    }
}
