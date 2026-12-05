<?php

namespace App\Services;

use App\Exceptions\BusinessException;
use App\Http\Resources\KioskStateResource;
use App\Models\NhatKyKiemDuyet;
use App\Models\PhienKiosk;
use App\Models\SuKien;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class KioskSessionService
{
    public const CODE_PERIOD_SECONDS = 10;

    public const CODE_GRACE_SECONDS = 2;

    private const MANUAL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

    public function __construct(protected AttendanceGateService $gates) {}

    public function status(SuKien $event, User $actor): SuKien
    {
        $this->assertHost($event, $actor);

        return $this->gates->reconcile($event);
    }

    public function start(SuKien $event, User $actor, Request $request): PhienKiosk
    {
        $this->assertHost($event, $actor);
        $event = $this->gates->reconcile($event);

        return DB::transaction(function () use ($event, $actor, $request) {
            $event = SuKien::lockForUpdate()->findOrFail($event->getKey());
            $this->gates->assertOperable($event);
            $token = 'kiosk_live_'.bin2hex(random_bytes(24));
            $session = PhienKiosk::create([
                'ma_su_kien' => $event->ma_su_kien,
                'nguoi_kich_hoat' => $actor->ma_tai_khoan,
                'kiosk_token_hash' => hash('sha256', $token),
                'totp_secret' => $this->base32Encode(random_bytes(20)),
                'ip_address' => $request->ip(),
                'user_agent' => substr((string) $request->userAgent(), 0, 500),
                'thoi_gian_bat_dau' => now(),
                'thoi_gian_het_han' => $event->thoi_gian_ket_thuc->copy()->addMinutes(15),
            ]);
            $session->kiosk_token = $token;
            $session->setRelation('suKien', $event);

            return $session;
        });
    }

    public function resolveToken(?string $token): PhienKiosk
    {
        $session = $token ? PhienKiosk::with('suKien')->where('kiosk_token_hash', hash('sha256', $token))->first() : null;
        if ($session) {
            $session->setRelation('suKien', $this->gates->reconcile($session->suKien));
            $session->refresh();
        }
        if (! $session || $session->da_thu_hoi || now()->gte($session->thoi_gian_het_han)) {
            throw new BusinessException('KIOSK_TOKEN_INVALID', 'Phiên trình chiếu không còn hiệu lực.', null, 401);
        }

        return $session;
    }

    public function totp(PhienKiosk $session): array
    {
        $now = now();
        $counter = intdiv($now->timestamp, self::CODE_PERIOD_SECONDS);
        $expires = Carbon::createFromTimestamp(($counter + 1) * self::CODE_PERIOD_SECONDS, config('app.timezone'));
        $event = $session->suKien;
        $mode = $event->cong_check_out_mo ? 'OUT' : ($event->cong_check_in_mo ? 'IN' : 'CLOSED');
        $code = $this->manualCode($session, $mode, $counter);
        $payload = "CEH2K.{$event->getKey()}.{$session->getKey()}.{$mode}.{$counter}";

        return [
            ...(new KioskStateResource($event))->resolve(),
            'ma_phien_kiosk' => (int) $session->getKey(),
            'thoi_gian_het_han' => $session->thoi_gian_het_han->toIso8601String(),
            'ma_su_kien' => (int) $event->ma_su_kien,
            'ten_su_kien' => $event->ten_su_kien,
            'che_do_hien_tai' => $event->cong_check_out_mo ? 'CHECK_OUT' : ($event->cong_check_in_mo ? 'CHECK_IN' : 'DONG'),
            'cong_check_in_mo' => (bool) $event->cong_check_in_mo,
            'cong_check_out_mo' => (bool) $event->cong_check_out_mo,
            'totp_code' => $code,
            'manual_code' => $code,
            'qr_payload' => $payload.'.'.$this->signature($session, $payload),
            'chu_ky_giay' => self::CODE_PERIOD_SECONDS,
            'het_han_luc' => $expires->toIso8601String(),
            'expires_in_seconds' => max(1, $expires->timestamp - $now->timestamp),
        ];
    }

    public function verifyTotp(int $eventId, string $code, bool $checkOut = false): PhienKiosk
    {
        $now = now();
        $sessions = PhienKiosk::where('ma_su_kien', $eventId)->where('da_thu_hoi', false)->where('thoi_gian_het_han', '>', $now)->get();
        $counter = intdiv($now->timestamp, self::CODE_PERIOD_SECONDS);
        $counters = [$counter];
        // Only compensate for a request in flight, never a whole previous period.
        if ($now->getTimestampMs() < ($counter * self::CODE_PERIOD_SECONDS + self::CODE_GRACE_SECONDS) * 1000) {
            $counters[] = $counter - 1;
        }
        $mode = $checkOut ? 'OUT' : 'IN';
        foreach ($sessions as $session) {
            foreach ($counters as $candidate) {
                $payload = "CEH2K.{$eventId}.{$session->getKey()}.{$mode}.{$candidate}";
                $expected = str_starts_with($code, 'CEH2K.')
                    ? $payload.'.'.$this->signature($session, $payload)
                    : $this->manualCode($session, $mode, $candidate);
                if (hash_equals($expected, $code)) {
                    return $session;
                }
            }
        }

        throw new BusinessException('TOTP_INVALID', 'Mã điểm danh không hợp lệ hoặc đã hết hạn. Vui lòng quét hoặc nhập mã mới đang chiếu.', null, 400);
    }

    public function openCheckIn(SuKien $event, User $actor): SuKien
    {
        $this->assertHost($event, $actor);
        $this->gates->reconcile($event);

        DB::transaction(function () use ($event, $actor): void {
            $event = SuKien::lockForUpdate()->findOrFail($event->getKey());
            $this->gates->assertOperable($event);
            if ($this->gates->hasCheckoutStarted($event)) {
                throw new BusinessException('CHECKIN_PHASE_ENDED', 'Check-in đã kết thúc vì sự kiện đã chuyển sang Check-out. Vui lòng dùng chức năng điều chỉnh điểm danh nếu cần cứu xét.', null, 409);
            }
            if (now()->lt($event->thoi_gian_bat_dau->copy()->subMinutes(30))) {
                throw new BusinessException('GATE_CLOSED', 'Cổng Check-in chỉ được phép mở từ 30 phút trước thời gian bắt đầu sự kiện.', null, 409);
            }
            if (! $event->cong_check_in_mo) {
                $firstOpening = $event->thoi_gian_mo_cong_check_in === null;
                $event->update([
                    'cong_check_in_mo' => true, 'da_dong_cong_thu_cong' => false,
                    'thoi_gian_mo_cong_check_in' => $event->thoi_gian_mo_cong_check_in ?? now(),
                ]);
                if ($firstOpening) {
                    NhatKyKiemDuyet::create(['ma_su_kien' => $event->ma_su_kien, 'nguoi_thuc_hien' => $actor->ma_tai_khoan, 'hanh_dong' => 'OPEN_CHECKIN_GATE', 'trang_thai_truoc' => $event->trang_thai, 'trang_thai_sau' => $event->trang_thai, 'ly_do' => 'Mở cổng Check-in lần đầu']);
                }
            }
        }, 3);

        return $event->fresh(['donViHost', 'phongHoiTruong', 'chuyenDe', 'datPhongs', 'dongToChucs', 'nhatKyKiemDuyets.nguoiThucHien']);
    }

    public function openCheckOut(SuKien $event, User $actor, ?string $confirmation, ?string $reason): SuKien
    {
        $this->assertHost($event, $actor);
        $this->gates->reconcile($event);
        DB::transaction(function () use ($event, $actor, $confirmation, $reason): void {
            $event = SuKien::lockForUpdate()->findOrFail($event->getKey());
            $this->gates->assertOperable($event);
            if ($event->cong_check_out_mo) {
                return;
            }
            $now = now();
            $early = $now->lt($event->thoi_gian_ket_thuc);
            if ($now->lt($event->thoi_gian_ket_thuc->copy()->subMinutes(25))) {
                throw new BusinessException('CHECKOUT_TOO_EARLY', 'Chỉ được mở cổng Check-out tối đa 25 phút trước giờ kết thúc kế hoạch.', null, 409);
            }
            if ($early && ! in_array(mb_strtoupper(trim((string) $confirmation)), ['CONFIRM', 'XÁC NHẬN'], true)) {
                throw new BusinessException('CONFIRMATION_REQUIRED', 'Cần xác nhận để mở cổng Check-out sớm.', null, 422);
            }
            $firstOpening = $event->thoi_gian_ket_thuc_thuc_te === null;
            $event->update([
                'cong_check_in_mo' => false,
                'cong_check_out_mo' => true,
                'da_dong_cong_thu_cong' => false,
                'thoi_gian_ket_thuc_thuc_te' => $event->thoi_gian_ket_thuc_thuc_te ?? ($early ? $now : $event->thoi_gian_ket_thuc),
            ]);
            if ($early && $firstOpening) {
                NhatKyKiemDuyet::create([
                    'ma_su_kien' => $event->ma_su_kien,
                    'nguoi_thuc_hien' => $actor->ma_tai_khoan,
                    'hanh_dong' => 'EARLY_CHECKOUT_CONFIRM',
                    'trang_thai_truoc' => $event->trang_thai,
                    'trang_thai_sau' => $event->trang_thai,
                    'ly_do' => $reason ?: 'BTC xác nhận mở cổng Check-out sớm (CONFIRM)',
                ]);
            }
        }, 3);

        return $event->fresh(['donViHost', 'phongHoiTruong', 'chuyenDe', 'datPhongs', 'dongToChucs', 'nhatKyKiemDuyets.nguoiThucHien']);
    }

    public function closeGates(SuKien $event, User $actor): SuKien
    {
        $this->assertHost($event, $actor);
        DB::transaction(function () use ($event) {
            $event = SuKien::lockForUpdate()->findOrFail($event->getKey());
            $event->update(['cong_check_in_mo' => false, 'cong_check_out_mo' => false, 'da_dong_cong_thu_cong' => true]);
            $this->gates->revokeSessions($event);
        }, 3);

        return $event->fresh(['donViHost', 'phongHoiTruong', 'chuyenDe', 'datPhongs', 'dongToChucs', 'nhatKyKiemDuyets.nguoiThucHien']);
    }

    public function assertHost(SuKien $event, User $actor): void
    {
        if (! $actor->isAdmin() && (int) $event->ma_don_vi_to_chuc !== (int) $actor->ma_don_vi_to_chuc) {
            throw new BusinessException('FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này với sự kiện.', null, 403);
        }
    }

    private function signature(PhienKiosk $session, string $payload): string
    {
        return rtrim(strtr(base64_encode(hash_hmac('sha256', $payload, $this->base32Decode($session->totp_secret), true)), '+/', '-_'), '=');
    }

    private function manualCode(PhienKiosk $session, string $mode, int $counter): string
    {
        $hash = hash_hmac('sha256', "CEH2M.{$session->ma_su_kien}.{$session->getKey()}.{$mode}.{$counter}", $this->base32Decode($session->totp_secret), true);
        $bits = '';
        foreach (str_split(substr($hash, 0, 5)) as $byte) {
            $bits .= str_pad(decbin(ord($byte)), 8, '0', STR_PAD_LEFT);
        }
        $code = '';
        foreach (str_split($bits, 5) as $chunk) {
            $code .= self::MANUAL_ALPHABET[bindec($chunk)];
        }

        return $code;
    }

    protected function base32Encode(string $data): string
    {
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        $bits = '';
        $out = '';
        foreach (str_split($data) as $char) {
            $bits .= str_pad(decbin(ord($char)), 8, '0', STR_PAD_LEFT);
        }
        foreach (str_split($bits, 5) as $chunk) {
            $out .= $alphabet[bindec(str_pad($chunk, 5, '0'))];
        }

        return $out;
    }

    protected function base32Decode(string $data): string
    {
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        $bits = '';
        $data = strtoupper($data);
        foreach (str_split($data) as $char) {
            $pos = strpos($alphabet, $char);
            if ($pos !== false) {
                $bits .= str_pad(decbin($pos), 5, '0', STR_PAD_LEFT);
            }
        }
        $out = '';
        foreach (str_split($bits, 8) as $chunk) {
            if (strlen($chunk) === 8) {
                $out .= chr(bindec($chunk));
            }
        }

        return $out;
    }
}
