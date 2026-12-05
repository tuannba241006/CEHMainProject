<?php

namespace Tests\Feature;

use App\Mail\EventEmergencyMailable;
use App\Models\ChungNhan;
use App\Models\DangKy;
use App\Models\DatPhong;
use App\Models\HangDoiWaitlist;
use App\Models\PhienKiosk;
use App\Models\SuKien;
use App\Models\User;
use App\Services\CertificateService;
use App\Services\CryptoService;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Acceptance regressions converted from the independent defect probes. */
class Core18IndependentReviewTest extends TestCase
{
    private User $host;

    private User $student;

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertSame('ceh_test', DB::getDatabaseName());
        Carbon::setTestNow(Carbon::parse('2026-12-15 10:00:00', 'Asia/Ho_Chi_Minh'));
        Mail::fake();
        $this->host = User::where('loai_tai_khoan', 'ToChuc')->whereNotNull('ma_don_vi_to_chuc')->firstOrFail();
        $this->student = User::where('loai_tai_khoan', 'SinhVien')->firstOrFail();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function event(int $minutes = 15): SuKien
    {
        $event = SuKien::create([
            'ma_don_vi_to_chuc' => $this->host->ma_don_vi_to_chuc,
            'ma_chuyen_de' => 1, 'ma_phong' => 1, 'ten_su_kien' => 'Independent review '.Str::uuid(),
            'mo_ta' => 'Isolated audit fixture', 'ngay_cong_bo' => now()->subDay(),
            'thoi_gian_bat_dau' => now()->addMinutes($minutes),
            'thoi_gian_ket_thuc' => now()->addMinutes($minutes + 120),
            'khong_gioi_han_slot' => false, 'so_luong_toi_da' => 2, 'so_ve_con_lai' => 1,
            'so_slot_dong_bang' => 0, 'dieu_khoan_drl' => 'Dieu3', 'diem_drl_du_kien' => 5,
            'trang_thai' => 'PUBLISHED',
        ]);
        DatPhong::create(['ma_su_kien' => $event->getKey(), 'ma_phong' => 1,
            'thoi_gian_bat_dau' => $event->thoi_gian_bat_dau,
            'thoi_gian_ket_thuc' => $event->thoi_gian_ket_thuc, 'trang_thai' => 'CONFIRMED']);

        return $event;
    }

    private function ticket(SuKien $event): DangKy
    {
        $uuid = (string) Str::uuid();

        return DangKy::create(['ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $this->student->getKey(),
            'ma_ve_uuid' => $uuid, 'chu_ky_hmac' => app(CryptoService::class)->signTicket($uuid, $this->student->getKey(), $event->getKey()),
            'trang_thai' => 'DaDangKy', 'da_check_in' => false, 'da_check_out' => false]);
    }

    private function cancel(SuKien $event): void
    {
        $this->assertSame($this->host->ma_don_vi_to_chuc, $event->fresh()->ma_don_vi_to_chuc);
        $this->assertContains($event->fresh()->trang_thai, ['APPROVED', 'PUBLISHED']);
        $this->assertTrue(DatPhong::where('ma_su_kien', $event->getKey())->where('trang_thai', 'CONFIRMED')->exists());
        $this->actingAs($this->host)->postJson('/api/v1/events/'.$event->getKey().'/emergency-cancel',
            ['ly_do_huy' => 'Hủy do hội trường gặp sự cố'])->assertOk();
        $this->assertSame('CANCELLED', $event->fresh()->trang_thai);
    }

    public function test_f04_cancel_preserves_attendance_but_invalidates_ticket_and_notifies_recipient(): void
    {
        $event = $this->event();
        $ticket = $this->ticket($event);
        $this->actingAs($this->host)->postJson('/api/events/'.$event->getKey().'/kiosk/open-checkin')->assertOk();
        $payload = sprintf('CEH1.%s.%d.%d.%s', $ticket->ma_ve_uuid, $this->student->getKey(), $event->getKey(), $ticket->chu_ky_hmac);
        $this->postJson('/api/v1/attendance/staff-scan', ['ma_su_kien' => $event->getKey(),
            'che_do_quet' => 'CHECK_IN', 'chuoi_qr_ve' => $payload])->assertOk();
        $this->assertSame('DaCheckIn', $ticket->fresh()->trang_thai);
        $this->cancel($event);
        $this->assertSame('DaHuy', $ticket->fresh()->trang_thai);
        $this->assertNotNull($ticket->fresh()->thoi_gian_check_in);
        $this->assertFalse((bool) $ticket->fresh()->vi_pham_no_show);
        $this->assertDatabaseHas('thong_bao', ['ma_tai_khoan' => $this->student->getKey(), 'loai_thong_bao' => 'HUY_SU_KIEN']);
        Mail::assertQueued(EventEmergencyMailable::class, fn ($mail) => $mail->hasTo($this->student->email));
    }

