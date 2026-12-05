<?php

namespace Tests\Feature;

use App\Models\ChungNhan;
use App\Models\DangKy;
use App\Models\DatPhong;
use App\Models\SuKien;
use App\Models\User;
use App\Services\CertificateService;
use App\Services\CryptoService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class CoreUatAuditRegressionTest extends TestCase
{
    private ?int $eventId = null;

    private ?int $studentId = null;

    public function beginDatabaseTransaction(): void
    {
        $this->assertSame('ceh_test', DB::getDatabaseName());
    }

    protected function tearDown(): void
    {
        DB::purge();
        if ($this->eventId) {
            $ids = DB::table('dang_ky')->where('ma_su_kien', $this->eventId)->pluck('ma_dang_ky');
            DB::table('chung_nhan')->whereIn('ma_dang_ky', $ids)->delete();
            DB::table('danh_gia_feedback')->where('ma_su_kien', $this->eventId)->delete();
            DB::table('dang_ky')->where('ma_su_kien', $this->eventId)->delete();
            DB::table('dat_phong')->where('ma_su_kien', $this->eventId)->delete();
            DB::table('su_kien')->where('ma_su_kien', $this->eventId)->delete();
        }
        if ($this->studentId) {
            DB::table('tai_khoan')->where('ma_tai_khoan', $this->studentId)->delete();
        }
        parent::tearDown();
    }

    private function eligibleTicket(): DangKy
    {
        $student = User::where('loai_tai_khoan', 'SinhVien')->firstOrFail()->replicate();
        $student->fill(['email' => 'audit-'.Str::uuid().'@gm.uit.edu.vn', 'mssv' => (string) random_int(71000000, 71999999), 'ho_ten' => 'Nguyễn Văn Kiểm Thử'])->save();
        $this->studentId = $student->getKey();
        $event = SuKien::firstOrFail()->replicate();
        $event->fill(['ten_su_kien' => 'CORE18 automated '.Str::uuid(), 'ngay_cong_bo' => now()->subDays(3), 'thoi_gian_bat_dau' => now()->subHours(4), 'thoi_gian_ket_thuc' => now()->subHours(2), 'trang_thai' => 'COMPLETED', 'da_chot_drl' => false, 'thoi_gian_chot_drl' => null])->save();
        $this->eventId = $event->getKey();
        $uuid = (string) Str::uuid();

        $ticket = DangKy::create(['ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $student->getKey(), 'ma_ve_uuid' => $uuid, 'chu_ky_hmac' => app(CryptoService::class)->signTicket($uuid, $student->getKey(), $event->getKey()), 'trang_thai' => 'DaCheckOut', 'da_check_in' => true, 'da_check_out' => true, 'thoi_gian_check_in' => $event->thoi_gian_bat_dau, 'thoi_gian_check_out' => $event->thoi_gian_ket_thuc, 'tham_gia_tron_ven' => true, 'ti_le_drl' => 1, 'da_feedback' => true, 'du_dieu_kien_drl' => true]);
        DB::table('danh_gia_feedback')->insert(['ma_dang_ky' => $ticket->getKey(), 'ma_su_kien' => $event->getKey(), 'diem_noi_dung' => 5, 'diem_dien_gia' => 4, 'diem_to_chuc' => 5, 'thoi_gian_gui' => now()]);

        $this->assertSame('COMPLETED', $ticket->fresh()->suKien->trang_thai);
        $this->assertTrue($ticket->fresh()->canReceiveCertificate());
        $this->assertTrue($ticket->feedback()->where('ma_su_kien', $event->getKey())->exists());
        $this->assertSame(120, $ticket->participationResult()['thoi_luong_tham_du_phut']);

        return $ticket;
    }

    public function test_room_availability_normalizes_equivalent_utc_and_vietnam_inputs(): void
    {
        $start = now()->addDays(20)->startOfHour();
        $end = $start->copy()->addHours(2);
        $event = SuKien::firstOrFail()->replicate();
        $event->fill(['ten_su_kien' => 'CORE18 UTC '.Str::uuid(), 'ngay_cong_bo' => now()->subDay(), 'thoi_gian_bat_dau' => $start, 'thoi_gian_ket_thuc' => $end, 'trang_thai' => 'PUBLISHED', 'da_chot_drl' => false, 'thoi_gian_chot_drl' => null])->save();
        $this->eventId = $event->getKey();
        DatPhong::create(['ma_su_kien' => $event->getKey(), 'ma_phong' => $event->ma_phong, 'thoi_gian_bat_dau' => $start, 'thoi_gian_ket_thuc' => $end, 'trang_thai' => 'CONFIRMED']);
        $actor = User::where('loai_tai_khoan', 'Admin')->firstOrFail();
        foreach (['Asia/Ho_Chi_Minh', 'UTC'] as $timezone) {
            $this->actingAs($actor)->postJson('/api/v1/rooms/'.$event->ma_phong.'/availability', ['thoi_gian_bat_dau' => $start->copy()->setTimezone($timezone)->toIso8601String(), 'thoi_gian_ket_thuc' => $end->copy()->setTimezone($timezone)->toIso8601String()])
                ->assertOk()->assertJsonPath('data.kha_dung', false);
        }
    }

    public function test_certificate_pdf_contains_a_parseable_trailer(): void
    {
        $ticket = $this->eligibleTicket();
        $service = app(CertificateService::class);
        $cert = $service->issueOrGetCertificate($ticket->getKey(), $ticket->ma_tai_khoan)['certificate'];
        $this->assertMatchesRegularExpression('/trailer\s*<</', $service->generatePdf($cert), 'PDF requires real whitespace after trailer.');
    }

    public function test_certificate_pdf_embeds_a_real_qr_graphic(): void
    {
        $ticket = $this->eligibleTicket();
        $service = app(CertificateService::class);
        $cert = $service->issueOrGetCertificate($ticket->getKey(), $ticket->ma_tai_khoan)['certificate'];
        file_put_contents(storage_path('app/core18-fix-full-certificate.pdf'), $service->generatePdf($cert));
        $pdf = $service->generatePdf($cert);
        preg_match_all('/stream\r?\n(.*?)\r?\nendstream/s', $pdf, $streams);
        $content = '';
        foreach ($streams[1] as $stream) {
            $content .= @zlib_decode($stream) ?: $stream;
        }
        $this->assertTrue((bool) preg_match('/\bre\s+[fF]\b|\bDo\b|\bl\s+h\s+f/', $content), 'QR must render vector modules. Rendered-page decoding is additionally checked by the PDF artifact harness.');
    }

    public function test_concurrent_certificate_requests_are_idempotent_without_server_error(): void
    {
        $ticket = $this->eligibleTicket();
        DB::purge();
        $workers = [];
        foreach ([1, 2] as $index) {
            [$parent, $child] = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
            $pid = pcntl_fork();
            $this->assertNotSame(-1, $pid);
            if ($pid === 0) {
                fclose($parent);
                foreach ($workers as [$socket]) {
                    fclose($socket);
                }
                DB::reconnect();
                fwrite($child, "ready\n");
                fgets($child);
                try {
                    $result = app(CertificateService::class)->issueOrGetCertificate($ticket->getKey(), $ticket->ma_tai_khoan);
                    $answer = ['status' => 'OK', 'id' => $result['certificate']->getKey(), 'hash' => $result['certificate']->ma_hash];
                } catch (\Throwable $exception) {
                    $answer = ['status' => get_class($exception)];
                }
                fwrite($child, json_encode($answer)."\n");
                exit(0);
            }
            fclose($child);
            stream_set_timeout($parent, 15);
            $workers[] = [$parent, $pid];
        }
        foreach ($workers as [$socket]) {
            $this->assertSame("ready\n", fgets($socket));
        }
        foreach ($workers as [$socket]) {
            fwrite($socket, "go\n");
        }
        $results = [];
        foreach ($workers as [$socket, $pid]) {
            $results[] = json_decode(fgets($socket), true, flags: JSON_THROW_ON_ERROR);
            fclose($socket);
            pcntl_waitpid($pid, $status);
            $this->assertSame(0, pcntl_wexitstatus($status));
        }
        DB::purge();
        $this->assertSame(1, ChungNhan::where('ma_dang_ky', $ticket->getKey())->count());
        $this->assertSame(['OK', 'OK'], array_column($results, 'status'), json_encode($results));
        $this->assertSame($results[0]['id'], $results[1]['id']);
        $this->assertSame($results[0]['hash'], $results[1]['hash']);
    }
}
