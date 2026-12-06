<?php

namespace Tests\Feature;

use App\Models\DatPhong;
use App\Models\PhongHoiTruong;
use App\Models\SuKien;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** Correct business expectations: failures are retained as audit evidence. */
class Core18ConsolidatedIndependentTest extends TestCase
{
    private function schedule(string $status, bool $finite): array
    {
        $this->assertSame('ceh_test', DB::selectOne('SELECT DATABASE() AS name')->name);
        $actor = User::where('loai_tai_khoan', 'ToChuc')->whereNotNull('ma_don_vi_to_chuc')->firstOrFail();
        $room = PhongHoiTruong::firstOrFail()->replicate();
        $room->ten_phong = 'Consolidated independent room';
        $room->save();
        $event = SuKien::create([
            'ten_su_kien' => 'Consolidated independent schedule', 'mo_ta' => 'Independent resource review',
            'ma_don_vi_to_chuc' => $actor->ma_don_vi_to_chuc, 'ma_phong' => $room->getKey(), 'ma_chuyen_de' => 1,
            'ngay_cong_bo' => now(), 'thoi_gian_bat_dau' => '2027-03-15 09:00:00',
            'thoi_gian_ket_thuc' => '2027-03-15 11:00:00', 'khong_gioi_han_slot' => false,
            'so_luong_toi_da' => 10, 'so_ve_con_lai' => 10, 'trang_thai' => 'PENDING_FACULTY',
        ]);
        DatPhong::create(['ma_su_kien' => $event->getKey(), 'ma_phong' => $room->getKey(),
            'thoi_gian_bat_dau' => $event->thoi_gian_bat_dau, 'thoi_gian_ket_thuc' => $event->thoi_gian_ket_thuc,
            'trang_thai' => $status, 'han_giu_cho_tam' => $finite ? now()->addHours(48) : null]);
        $response = $this->actingAs($actor)->getJson('/api/v1/rooms/'.$room->getKey().'/schedule?tu_ngay=2027-03-15&den_ngay=2027-03-15')->assertOk();
        $this->assertDatabaseHas('dat_phong', ['ma_su_kien' => $event->getKey(), 'trang_thai' => $status]);

        return $response->json('data');
    }

    public function test_r20_pending_finite_hold_must_not_be_confirmed(): void
    {
        $rows = $this->schedule('PENDING', true);
        $this->assertCount(1, $rows);
        $this->assertSame('PENDING_HOLD', $rows[0]['loai_khoang']);
    }

    public function test_r20_pending_without_expiry_after_consensus_remains_pending(): void
    {
        $rows = $this->schedule('PENDING', false);
        $this->assertCount(1, $rows);
        $this->assertSame('PENDING_HOLD', $rows[0]['loai_khoang']);
    }

    public function test_r20_confirmed_control_case_stays_confirmed(): void
    {
        $rows = $this->schedule('CONFIRMED', false);
        $this->assertCount(1, $rows);
        $this->assertSame('CONFIRMED', $rows[0]['loai_khoang']);
    }

    public function test_r15_invalid_scan_has_business_vietnamese_message(): void
    {
        $actor = User::where('loai_tai_khoan', 'SinhVien')->firstOrFail();
        $response = $this->actingAs($actor)->postJson('/api/v1/attendance/staff-scan', [
            'ma_su_kien' => 900, 'che_do_quet' => 'CHECK_IN', 'chuoi_qr_ve' => 'INVALID-TICKET-REVIEW',
        ])->assertUnprocessable();
        $this->assertDoesNotMatchRegularExpression('/The chuoi qr ve field format is invalid/', $response->getContent());
    }
}
