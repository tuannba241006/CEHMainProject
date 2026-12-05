<?php

namespace Tests\Feature;

use App\Exceptions\BusinessException;
use App\Models\DangKy;
use App\Models\DonViToChuc;
use App\Models\HangDoiWaitlist;
use App\Models\SuKien;
use App\Models\User;
use App\Services\CryptoService;
use App\Services\EventProposalService;
use App\Services\KioskSessionService;
use App\Services\StaffScanService;
use App\Services\WaitlistService;
use Carbon\Carbon;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Tests\TestCase;

class Core18RerunRaceTest extends TestCase
{
    private array $events = [];

    private array $users = [];

    public function beginDatabaseTransaction(): void
    {
        $this->assertSame('ceh_test', DB::getDatabaseName());
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        DB::purge();
        foreach (['nhat_ky_kiem_duyet', 'su_kien_dong_to_chuc', 'dat_phong', 'hang_doi_waitlist', 'dang_ky', 'su_kien'] as $table) {
            DB::table($table)->whereIn('ma_su_kien', $this->events)->delete();
        }
        DB::table('thong_bao')->where('noi_dung', 'like', '%CORE18R-RACE%')->delete();
        DB::table('tai_khoan')->whereIn('ma_tai_khoan', $this->users)->delete();
        parent::tearDown();
    }

    private function event(array $changes = []): SuKien
    {
        Carbon::setTestNow(Carbon::parse('2026-12-05 12:00:00'));
        $event = SuKien::firstOrFail()->replicate();
        $event->fill(array_merge(['ten_su_kien' => 'CORE18R-RACE '.Str::uuid(), 'trang_thai' => 'PUBLISHED',
            'thoi_gian_bat_dau' => now()->addHours(8), 'thoi_gian_ket_thuc' => now()->addHours(10),
            'ngay_cong_bo' => now()->subDay(), 'khong_gioi_han_slot' => false, 'so_luong_toi_da' => 1,
            'so_ve_con_lai' => 0, 'so_slot_dong_bang' => 0, 'da_chot_drl' => false,
            'cong_check_in_mo' => false, 'cong_check_out_mo' => false, 'da_dong_cong_thu_cong' => false,
            'thoi_gian_ket_thuc_thuc_te' => null], $changes))->save();
        $this->events[] = $event->getKey();

        return $event;
    }

    private function user(string $role, ?int $unit = null): User
    {
        $user = User::where('loai_tai_khoan', $role)->firstOrFail()->replicate();
        $user->fill(['email' => 'core18r-race-'.Str::uuid().'@example.test',
            'mssv' => $role === 'SinhVien' ? (string) random_int(81000000, 81999999) : null,
            'ma_don_vi_to_chuc' => $unit, 'hoat_dong' => true])->save();
        $this->users[] = $user->getKey();

        return $user;
    }