    public function test_f04_session_is_immediately_revoked_and_old_token_is_rejected(): void
    {
        $event = $this->event();
        $this->actingAs($this->host)->postJson('/api/events/'.$event->getKey().'/kiosk/open-checkin')->assertOk();
        $session = $this->postJson('/api/v1/events/'.$event->getKey().'/kiosk/start')->assertOk();
        $token = $session->json('data.kiosk_token');
        $this->assertNotEmpty($token);
        $this->cancel($event);
        $this->assertFalse((bool) $event->fresh()->cong_check_in_mo);
        $this->assertTrue((bool) PhienKiosk::where('ma_su_kien', $event->getKey())->firstOrFail()->da_thu_hoi);
        $this->withHeader('X-Kiosk-Token', $token)->getJson('/api/v1/kiosk/totp-stream')
            ->assertUnauthorized()->assertJsonPath('error', 'KIOSK_TOKEN_INVALID');
        $this->assertFalse((bool) $event->fresh()->cong_check_in_mo);
        $this->assertTrue((bool) PhienKiosk::where('ma_su_kien', $event->getKey())->firstOrFail()->da_thu_hoi);
    }

    public function test_f05_cancel_restores_available_inventory_and_closes_waitlist(): void
    {
        $event = $this->event(360);
        $event->update(['so_ve_con_lai' => 0]);
        $this->ticket($event);
        $others = collect([1, 2])->map(function (int $index): User {
            $student = $this->student->replicate();
            $student->fill(['email' => 'independent-'.$index.'@example.test', 'mssv' => '7980000'.$index])->save();

            return $student;
        });
        $this->assertCount(2, $others);
        foreach (['OFFERED', 'WAITING'] as $i => $status) {
            HangDoiWaitlist::create(['ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $others[$i]->getKey(),
                'trang_thai' => $status, 'so_thu_tu' => $i + 1, 'thoi_gian_dang_ky' => now()->subMinutes(10 - $i),
                'han_chot_xac_nhan' => $i === 0 ? now()->addHour() : null]);
        }
        $balance = function () use ($event): int {
            $fresh = $event->fresh();

            return DangKy::where('ma_su_kien', $event->getKey())->whereIn('trang_thai', ['DaDangKy', 'DaCheckIn', 'DaCheckOut'])->count()
                + HangDoiWaitlist::where('ma_su_kien', $event->getKey())->where('trang_thai', 'OFFERED')->count()
                + $fresh->so_slot_dong_bang + $fresh->so_ve_con_lai;
        };
        $this->assertSame(2, $balance(), 'Precondition: capacity equation is balanced.');
        $this->cancel($event);
        $this->assertSame(2, $event->fresh()->so_luong_toi_da);
        $this->assertSame(2, $balance());
        $this->assertSame(2, $event->fresh()->so_ve_con_lai);
        $this->assertSame(0, $event->fresh()->so_slot_dong_bang);
        $this->assertSame(2, HangDoiWaitlist::where('ma_su_kien', $event->getKey())->where('trang_thai', 'CANCELLED')->count());
        $this->actingAs($this->student)->postJson('/api/v1/events/'.$event->getKey().'/book')->assertConflict();
    }

    public function test_f10_successful_ticket_cancellation_sends_confirmation_email_once(): void
    {
        $event = $this->event(360);
        $ticket = $this->ticket($event);
        $this->assertSame('DaDangKy', $ticket->fresh()->trang_thai);
        $this->assertTrue(now()->lt($event->thoi_gian_bat_dau->copy()->subHours(4)));
        $this->actingAs($this->student)->withHeader('Idempotency-Key', 'core18-fix-cancel')->postJson('/api/v1/tickets/'.$ticket->getKey().'/cancel',
            ['ly_do_huy' => 'Trùng lịch thi cuối kỳ'])->assertOk();
        $this->assertSame('DaHuy', $ticket->fresh()->trang_thai);
        $this->assertSame(2, $event->fresh()->so_ve_con_lai);
        $this->assertDatabaseHas('nhat_ky_kiem_duyet', ['ma_dang_ky' => $ticket->getKey(), 'hanh_dong' => 'CANCEL_TICKET']);
        Mail::assertNothingSent();
        Mail::assertQueued(EventEmergencyMailable::class, 1);
        $this->postJson('/api/v1/tickets/'.$ticket->getKey().'/cancel', ['ly_do_huy' => 'Trùng lịch thi cuối kỳ'])->assertOk();
        Mail::assertQueued(EventEmergencyMailable::class, 1);
    }

