<?php

namespace Tests\Feature;

use App\Exceptions\BusinessException;
use App\Models\DangKy;
use App\Models\SuKien;
use App\Models\User;
use App\Services\CryptoService;
use App\Services\DrlService;
use App\Services\FeedbackService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class BoundaryConcurrencyTest extends TestCase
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
            DB::table('danh_gia_feedback')->where('ma_su_kien', $this->eventId)->delete();
            DB::table('nhat_ky_kiem_duyet')->where('ma_su_kien', $this->eventId)->delete();
            DB::table('dang_ky')->where('ma_su_kien', $this->eventId)->delete();
            DB::table('su_kien')->where('ma_su_kien', $this->eventId)->delete();
        }
        if ($this->studentId) {
            DB::table('tai_khoan')->where('ma_tai_khoan', $this->studentId)->delete();
        }
        parent::tearDown();
    }

    private function fixture(bool $grace): DangKy
    {
        $student = User::where('loai_tai_khoan', 'SinhVien')->firstOrFail()->replicate();
        $student->email = 'race-'.Str::uuid().'@gm.uit.edu.vn';
        $student->mssv = (string) random_int(70000000, 79999999);
        $student->save();
        $this->studentId = $student->getKey();
        $event = SuKien::firstOrFail()->replicate();
        $event->fill([
            'ten_su_kien' => 'Boundary race '.Str::uuid(), 'trang_thai' => 'COMPLETED',
            'thoi_gian_bat_dau' => now()->subHours(74), 'thoi_gian_ket_thuc' => now()->subHours(72),
            'da_chot_drl' => false, 'thoi_gian_chot_drl' => null,
            'cong_check_in_mo' => false, 'cong_check_out_mo' => false,
        ])->save();
        $this->eventId = $event->getKey();
        $uuid = (string) Str::uuid();

        return DangKy::create([
            'ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $student->getKey(),
            'ma_ve_uuid' => $uuid, 'chu_ky_hmac' => app(CryptoService::class)->signTicket($uuid, $student->getKey(), $event->getKey()),
            'trang_thai' => 'DaCheckOut', 'da_check_in' => true, 'da_check_out' => true,
            'thoi_gian_check_in' => $event->thoi_gian_bat_dau, 'thoi_gian_check_out' => $event->thoi_gian_ket_thuc,
            'ti_le_drl' => 1, 'tham_gia_tron_ven' => true,
            'han_an_han_feedback' => $grace ? now()->addHour() : null,
        ]);
    }

    private function race(DangKy $ticket, array $operations): array
    {
        $adminId = User::where('loai_tai_khoan', 'Admin')->value('ma_tai_khoan');
        DB::purge();
        $workers = [];
        foreach ($operations as $operation) {
            [$parent, $child] = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
            $pid = pcntl_fork();
            $this->assertNotSame(-1, $pid);
            if ($pid === 0) {
                fclose($parent);
                foreach ($workers as [$socket]) {
                    fclose($socket);
                }
                fwrite($child, "ready\n");
                fgets($child);
                try {
                    match ($operation) {
                        'submit' => app(FeedbackService::class)->submitFeedback($ticket->ma_su_kien, $ticket->ma_tai_khoan, [
                            'diem_noi_dung' => 5, 'diem_dien_gia' => 4, 'diem_to_chuc' => 5,
                        ]),
                        'grant' => app(FeedbackService::class)->grantGrace($ticket->getKey(), 'Cứu xét khảo sát sau hạn', $adminId),
                        'lock' => app(DrlService::class)->lockDrl(User::findOrFail($adminId), $ticket->ma_su_kien),
                    };
                    $result = 'OK';
                } catch (BusinessException $exception) {
                    $result = $exception->getErrorCode();
                } catch (\Throwable $exception) {
                    $result = get_class($exception).':'.$exception->getMessage();
                }
                fwrite($child, json_encode($result)."\n");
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

        return $results;
    }

    public function test_concurrent_feedback_and_lock_never_change_locked_results(): void
    {
        $ticket = $this->fixture(true);
        $results = $this->race($ticket, ['submit', 'lock']);
        $this->assertSame('OK', $results[0]);
        $this->assertContains($results[1], ['OK', 'FEEDBACK_GRACE_ACTIVE']);
        $this->assertTrue($ticket->fresh()->da_feedback);
        $this->assertSame(1, DB::table('danh_gia_feedback')->where('ma_dang_ky', $ticket->getKey())->count());
    }

    public function test_concurrent_grace_and_lock_cannot_leave_active_grace_on_a_locked_event(): void
    {
        $ticket = $this->fixture(false);
        $results = $this->race($ticket, ['grant', 'lock']);
        $this->assertContains($results[0], ['OK', 'DRL_LOCKED']);
        $this->assertContains($results[1], ['OK', 'FEEDBACK_GRACE_ACTIVE']);
        $this->assertContains('OK', $results);
        $this->assertFalse($ticket->fresh()->han_an_han_feedback !== null && SuKien::findOrFail($ticket->ma_su_kien)->da_chot_drl);
    }

    public function test_concurrent_duplicate_feedback_creates_one_record(): void
    {
        $ticket = $this->fixture(true);
        $results = $this->race($ticket, ['submit', 'submit']);
        sort($results);
        $this->assertSame(['FEEDBACK_ALREADY_SUBMITTED', 'OK'], $results);
        $this->assertSame(1, DB::table('danh_gia_feedback')->where('ma_dang_ky', $ticket->getKey())->count());
    }
}