    /** Two independent DB connections wait at a ready/go barrier; an optional first worker holds the event lock. */
    private function race(int $eventId, array $operations, bool $holdFirst = false, bool $pauseFirstLock = false): array
    {
        DB::purge();
        $workers = [];
        foreach ($operations as $index => $operation) {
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
                if ($holdFirst && $index === 0) {
                    DB::beginTransaction();
                    SuKien::lockForUpdate()->findOrFail($eventId);
                }
                fwrite($child, json_encode(['ready' => true, 'connection' => DB::selectOne('SELECT CONNECTION_ID() AS id')->id])."\n");
                fgets($child);
                $lockTrace = [];
                DB::listen(function ($query) use (&$lockTrace, $pauseFirstLock): void {
                    if (str_contains(strtolower($query->sql), 'for update')) {
                        preg_match('/from \x60([^\x60]+)\x60/', $query->sql, $match);
                        $lockTrace[] = $match[1] ?? 'unknown';
                        if ($pauseFirstLock && count($lockTrace) === 1) {
                            usleep(300000);
                        }
                    }
                });
                try {
                    $value = $operation();
                    if ($pauseFirstLock) {
                        Mail::assertNothingSent();
                    }
                    $result = is_array($value) && ! empty($value['error']) ? $value['error']['code'] : 'OK';
                } catch (BusinessException $e) {
                    $result = $e->getErrorCode();
                } catch (\Throwable $e) {
                    $result = get_class($e).($e instanceof QueryException ? ':'.implode(':', array_slice($e->errorInfo, 0, 2)) : '');
                }
                if ($holdFirst && $index === 0) {
                    DB::commit();
                }
                fwrite($child, json_encode(['result' => $result, 'locks' => $lockTrace])."\n");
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
        foreach (array_reverse($workers) as [$socket]) {
            fwrite($socket, "go\n");
        }
        $results = [];
        $traces = [];
        foreach ($workers as [$socket, $pid]) {
            $message = json_decode(fgets($socket), true, flags: JSON_THROW_ON_ERROR);
            $results[] = $message['result'];
            $traces[] = $message['locks'];
            fclose($socket);
            pcntl_waitpid($pid, $status);
            $this->assertSame(0, pcntl_wexitstatus($status));
        }
        DB::purge();
        fwrite(STDOUT, json_encode(['barrier' => true, 'connections' => $connections, 'results' => $results, 'lock_traces' => $traces])."\n");

        return $results;
    }

    public function test_two_cohosts_reach_consensus_with_real_workers(): void
    {
        $event = $this->event(['trang_thai' => 'WAITING_COHOST_CONFIRM']);
        $units = DonViToChuc::where('ma_don_vi_to_chuc', '!=', $event->ma_don_vi_to_chuc)->where('hoat_dong', true)->limit(2)->pluck('ma_don_vi_to_chuc');
        $a = $this->user('ToChuc', $units[0]);
        $b = $this->user('ToChuc', $units[1]);
        foreach ($units as $unit) {
            DB::table('su_kien_dong_to_chuc')->insert(['ma_su_kien' => $event->getKey(), 'ma_don_vi_to_chuc' => $unit, 'trang_thai_xac_nhan' => 'CHO_XAC_NHAN']);
        }
        DB::table('dat_phong')->insert(['ma_su_kien' => $event->getKey(), 'ma_phong' => $event->ma_phong, 'thoi_gian_bat_dau' => $event->thoi_gian_bat_dau, 'thoi_gian_ket_thuc' => $event->thoi_gian_ket_thuc, 'trang_thai' => 'PENDING', 'han_giu_cho_tam' => now()->addHours(48)]);
        $results = $this->race($event->getKey(), [fn () => app(EventProposalService::class)->respondInvitation($a, $event->getKey(), 'DONG_Y'), fn () => app(EventProposalService::class)->respondInvitation($b, $event->getKey(), 'DONG_Y')]);
        $this->assertSame(['OK', 'OK'], $results);
        $this->assertContains($event->fresh()->trang_thai, ['PENDING_FACULTY', 'PENDING_ADMIN']);
        $this->assertSame(2, DB::table('nhat_ky_kiem_duyet')->where('ma_su_kien', $event->getKey())->where('hanh_dong', 'COHOST_ACCEPT')->count());
        $this->assertNull(DB::table('dat_phong')->where('ma_su_kien', $event->getKey())->value('han_giu_cho_tam'));
    }

    public function test_expired_claim_races_scheduler_without_double_return(): void
    {
        for ($round = 1; $round <= 10; $round++) {
            $event = $this->event();
            $student = $this->user('SinhVien');
            $entry = HangDoiWaitlist::create(['ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $student->getKey(), 'so_thu_tu' => 1, 'trang_thai' => 'OFFERED', 'thoi_gian_dang_ky' => now()->subHour(), 'han_chot_xac_nhan' => now()]);
            $results = $this->race($event->getKey(), [fn () => app(WaitlistService::class)->claimOffer($entry->getKey(), $student), fn () => app(WaitlistService::class)->expireOffer()], pauseFirstLock: true);
            $this->assertSame('EXPIRED', $entry->fresh()->trang_thai);
            $this->assertSame(1, $event->fresh()->so_ve_con_lai);
            $this->assertSame(0, DangKy::where('ma_su_kien', $event->getKey())->count());
            app(WaitlistService::class)->expireOffer();
            $this->assertSame(1, $event->fresh()->so_ve_con_lai);
            fwrite(STDOUT, json_encode(['event' => $event->getKey(), 'entry_state' => $entry->fresh()->trang_thai, 'public_slots' => $event->fresh()->so_ve_con_lai, 'tickets' => DangKy::where('ma_su_kien', $event->getKey())->count(), 'repeated_job_returned_once' => true])."\n");
            $this->assertSame(0, DB::table('thong_bao')->where('noi_dung', 'like', '%'.$event->ten_su_kien.'%')->count());
            $this->assertSame('OK', $results[1]);
            $this->assertContains($results[0], ['OFFER_EXPIRED', 'INVALID_STATE_TRANSITION']);
        }
    }

    public function test_close_gate_serializes_with_scan_in_both_lock_orders(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-05 12:00:00'));
        foreach ([true, false] as $closeFirst) {
            $event = $this->event(['trang_thai' => 'HAPPENING', 'thoi_gian_bat_dau' => now()->subMinutes(20), 'thoi_gian_ket_thuc' => now()->addMinutes(40), 'cong_check_in_mo' => true]);
            $host = $this->user('ToChuc', $event->ma_don_vi_to_chuc);
            $student = $this->user('SinhVien');
            $uuid = (string) Str::uuid();
            $signature = app(CryptoService::class)->signTicket($uuid, $student->getKey(), $event->getKey());
            $ticket = DangKy::create(['ma_su_kien' => $event->getKey(), 'ma_tai_khoan' => $student->getKey(), 'ma_ve_uuid' => $uuid, 'chu_ky_hmac' => $signature, 'trang_thai' => 'DaDangKy', 'thoi_gian_dang_ky' => now()->subDay()]);
            $close = fn () => app(KioskSessionService::class)->closeGates($event, $host);
            $scan = fn () => app(StaffScanService::class)->scan($host, ['ma_su_kien' => $event->getKey(), 'che_do_quet' => 'CHECK_IN', 'chuoi_qr_ve' => "CEH1.{$uuid}.{$student->getKey()}.{$event->getKey()}.{$signature}"]);
            $results = $this->race($event->getKey(), $closeFirst ? [$close, $scan] : [$scan, $close], true);
            $this->assertSame('OK', $results[0]);
            $this->assertSame($closeFirst ? 'GATE_CLOSED' : 'OK', $results[1]);
            $this->assertSame($closeFirst ? 'DaDangKy' : 'DaCheckIn', $ticket->fresh()->trang_thai);
            $this->assertFalse($event->fresh()->cong_check_in_mo);
        }
    }
}