    public function test_f02_f07_partial_credit_is_certificate_eligible_and_reports_actual_attendance(): void
    {
        $event = $this->event(-180);
        $event->update(['trang_thai' => 'COMPLETED']);
        $ticket = $this->ticket($event);
        $ticket->update(['trang_thai' => 'DaCheckOut', 'da_check_in' => true, 'da_check_out' => true,
            'thoi_gian_check_in' => $event->thoi_gian_ket_thuc->copy()->subMinutes(48),
            'thoi_gian_check_out' => $event->thoi_gian_ket_thuc,
            'tham_gia_mot_phan' => true, 'ti_le_drl' => 0.5, 'da_feedback' => true, 'du_dieu_kien_drl' => true]);
        DB::table('danh_gia_feedback')->insert(['ma_dang_ky' => $ticket->getKey(),
            'ma_su_kien' => $event->getKey(), 'diem_noi_dung' => 5, 'diem_dien_gia' => 3, 'diem_to_chuc' => 4,
            'thoi_gian_gui' => now()]);
        $this->actingAs($this->student)->postJson('/api/v1/tickets/'.$ticket->getKey().'/certificate')->assertCreated();
        $certificate = ChungNhan::where('ma_dang_ky', $ticket->getKey())->firstOrFail();
        $pdf = app(CertificateService::class)->generatePdf($certificate);
        $this->assertMatchesRegularExpression('/trailer\\s*<</', $pdf);
        $result = $ticket->fresh()->participationResult();
        $this->assertSame(48, $result['thoi_luong_tham_du_phut']);
        $this->assertSame(40.0, $result['ty_le_tham_du_pct']);
        $this->assertSame(2.5, $result['diem_cong_thuc_nhan']);
        $this->assertSame(0.5, (float) $ticket->fresh()->ti_le_drl);
        $this->actingAs($this->host)->getJson('/api/v1/events/'.$event->getKey().'/drl')
            ->assertOk()->assertJsonPath('data.0.ty_le_tham_du_pct', 40)
            ->assertJsonPath('data.0.ti_le_drl', 0.5)->assertJsonPath('data.0.diem_cong_thuc_nhan', 2.5)
            ->assertJsonPath('data.0.co_the_nhan_chung_nhan', true);
        file_put_contents(storage_path('app/core18-fix-partial-certificate.pdf'), $pdf);
    }

    public function test_d01_draft_accepts_one_and_two_drl_points(): void
    {
        foreach ([1, 2, 3, 4, 5] as $points) {
            $this->actingAs($this->host)->postJson('/api/v1/events', [
                'ten_su_kien' => 'Independent points drift '.$points, 'mo_ta' => 'Kiểm tra phạm vi điểm theo SRS',
                'ma_chuyen_de' => 1, 'ma_phong' => 1, 'ngay_cong_bo' => now()->addDay()->toIso8601String(),
                'thoi_gian_bat_dau' => now()->addDays(2)->toIso8601String(),
                'thoi_gian_ket_thuc' => now()->addDays(2)->addHours(2)->toIso8601String(),
                'khong_gioi_han_slot' => false, 'so_luong_toi_da' => 2,
                'dieu_khoan_drl' => 'Dieu3', 'diem_drl_du_kien' => $points,
            ])->assertCreated()->assertJsonPath('data.diem_drl_du_kien', $points);
        }
    }

    public function test_d01_create_and_update_validate_points_and_no_credit_policy(): void
    {
        $payload = ['ten_su_kien' => 'CORE18FIX point boundaries', 'mo_ta' => 'Kiểm tra miền điểm hiện tại',
            'ma_chuyen_de' => 1, 'ma_phong' => 1, 'ngay_cong_bo' => now()->addDay()->toIso8601String(),
            'thoi_gian_bat_dau' => now()->addDays(2)->toIso8601String(), 'thoi_gian_ket_thuc' => now()->addDays(2)->addHours(2)->toIso8601String(),
            'khong_gioi_han_slot' => false, 'so_luong_toi_da' => 2, 'dieu_khoan_drl' => 'KhongCo', 'diem_drl_du_kien' => 0];
        $this->assertTrue($this->host->isToChuc());
        $created = $this->actingAs($this->host)->postJson('/api/v1/events', $payload)->assertCreated();
        $id = $created->json('data.ma_su_kien');
        $this->assertSame('DRAFT', SuKien::findOrFail($id)->trang_thai);
        foreach (['Dieu3', 'Dieu4', 'KhongCo'] as $rule) {
            foreach ([-1, 0, 1, 2, 5, 6, 1.5] as $points) {
                $valid = $rule === 'KhongCo' ? $points === 0 : in_array($points, [1, 2, 5], true);
                $data = array_replace($payload, ['dieu_khoan_drl' => $rule, 'diem_drl_du_kien' => $points]);
                $this->postJson('/api/v1/events', $data)->assertStatus($valid ? 201 : 422);
                $this->putJson('/api/v1/events/'.$id, $data)->assertStatus($valid ? 200 : 422);
            }
        }
    }

