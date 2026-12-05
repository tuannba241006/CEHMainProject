<?php

namespace Tests\Feature;

use App\Exceptions\BusinessException;
use App\Models\DangKy;
use App\Models\HangDoiWaitlist;
use App\Models\SuKien;
use App\Models\User;
use App\Services\BookingService;
use App\Services\EventEmergencyService;
use App\Services\TicketCancellationService;
use App\Services\WaitlistService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Tests\TestCase;

class Core18FixConcurrencyTest extends TestCase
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
            foreach (['nhat_ky_kiem_duyet', 'hang_doi_waitlist', 'dang_ky', 'dat_phong'] as $table) {
                DB::table($table)->where('ma_su_kien', $this->eventId)->delete();
            }
            DB::table('su_kien')->where('ma_su_kien', $this->eventId)->delete();
        }
        if ($this->studentId) {
            DB::table('thong_bao')->where('ma_tai_khoan', $this->studentId)->delete();
            DB::table('tai_khoan')->where('ma_tai_khoan', $this->studentId)->delete();
        }
        parent::tearDown();
    }

    private function arrange(): array
    {
        $host = User::where('loai_tai_khoan', 'ToChuc')->whereNotNull('ma_don_vi_to_chuc')->firstOrFail();
        $student = User::where('loai_tai_khoan', 'SinhVien')->firstOrFail()->replicate();
        $student->fill(['email' => 'fix-'.Str::uuid().'@gm.uit.edu.vn', 'mssv' => (string) random_int(72000000, 72999999)])->save();
        $this->studentId = $student->getKey();
        $event = SuKien::firstOrFail()->replicate();
        $event->fill(['ten_su_kien' => 'CORE18FIX concurrency '.Str::uuid(), 'ma_don_vi_to_chuc' => $host->ma_don_vi_to_chuc,
            'trang_thai' => 'PUBLISHED', 'ngay_cong_bo' => now()->subDay(), 'thoi_gian_bat_dau' => now()->addHours(8), 'thoi_gian_ket_thuc' => now()->addHours(10),
            'khong_gioi_han_slot' => false, 'so_luong_toi_da' => 1, 'so_ve_con_lai' => 1, 'so_slot_dong_bang' => 0, 'da_chot_drl' => false])->save();
        $this->eventId = $event->getKey();
        $this->assertTrue($student->isSinhVien() && $student->hoat_dong);
        $this->assertSame($host->ma_don_vi_to_chuc, $event->ma_don_vi_to_chuc);
        $this->assertTrue(now()->lt($event->thoi_gian_bat_dau->copy()->subHours(4)));

        return [$host, $student, $event];
    }

    public function test_cancel_with_booking_preserves_inventory(): void
    {
        $this->compete('book');
    }

    public function test_cancel_with_offer_claim_preserves_inventory(): void
    {
        $this->compete('claim');
    }

    public function test_cancel_with_expiry_job_does_not_double_return_inventory(): void
    {
        $this->compete('expire');
    }

    private function compete(string $action): void
    {
        [$host, $student, $event] = $this->arrange();
        $entry = null;
        if ($action !== 'book') {
            $event->update(['so_ve_con_lai' => 0]);
            $entry = HangDoiWaitlist::create(['ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $student->getKey(),
                'so_thu_tu' => 1, 'trang_thai' => 'OFFERED', 'thoi_gian_dang_ky' => now()->subHours(2),
                'han_chot_xac_nhan' => $action === 'expire' ? now()->subSecond() : now()->addHour()]);
            $this->assertSame('OFFERED', $entry->fresh()->trang_thai);
            $this->assertSame($student->getKey(), $entry->ma_tai_khoan);
        }
        $this->assertSame(1, $event->fresh()->so_ve_con_lai + HangDoiWaitlist::where('ma_su_kien', $event->getKey())->where('trang_thai', 'OFFERED')->count());
        DB::purge();
        $workers = [];
        foreach (['cancel', $action] as $operation) {
            [$parent, $child] = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
            $pid = pcntl_fork();
            $this->assertNotSame(-1, $pid);
            if ($pid === 0) {
                fclose($parent);
                foreach ($workers as [$socket]) {
                    fclose($socket);
                }
                DB::purge();
                Mail::fake();
                fwrite($child, json_encode(['ready' => true, 'connection' => DB::selectOne('SELECT CONNECTION_ID() AS id')->id])."\n");
                fgets($child);
                try {
                    match ($operation) {
                        'cancel' => app(EventEmergencyService::class)->emergencyCancel($host, $event->getKey(), 'Hủy để kiểm tra tương tranh'),
                        'book' => app(BookingService::class)->bookTicket($student->getKey(), $event->getKey()),
                        'claim' => app(WaitlistService::class)->claimOffer($entry->getKey(), $student),
                        'expire' => app(WaitlistService::class)->expireOffer(),
                    };
                    $result = 'OK';
                } catch (BusinessException) {
                    $result = 'BUSINESS_REJECTION';
                } catch (\Throwable $exception) {
                    $result = get_class($exception);
                }
                fwrite($child, json_encode(['operation' => $operation, 'status' => $result])."\n");
                exit(0);
            }
            fclose($child);
            stream_set_timeout($parent, 20);
            $workers[] = [$parent, $pid];
        }
        $connections = [];
        foreach ($workers as [$socket]) {
            $ready = json_decode(fgets($socket), true, flags: JSON_THROW_ON_ERROR);
            $this->assertTrue($ready['ready']);
            $connections[] = $ready['connection'];
        }
        $this->assertCount(2, array_unique($connections));
        foreach ($workers as [$socket]) {
            fwrite($socket, "go\n");
        }
        foreach ($workers as [$socket, $pid]) {
            $answer = json_decode(fgets($socket), true, flags: JSON_THROW_ON_ERROR);
            $this->assertContains($answer['status'], ['OK', 'BUSINESS_REJECTION'], json_encode($answer));
            if ($answer['operation'] === 'cancel') {
                $this->assertSame('OK', $answer['status']);
            }
            fclose($socket);
            pcntl_waitpid($pid, $status);
            $this->assertSame(0, pcntl_wexitstatus($status));
        }
        DB::purge();
        $fresh = $event->fresh();
        $this->assertSame('CANCELLED', $fresh->trang_thai);
        $this->assertSame(1, $fresh->so_luong_toi_da);
        $this->assertSame(1, $fresh->so_ve_con_lai);
        $this->assertSame(0, $fresh->so_slot_dong_bang);
        $this->assertSame(0, DangKy::where('ma_su_kien', $event->getKey())->whereIn('trang_thai', ['DaDangKy', 'DaCheckIn', 'DaCheckOut'])->count());
        $this->assertSame(0, HangDoiWaitlist::where('ma_su_kien', $event->getKey())->where('trang_thai', 'OFFERED')->count());
    }

    public function test_rollback_sends_no_mail_then_commit_sends_confirmation_once(): void
    {
        config(['mail.default' => 'array', 'queue.default' => 'sync']);
        Mail::purge();
        [$host, $student, $event] = $this->arrange();
        $ticket = app(BookingService::class)->bookTicket($student->getKey(), $event->getKey());
        Mail::purge('array');
        $transport = Mail::mailer('array')->getSymfonyTransport();
        $this->assertSame('DaDangKy', $ticket->fresh()->trang_thai);
        $this->assertSame(0, $event->fresh()->so_ve_con_lai);
        $this->assertCount(0, $transport->messages());
        DB::beginTransaction();
        app(TicketCancellationService::class)->cancelTicket($ticket->getKey(), $student, 'Trùng lịch kiểm tra');
        $this->assertCount(0, $transport->messages());
        DB::rollBack();
        $this->assertSame('DaDangKy', $ticket->fresh()->trang_thai);
        $this->assertSame(0, $event->fresh()->so_ve_con_lai);
        $this->assertCount(0, $transport->messages());
        app(TicketCancellationService::class)->cancelTicket($ticket->getKey(), $student, 'Trùng lịch kiểm tra');
        $this->assertSame('DaHuy', $ticket->fresh()->trang_thai);
        $this->assertCount(1, Mail::mailer('array')->getSymfonyTransport()->messages(), json_encode([
            'mail' => config('mail.default'), 'queue' => config('queue.default'), 'level' => DB::transactionLevel(),
            'mailer' => get_class(Mail::getFacadeRoot()), 'initial_transport' => spl_object_id($transport),
            'current_transport' => spl_object_id(Mail::mailer('array')->getSymfonyTransport()),
        ]));
    }
}
