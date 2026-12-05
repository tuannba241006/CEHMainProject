<?php

namespace Tests\Feature;

use App\Models\DangKy;
use App\Models\DanhGiaFeedback;
use App\Models\DonViToChuc;
use App\Models\SuKien;
use App\Models\SuKienDongToChuc;
use App\Models\User;
use App\Services\CryptoService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class Core24ApprovedDecisionsTest extends TestCase
{
    private function event(): SuKien
    {
        $event = SuKien::firstOrFail()->replicate();
        $event->fill(['ten_su_kien' => 'CORE24 quality '.Str::uuid(), 'trang_thai' => 'COMPLETED',
            'thoi_gian_bat_dau' => now()->subDays(4), 'thoi_gian_ket_thuc' => now()->subDays(3),
            'da_chot_drl' => false])->save();

        return $event;
    }

    private function ticket(SuKien $event, bool $submitted = true, ?string $comment = null): DangKy
    {
        $user = User::where('loai_tai_khoan', 'SinhVien')->firstOrFail()->replicate();
        $user->fill(['email' => Str::uuid().'@example.test', 'mssv' => (string) random_int(82000000, 82999999),
            'ho_ten' => 'Nguyễn Văn Kiểm Chứng'])->save();
        $ticket = DangKy::create(['ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $user->getKey(),
            'ma_ve_uuid' => Str::uuid(), 'chu_ky_hmac' => str_repeat('a', 64), 'trang_thai' => 'DaCheckOut',
            'thoi_gian_dang_ky' => $event->thoi_gian_bat_dau->copy()->subDay(),
            'da_check_in' => true, 'da_check_out' => true, 'thoi_gian_check_in' => $event->thoi_gian_bat_dau,
            'thoi_gian_check_out' => $event->thoi_gian_ket_thuc, 'ti_le_drl' => 1, 'tham_gia_tron_ven' => true,
            'da_feedback' => $submitted, 'du_dieu_kien_drl' => $submitted]);
        if ($submitted) {
            DanhGiaFeedback::create(['ma_dang_ky' => $ticket->getKey(), 'ma_su_kien' => $event->getKey(),
                'diem_noi_dung' => 4, 'diem_dien_gia' => 3, 'diem_to_chuc' => 5,
                'y_kien_dong_gop' => $comment, 'thoi_gian_gui' => now()->subDays(2)]);
        }

        return $ticket;
    }

    private function host(SuKien $event): User
    {
        $host = User::where('loai_tai_khoan', 'ToChuc')->firstOrFail()->replicate();
        $host->fill(['email' => Str::uuid().'@example.test', 'ma_don_vi_to_chuc' => $event->ma_don_vi_to_chuc])->save();

        return $host;
    }

    public function test_quality_threshold_zero_one_four_five_and_twenty_eight_for_host_cohost_and_admin(): void
    {
        foreach ([0, 1, 4, 5, 28] as $count) {
            $event = $this->event();
            $host = $this->host($event);
            $cohost = $this->host($event);
            $unit = DonViToChuc::whereKeyNot($event->ma_don_vi_to_chuc)->firstOrFail();
            $cohost->update(['ma_don_vi_to_chuc' => $unit->getKey()]);
            SuKienDongToChuc::create(['ma_su_kien' => $event->getKey(), 'ma_don_vi_to_chuc' => $unit->getKey(),
                'trang_thai_xac_nhan' => 'DONG_Y', 'thoi_gian_phan_hoi' => now()]);
            for ($i = 0; $i < $count; $i++) {
                $this->ticket($event);
            }
            foreach ([$host, $cohost, User::where('loai_tai_khoan', 'Admin')->firstOrFail()] as $actor) {
                foreach (['/api', '/api/v1'] as $prefix) {
                    $data = $this->actingAs($actor)->getJson($prefix.'/organizer/events/'.$event->getKey().'/analytics')
                        ->assertOk()->json('data');
                    $this->assertSame($count, $data['tong_so_phan_hoi']);
                    $this->assertSame($count >= 5, $data['du_nguong_hien_thi']);
                    $this->assertEquals($count >= 5 ? 4 : null, $data['diem_noi_dung_tb']);
                    $this->assertEquals($count >= 5 ? 3 : null, $data['diem_dien_gia_tb']);
                    $this->assertEquals($count >= 5 ? 5 : null, $data['diem_to_chuc_tb']);
                    $this->assertSame([], $data['phan_hoi_an_danh']);
                }
            }
        }
    }

    public function test_quality_comments_are_limited_redacted_unlinked_and_source_is_preserved(): void
    {
        $event = $this->event();
        $source = 'Nguyễn Văn Kiểm Chứng, email personal@example.test, MSSV 22521234, SĐT 0912 345 678: thêm thời lượng hỏi đáp.';
        for ($i = 0; $i < 28; $i++) {
            $this->ticket($event, true, $source);
        }
        $response = $this->actingAs($this->host($event))
            ->getJson('/api/organizer/events/'.$event->getKey().'/analytics')->assertOk();
        $this->assertSame(28, $response->json('data.tong_so_phan_hoi'));
        $this->assertSame(28, $response->json('data.tong_so_gop_y'));
        $comments = $response->json('data.phan_hoi_an_danh');
        $this->assertCount(20, $comments);
        foreach ($comments as $comment) {
            $this->assertSame(['y_kien_dong_gop'], array_keys($comment));
            foreach (['Nguyễn Văn Kiểm Chứng', 'personal@example.test', '22521234', '0912 345 678'] as $pii) {
                $this->assertStringNotContainsString($pii, $comment['y_kien_dong_gop']);
            }
        }
        $this->assertSame(28, DanhGiaFeedback::where('ma_su_kien', $event->getKey())->where('y_kien_dong_gop', $source)->count());
    }

    public function test_grace_count_uses_all_eligible_unsubmitted_tickets_and_normal_deadline(): void
    {
        $event = $this->event();
        for ($i = 0; $i < 25; $i++) {
            $this->ticket($event, false)->update(['han_an_han_feedback' => now()->addDay()]);
        }
        $this->ticket($event)->update(['han_an_han_feedback' => now()->addDays(5)]);
        $this->ticket($event, false)->update(['han_an_han_feedback' => now()->subSecond()]);
        $this->ticket($event, false)->update(['han_an_han_feedback' => now()->addDays(3), 'ti_le_drl' => 0, 'tham_gia_tron_ven' => false]);
        $data = $this->actingAs($this->host($event))->getJson('/api/organizer/events/'.$event->getKey().'/analytics')->assertOk()->json('data');
        $this->assertSame(25, $data['so_truong_hop_an_han_cho_hoan_tat']);
        $this->assertSame($event->thoi_gian_ket_thuc->copy()->addHours(48)->toIso8601String(), $data['han_feedback_thong_thuong']);
        $this->assertFalse($data['cua_so_feedback_thong_thuong_mo']);
        $this->assertSame('ceh_test', DB::selectOne('SELECT DATABASE() AS name')->name);
    }

    public function test_student_staff_and_unrelated_organizer_cannot_read_quality_report(): void
    {
        $event = $this->event();
        $staff = $this->ticket($event, false)->taiKhoan;
        DB::table('nhan_vien_check_in')->insert(['ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $staff->getKey()]);
        $outsider = $this->host($event);
        $outsider->update(['ma_don_vi_to_chuc' => DonViToChuc::whereKeyNot($event->ma_don_vi_to_chuc)->firstOrFail()->getKey()]);
        foreach ([$staff, User::where('loai_tai_khoan', 'SinhVien')->firstOrFail(), $outsider] as $actor) {
            $this->actingAs($actor)->getJson('/api/organizer/events/'.$event->getKey().'/analytics')->assertForbidden();
        }
    }

    public function test_staff_summary_is_event_scoped_minimal_and_revocation_is_immediate(): void
    {
        $event = $this->event();
        $event->update(['trang_thai' => 'HAPPENING', 'thoi_gian_bat_dau' => now()->subHour(), 'thoi_gian_ket_thuc' => now()->addHour(),
            'thoi_gian_ket_thuc_thuc_te' => null, 'cong_check_in_mo' => true, 'cong_check_out_mo' => false]);
        $a = $this->ticket($event, false);
        $b = $this->ticket($event, false);
        $b->update(['trang_thai' => 'DaCheckIn', 'da_check_out' => false, 'thoi_gian_check_out' => null,
            'ti_le_drl' => 0, 'tham_gia_tron_ven' => false]);
        $c = $this->ticket($event, false);
        $c->update(['trang_thai' => 'DaDangKy', 'da_check_in' => false, 'da_check_out' => false,
            'thoi_gian_check_in' => null, 'thoi_gian_check_out' => null, 'ti_le_drl' => 0, 'tham_gia_tron_ven' => false]);
        $staff = User::where('loai_tai_khoan', 'SinhVien')->firstOrFail();
        DB::table('nhan_vien_check_in')->insert(['ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $staff->getKey()]);
        $this->assertSame(0, DangKy::where('ma_su_kien', $event->getKey())->where('ma_tai_khoan', $staff->getKey())->count());
        $data = $this->actingAs($staff)->getJson('/api/staff/events/'.$event->getKey().'/summary')->assertOk()->json('data');
        $this->assertSame(3, $data['registered']);
        $this->assertSame(2, $data['checked_in']);
        $this->assertSame(1, $data['checked_out']);
        $this->assertTrue($data['can_check_in']);
        $this->assertFalse($data['can_check_out']);
        $this->assertSame(['ma_su_kien', 'registered', 'checked_in', 'checked_out', 'can_check_in', 'check_in_reason', 'can_check_out', 'check_out_reason'], array_keys($data));
        $this->getJson('/api/events/'.$event->getKey().'/participants')->assertForbidden();
        DB::table('nhan_vien_check_in')->where('ma_su_kien', $event->getKey())->where('ma_tai_khoan', $staff->getKey())->delete();
        $this->getJson('/api/staff/events/'.$event->getKey().'/summary')->assertForbidden();
        $signature = app(CryptoService::class)->signTicket($c->ma_ve_uuid, $c->ma_tai_khoan, $event->getKey());
        $c->update(['chu_ky_hmac' => $signature]);
        $this->postJson('/api/attendance/staff-scan', ['ma_su_kien' => $event->getKey(), 'che_do_quet' => 'CHECK_IN',
            'chuoi_qr_ve' => "CEH1.{$c->ma_ve_uuid}.{$c->ma_tai_khoan}.{$event->getKey()}.{$signature}"])->assertForbidden();
        $this->assertSame('DaDangKy', $c->fresh()->trang_thai);
    }
}