    public function test_missing_attendance_returns_null_results_and_zero_credit_event_keeps_zero(): void
    {
        $event = $this->event(-180);
        $event->update(['trang_thai' => 'COMPLETED']);
        $ticket = $this->ticket($event);
        $this->assertNull($ticket->fresh()->thoi_gian_check_in);
        $this->assertNull($ticket->fresh()->thoi_gian_check_out);
        $this->actingAs($this->student)->getJson('/api/v1/tickets/'.$ticket->getKey())->assertOk()
            ->assertJsonPath('data.thoi_luong_tham_du_phut', null)->assertJsonPath('data.ty_le_tham_du_pct', null)
            ->assertJsonPath('data.diem_cong_thuc_nhan', null);
        $event->update(['dieu_khoan_drl' => 'KhongCo', 'diem_drl_du_kien' => 0]);
        $ticket->update(['trang_thai' => 'DaCheckOut', 'da_check_in' => true, 'da_check_out' => true,
            'thoi_gian_check_in' => $event->thoi_gian_bat_dau, 'thoi_gian_check_out' => $event->thoi_gian_ket_thuc,
            'ti_le_drl' => 1, 'da_feedback' => true, 'du_dieu_kien_drl' => true]);
        $this->assertSame(0, $event->fresh()->diem_drl_du_kien);
        $this->assertTrue($ticket->fresh()->isEligibleForBenefits());
        $this->getJson('/api/v1/tickets/'.$ticket->getKey())->assertOk()->assertJsonPath('data.diem_drl_du_kien', 0)
            ->assertJsonPath('data.diem_cong_thuc_nhan', 0)->assertJsonPath('data.ty_le_tham_du_pct', 100);
    }

    public function test_cancel_invalidates_checkout_and_keeps_previously_self_cancelled_history(): void
    {
        $event = $this->event(-100);
        $ticket = $this->ticket($event);
        $ticket->update(['trang_thai' => 'DaCheckOut', 'da_check_in' => true, 'da_check_out' => true,
            'thoi_gian_check_in' => $event->thoi_gian_bat_dau, 'thoi_gian_check_out' => now(), 'ti_le_drl' => 1]);
        $other = $this->student->replicate();
        $other->fill(['email' => 'prior-cancel-'.Str::uuid().'@example.test', 'mssv' => '79800999'])->save();
        $old = $ticket->replicate();
        $oldUuid = (string) Str::uuid();
        $old->fill(['ma_tai_khoan' => $other->getKey(), 'ma_ve_uuid' => $oldUuid, 'trang_thai' => 'DaHuy',
            'chu_ky_hmac' => app(CryptoService::class)->signTicket($oldUuid, $other->getKey(), $event->getKey()),
            'da_check_in' => false, 'da_check_out' => false, 'thoi_gian_check_in' => null, 'thoi_gian_check_out' => null,
            'ti_le_drl' => 0, 'tham_gia_tron_ven' => false, 'tham_gia_mot_phan' => false,
            'thoi_gian_huy' => now()->subDay(), 'ly_do_huy' => 'Sinh viên tự hủy trước đó'])->save();
        $before = $old->fresh()->only(['thoi_gian_huy', 'ly_do_huy']);
        $this->assertSame('DaCheckOut', $ticket->fresh()->trang_thai);
        $this->assertNotNull($ticket->fresh()->thoi_gian_check_out);
        $this->cancel($event);
        $this->assertSame('DaHuy', $ticket->fresh()->trang_thai);
        $this->assertNotNull($ticket->fresh()->thoi_gian_check_out);
        $this->assertFalse($ticket->fresh()->vi_pham_no_show);
        $this->assertEquals($before, $old->fresh()->only(['thoi_gian_huy', 'ly_do_huy']));
        Mail::assertQueued(EventEmergencyMailable::class, 1);
    }

    public function test_cancel_open_event_keeps_null_capacity_and_zero_frozen_bucket(): void
    {
        $event = $this->event();
        $event->update(['khong_gioi_han_slot' => true, 'so_luong_toi_da' => null, 'so_ve_con_lai' => null, 'so_slot_dong_bang' => 0]);
        $ticket = $this->ticket($event);
        $this->assertTrue($event->fresh()->khong_gioi_han_slot);
        $this->assertNull($event->fresh()->so_luong_toi_da);
        $this->cancel($event);
        $this->assertSame('DaHuy', $ticket->fresh()->trang_thai);
        $this->assertNull($event->fresh()->so_luong_toi_da);
        $this->assertNull($event->fresh()->so_ve_con_lai);
        $this->assertSame(0, $event->fresh()->so_slot_dong_bang);
    }
}
