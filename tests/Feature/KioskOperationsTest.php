<?php

namespace Tests\Feature;

use App\Models\DangKy;
use App\Models\DonViToChuc;
use App\Models\NhatKyKiemDuyet;
use App\Models\PhienKiosk;
use App\Models\SuKien;
use App\Models\User;
use App\Services\CryptoService;
use Carbon\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Str;
use Tests\TestCase;

class KioskOperationsTest extends TestCase
{
    private SuKien $event;

    private User $organizer;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(now()->startOfDay()->addHours(12));
        $this->organizer = User::where('loai_tai_khoan', 'ToChuc')->whereNotNull('ma_don_vi_to_chuc')->firstOrFail();
        $this->admin = User::where('loai_tai_khoan', 'Admin')->firstOrFail();
        $this->event = SuKien::create([
            'ma_don_vi_to_chuc' => $this->organizer->ma_don_vi_to_chuc,
            'ma_chuyen_de' => 1, 'ma_phong' => 1, 'ten_su_kien' => 'Kiosk regression',
            'mo_ta' => 'Kiosk SRS boundary tests', 'ngay_cong_bo' => now()->subDay(),
            'thoi_gian_bat_dau' => now()->addMinutes(30),
            'thoi_gian_ket_thuc' => now()->addHours(2),
            'khong_gioi_han_slot' => false, 'so_luong_toi_da' => 100,
            'so_ve_con_lai' => 100, 'dieu_khoan_drl' => 'Dieu3',
            'diem_drl_du_kien' => 5, 'trang_thai' => 'PUBLISHED',
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function url(string $action): string
    {
        return "/api/events/{$this->event->getKey()}/kiosk/{$action}";
    }

    public function test_status_uses_server_time_and_exact_checkin_boundary(): void
    {
        $this->event->update(['thoi_gian_bat_dau' => now()->addMinutes(30)->addSecond()]);
        $this->actingAs($this->organizer)->getJson($this->url('status'))
            ->assertOk()->assertJsonPath('data.allowed_actions.check_in.allowed', false)
            ->assertJsonPath('data.allowed_actions.check_out.allowed', false)
            ->assertJsonPath('server_time', now()->toIso8601String());
        $this->postJson($this->url('open-checkin'))->assertConflict()->assertJsonPath('error', 'GATE_CLOSED');
        Carbon::setTestNow(now()->addSecond());
        $this->postJson($this->url('open-checkin'))->assertOk()
            ->assertJsonPath('data.kiosk.cong_check_in_mo', true);
        $this->assertTrue($this->event->fresh()->thoi_gian_mo_cong_check_in->equalTo(now()));
    }

    public function test_repeated_checkin_and_reopening_preserve_first_opening_and_audit(): void
    {
        $this->actingAs($this->organizer)->postJson($this->url('open-checkin'))->assertOk();
        $first = $this->event->fresh()->thoi_gian_mo_cong_check_in;
        $this->postJson($this->url('open-checkin'))->assertOk();
        $this->postJson($this->url('close-gates'))->assertOk();
        Carbon::setTestNow(now()->addMinutes(5));
        $this->postJson($this->url('open-checkin'))->assertOk();
        $this->assertTrue($this->event->fresh()->thoi_gian_mo_cong_check_in->equalTo($first));
        $this->assertSame(1, NhatKyKiemDuyet::where('ma_su_kien', $this->event->getKey())->where('hanh_dong', 'OPEN_CHECKIN_GATE')->count());
    }

    public function test_checkout_requires_confirmation_at_exact_25_minute_boundary_and_preserves_effective_end(): void
    {
        $this->event->update(['thoi_gian_bat_dau' => now()->subHours(2), 'thoi_gian_ket_thuc' => now()->addMinutes(25)->addSecond()]);
        $this->actingAs($this->organizer)->postJson($this->url('open-checkout'), ['ma_xac_nhan' => 'CONFIRM'])
            ->assertConflict()->assertJsonPath('error', 'CHECKOUT_TOO_EARLY');
        Carbon::setTestNow(now()->addSecond());
        $this->getJson($this->url('status'))->assertJsonPath('data.allowed_actions.check_out.confirmation_required', true);
        $this->postJson($this->url('open-checkout'))->assertUnprocessable()->assertJsonPath('error', 'CONFIRMATION_REQUIRED');
        $this->postJson($this->url('open-checkout'), ['ma_xac_nhan' => ['CONFIRM']])->assertUnprocessable();
        $this->postJson($this->url('open-checkout'), ['ma_xac_nhan' => 'xác nhận', 'ly_do_mo_som' => 'Chương trình kết thúc sớm'])->assertOk();
        $first = $this->event->fresh()->thoi_gian_ket_thuc_thuc_te;
        $this->assertTrue($first->equalTo(now()));
        $this->postJson($this->url('close-gates'))->assertOk();
        Carbon::setTestNow(now()->addMinute());
        $this->postJson($this->url('open-checkout'), ['ma_xac_nhan' => 'CONFIRM'])->assertOk();
        $this->assertTrue($this->event->fresh()->thoi_gian_ket_thuc_thuc_te->equalTo($first));
        $this->assertSame(1, NhatKyKiemDuyet::where('ma_su_kien', $this->event->getKey())->where('hanh_dong', 'EARLY_CHECKOUT_CONFIRM')->count());
    }

    public function test_status_opens_fallback_without_waiting_for_scheduler_or_happening_state(): void
    {
        $this->event->update(['thoi_gian_bat_dau' => now()->subHours(2), 'thoi_gian_ket_thuc' => now(), 'cong_check_in_mo' => true]);
        $this->actingAs($this->organizer)->getJson($this->url('status'))
            ->assertOk()->assertJsonPath('data.cong_check_out_mo', true)
            ->assertJsonPath('data.cong_check_in_mo', false)->assertJsonPath('data.allowed_actions.check_in.allowed', false);
        $this->getJson($this->url('status'))->assertOk();
        $this->postJson($this->url('open-checkin'))->assertConflict()->assertJsonPath('error', 'CHECKIN_PHASE_ENDED');
        $this->assertTrue($this->event->fresh()->thoi_gian_ket_thuc_thuc_te->equalTo($this->event->thoi_gian_ket_thuc));
        $log = NhatKyKiemDuyet::where('ma_su_kien', $this->event->getKey())->where('hanh_dong', 'AUTO_OPEN_CHECKOUT')->sole();
        $this->assertNull($log->nguoi_thuc_hien);
    }

    public function test_checkout_closes_checkin_and_cannot_return_to_checkin_for_organizer_or_admin(): void
    {
        foreach ([$this->organizer, $this->admin] as $actor) {
            $this->event->refresh()->update([
                'thoi_gian_bat_dau' => now()->subHours(2), 'thoi_gian_ket_thuc' => now()->addMinutes(20),
                'thoi_gian_ket_thuc_thuc_te' => null, 'cong_check_in_mo' => true,
                'cong_check_out_mo' => false, 'da_dong_cong_thu_cong' => false,
            ]);
            $this->actingAs($actor)->postJson($this->url('open-checkout'))
                ->assertUnprocessable()->assertJsonPath('error', 'CONFIRMATION_REQUIRED');
            $this->assertTrue($this->event->fresh()->cong_check_in_mo);
            $this->postJson($this->url('open-checkout'), ['ma_xac_nhan' => 'CONFIRM'])->assertOk()
                ->assertJsonPath('data.kiosk.cong_check_in_mo', false)
                ->assertJsonPath('data.kiosk.cong_check_out_mo', true)
                ->assertJsonPath('data.kiosk.allowed_actions.check_in.allowed', false);
            $actualEnd = $this->event->fresh()->thoi_gian_ket_thuc_thuc_te;
            $this->postJson($this->url('open-checkin'))->assertConflict()->assertJsonPath('error', 'CHECKIN_PHASE_ENDED');
            $this->postJson($this->url('close-gates'))->assertOk();
            $this->postJson($this->url('start'))->assertOk();
            $this->postJson($this->url('open-checkin'))->assertConflict()->assertJsonPath('error', 'CHECKIN_PHASE_ENDED');
            $this->getJson($this->url('status'))->assertJsonPath('data.allowed_actions.check_in.allowed', false);
            $this->postJson($this->url('open-checkout'), ['ma_xac_nhan' => 'CONFIRM'])->assertOk();
            $this->assertFalse($this->event->fresh()->cong_check_in_mo);
            $this->assertTrue($this->event->fresh()->thoi_gian_ket_thuc_thuc_te->equalTo($actualEnd));
        }
    }

    public function test_existing_dual_gate_state_is_reconciled_without_rewriting_the_effective_end(): void
    {
        $actualEnd = now()->subMinute();
        $this->event->update([
            'cong_check_in_mo' => true, 'cong_check_out_mo' => true,
            'thoi_gian_ket_thuc_thuc_te' => $actualEnd,
        ]);
        $this->actingAs($this->organizer)->getJson($this->url('status'))->assertOk()
            ->assertJsonPath('data.cong_check_in_mo', false)->assertJsonPath('data.cong_check_out_mo', true);
        $this->assertTrue($this->event->fresh()->thoi_gian_ket_thuc_thuc_te->equalTo($actualEnd));
    }

    public function test_students_and_staff_cannot_checkin_after_checkout_started(): void
    {
        $student = User::where('loai_tai_khoan', 'SinhVien')->firstOrFail();
        $uuid = (string) Str::uuid();
        $signature = app(CryptoService::class)->signTicket($uuid, $student->getKey(), $this->event->getKey());
        $ticket = DangKy::create([
            'ma_tai_khoan' => $student->getKey(), 'ma_su_kien' => $this->event->getKey(),
            'ma_ve_uuid' => $uuid, 'chu_ky_hmac' => $signature, 'trang_thai' => 'DaDangKy',
            'thoi_gian_dang_ky' => now(),
        ]);
        $this->event->update([
            'thoi_gian_bat_dau' => now()->subHours(2), 'thoi_gian_ket_thuc' => now()->addMinutes(20), 'cong_check_in_mo' => true,
        ]);
        $token = $this->actingAs($this->organizer)->postJson($this->url('start'))->assertOk()->json('data.kiosk_token');
        $this->postJson($this->url('open-checkout'), ['ma_xac_nhan' => 'CONFIRM'])->assertOk();
        $code = $this->withHeader('X-Kiosk-Token', $token)->getJson('/api/kiosk/totp-stream')->assertOk()->json('data.totp_code');
        $this->actingAs($student)->withHeader('X-Device-Id', 'checkout-phase-test')->postJson('/api/attendance/self-check-in', [
            'ma_su_kien' => $this->event->getKey(), 'totp_code' => $code,
        ])->assertConflict()->assertJsonPath('error', 'GATE_CLOSED');
        $this->actingAs($this->organizer)->postJson('/api/attendance/staff-scan', [
            'ma_su_kien' => $this->event->getKey(), 'che_do_quet' => 'CHECK_IN',
            'chuoi_qr_ve' => "CEH1.{$uuid}.{$student->getKey()}.{$this->event->getKey()}.{$signature}",
        ])->assertConflict()->assertJsonPath('error', 'GATE_CLOSED');
        $this->assertSame('DaDangKy', $ticket->fresh()->trang_thai);
        $this->assertFalse($ticket->fresh()->da_check_in);
    }

    public function test_manual_close_is_not_undone_by_fallback_and_new_session_can_resume(): void
    {
        $this->event->update(['thoi_gian_bat_dau' => now()->subHours(2), 'thoi_gian_ket_thuc' => now()->addMinute()]);
        $token = $this->actingAs($this->organizer)->postJson($this->url('start'))->assertOk()->json('data.kiosk_token');
        $this->postJson($this->url('close-gates'))->assertOk();
        Carbon::setTestNow(now()->addMinute());
        $this->getJson($this->url('status'))->assertOk()->assertJsonPath('data.cong_check_out_mo', false)->assertJsonPath('data.da_dong_cong_thu_cong', true);
        $this->withHeader('X-Kiosk-Token', $token)->getJson('/api/kiosk/totp-stream')->assertUnauthorized();
        $newToken = $this->postJson($this->url('start'))->assertOk()->json('data.kiosk_token');
        $this->postJson($this->url('open-checkout'))->assertOk();
        $this->withHeader('X-Kiosk-Token', $newToken)->getJson('/api/kiosk/totp-stream')->assertOk()->assertJsonPath('data.cong_check_out_mo', true);
    }

    public function test_exact_expiry_closes_gates_revokes_sessions_and_rejects_operations(): void
    {
        $this->event->update(['cong_check_in_mo' => true, 'cong_check_out_mo' => true]);
        $token = $this->actingAs($this->admin)->postJson($this->url('start'))->assertOk()->json('data.kiosk_token');
        Carbon::setTestNow($this->event->thoi_gian_ket_thuc->copy()->addMinutes(15));
        $this->withHeader('X-Kiosk-Token', $token)->getJson('/api/kiosk/totp-stream')->assertUnauthorized()->assertJsonPath('error', 'KIOSK_TOKEN_INVALID');
        $this->getJson($this->url('status'))->assertJsonPath('data.trang_thai', 'COMPLETED')->assertJsonPath('data.allowed_actions.start_session', false);
        foreach (['start', 'open-checkin', 'open-checkout'] as $action) {
            $this->postJson($this->url($action))->assertConflict();
        }
        $event = $this->event->fresh();
        $this->assertFalse($event->cong_check_in_mo);
        $this->assertFalse($event->cong_check_out_mo);
        $session = PhienKiosk::where('ma_su_kien', $event->getKey())->sole();
        $this->assertTrue($session->da_thu_hoi);
        $this->assertNotNull($session->thoi_gian_thu_hoi);
    }

    public function test_multiple_projectors_and_admin_login_do_not_revoke_existing_kiosk(): void
    {
        $token = $this->actingAs($this->organizer)->postJson($this->url('start'))->assertOk()->json('data.kiosk_token');
        $this->actingAs($this->admin)->postJson($this->url('start'))->assertOk();
        $this->withHeader('X-Kiosk-Token', $token)->getJson('/api/kiosk/totp-stream')->assertOk();
        $this->assertSame(2, PhienKiosk::where('ma_su_kien', $this->event->getKey())->where('da_thu_hoi', false)->count());
    }

    public function test_scheduler_completion_revokes_existing_projector_sessions(): void
    {
        $this->actingAs($this->organizer)->postJson($this->url('start'))->assertOk();
        Carbon::setTestNow($this->event->thoi_gian_ket_thuc->copy()->addMinutes(15));
        Artisan::call('ceh:transition-events');
        $this->assertSame('COMPLETED', $this->event->fresh()->trang_thai);
        $session = PhienKiosk::where('ma_su_kien', $this->event->getKey())->sole();
        $this->assertTrue($session->da_thu_hoi);
        $this->assertNotNull($session->thoi_gian_thu_hoi);
    }

    public function test_unpublished_cancelled_and_completed_events_cannot_start_or_open_gates(): void
    {
        $this->actingAs($this->admin);
        foreach (['DRAFT', 'APPROVED', 'CANCELLED', 'COMPLETED'] as $status) {
            $this->event->update(['trang_thai' => $status]);
            foreach (['start', 'open-checkin', 'open-checkout'] as $action) {
                $this->postJson($this->url($action))->assertConflict()->assertJsonPath('error', 'INVALID_STATE_TRANSITION');
            }
        }
        $this->assertDatabaseMissing('phien_kiosk', ['ma_su_kien' => $this->event->getKey()]);
    }

    public function test_unrelated_organizer_cannot_control_event_but_admin_can(): void
    {
        $otherUnit = DonViToChuc::where('ma_don_vi_to_chuc', '!=', $this->organizer->ma_don_vi_to_chuc)->firstOrFail();
        $this->event->update(['ma_don_vi_to_chuc' => $otherUnit->getKey()]);
        $this->actingAs($this->organizer)->getJson($this->url('status'))->assertForbidden();
        foreach (['start', 'open-checkin', 'open-checkout', 'close-gates'] as $action) {
            $this->postJson($this->url($action))->assertForbidden();
        }
        $this->actingAs($this->admin)->postJson($this->url('open-checkin'))->assertOk();
        $this->assertDatabaseHas('nhat_ky_kiem_duyet', ['ma_su_kien' => $this->event->getKey(), 'hanh_dong' => 'OPEN_CHECKIN_GATE', 'nguoi_thuc_hien' => $this->admin->getKey()]);
    }

    public function test_staff_cannot_record_checkout_after_expiry_when_scheduler_is_late(): void
    {
        $student = User::where('loai_tai_khoan', 'SinhVien')->firstOrFail();
        $uuid = (string) Str::uuid();
        $signature = app(CryptoService::class)->signTicket($uuid, $student->getKey(), $this->event->getKey());
        $ticket = DangKy::create([
            'ma_tai_khoan' => $student->getKey(), 'ma_su_kien' => $this->event->getKey(),
            'ma_ve_uuid' => $uuid, 'chu_ky_hmac' => $signature, 'trang_thai' => 'DaCheckIn',
            'da_check_in' => true, 'thoi_gian_check_in' => $this->event->thoi_gian_bat_dau,
            'thoi_gian_dang_ky' => now(),
        ]);
        $this->event->update(['cong_check_out_mo' => true, 'trang_thai' => 'HAPPENING']);
        Carbon::setTestNow($this->event->thoi_gian_ket_thuc->copy()->addMinutes(15));
        $this->actingAs($this->organizer)->postJson('/api/attendance/staff-scan', [
            'ma_su_kien' => $this->event->getKey(), 'che_do_quet' => 'CHECK_OUT',
            'chuoi_qr_ve' => "CEH1.{$uuid}.{$student->getKey()}.{$this->event->getKey()}.{$signature}",
        ])->assertStatus(403);
        $this->assertFalse($ticket->fresh()->da_check_out);
        $this->assertNull($ticket->fresh()->thoi_gian_check_out);
    }
}
