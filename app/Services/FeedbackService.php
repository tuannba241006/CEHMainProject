<?php

namespace App\Services;

use App\Exceptions\BusinessException;
use App\Models\DangKy;
use App\Models\DanhGiaFeedback;
use App\Models\SuKien;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

class FeedbackService
{
    public function __construct(protected AuditLogService $auditLogService) {}

    public function deadline(SuKien $event, DangKy $ticket): Carbon
    {
        $deadline = $event->thoi_gian_ket_thuc->copy()->addHours(48);

        return $ticket->han_an_han_feedback && $ticket->han_an_han_feedback->gt($deadline)
            ? $ticket->han_an_han_feedback->copy() : $deadline;
    }

    public function canSubmit(SuKien $event, DangKy $ticket): bool
    {
        return $event->trang_thai === 'COMPLETED' && ! $event->da_chot_drl
            && $ticket->trang_thai === 'DaCheckOut' && $ticket->da_check_in && $ticket->da_check_out
            && (float) $ticket->ti_le_drl > 0 && ! $ticket->da_feedback
            && now()->lt($this->deadline($event, $ticket));
    }

    public function submitFeedback(int $eventId, int $userId, array $data): DangKy
    {
        return DB::transaction(function () use ($eventId, $userId, $data) {
            $event = SuKien::whereKey($eventId)->lockForUpdate()->firstOrFail();
            if ($event->da_chot_drl) {
                throw new BusinessException('DRL_LOCKED', 'Danh sách ĐRL đã khóa chốt. Cần Admin mở khóa trước khi tiếp nhận khảo sát.', null, 409);
            }
            if ($event->trang_thai !== 'COMPLETED') {
                throw new BusinessException('NOT_ELIGIBLE', 'Sự kiện chưa kết thúc, không thể thực hiện khảo sát đánh giá.', null, 409);
            }
            $ticket = DangKy::where('ma_su_kien', $eventId)->where('ma_tai_khoan', $userId)->lockForUpdate()->first();
            if (! $ticket) {
                throw new BusinessException('FORBIDDEN', 'Bạn không có vé tham dự sự kiện này.', null, 403);
            }
            if (! $ticket->da_check_in || ! $ticket->da_check_out || $ticket->trang_thai !== 'DaCheckOut' || (float) $ticket->ti_le_drl <= 0) {
                throw new BusinessException('NOT_ELIGIBLE', 'Bạn chưa hoàn thành điểm danh hoặc không đủ điều kiện tham gia khảo sát.', null, 403);
            }
            if ($ticket->da_feedback || DanhGiaFeedback::where('ma_dang_ky', $ticket->getKey())->where('ma_su_kien', $eventId)->exists()) {
                throw new BusinessException('FEEDBACK_ALREADY_SUBMITTED', 'Bạn đã hoàn thành khảo sát đánh giá cho sự kiện này trước đó.', null, 409);
            }
            if (now()->gte($this->deadline($event, $ticket))) {
                throw new BusinessException('FEEDBACK_WINDOW_CLOSED', 'Đã hết thời hạn làm khảo sát đánh giá sự kiện.', null, 409);
            }
            DanhGiaFeedback::create([
                'ma_dang_ky' => $ticket->getKey(), 'ma_su_kien' => $eventId,
                'diem_noi_dung' => $data['diem_noi_dung'], 'diem_dien_gia' => $data['diem_dien_gia'],
                'diem_to_chuc' => $data['diem_to_chuc'], 'y_kien_dong_gop' => $data['y_kien_dong_gop'] ?? null,
                'thoi_gian_gui' => now(),
            ]);
            $ticket->update(['da_feedback' => true, 'du_dieu_kien_drl' => true]);

            return $ticket->fresh(['suKien.phongHoiTruong', 'suKien.donViToChuc', 'taiKhoan']);
        }, 3);
    }

    public function grantGrace(int $ticketId, string $reason, ?int $adminId = null): DangKy
    {
        $snapshot = DangKy::findOrFail($ticketId);

        return DB::transaction(function () use ($snapshot, $ticketId, $reason, $adminId) {
            $event = SuKien::whereKey($snapshot->ma_su_kien)->lockForUpdate()->firstOrFail();
            $ticket = DangKy::whereKey($ticketId)->lockForUpdate()->firstOrFail();
            if ($event->da_chot_drl) {
                throw new BusinessException('DRL_LOCKED', 'Vui lòng mở khóa danh sách ĐRL trước khi cấp ân hạn Feedback.', null, 409);
            }
            if ($ticket->da_feedback) {
                throw new BusinessException('FEEDBACK_ALREADY_SUBMITTED', 'Sinh viên này đã nộp khảo sát nên không cần mở ân hạn.', null, 409);
            }
            if ($event->trang_thai !== 'COMPLETED' || ! $ticket->da_check_in || ! $ticket->da_check_out || $ticket->trang_thai !== 'DaCheckOut' || (float) $ticket->ti_le_drl <= 0) {
                throw new BusinessException('NOT_ELIGIBLE', 'Sự kiện chưa kết thúc hoặc vé chưa hoàn thành điểm danh với tỷ lệ ĐRL hợp lệ.', null, 409);
            }
            if (now()->lt($event->thoi_gian_ket_thuc->copy()->addHours(48))) {
                throw new BusinessException('FEEDBACK_WINDOW_OPEN', 'Thời hạn khảo sát 48 giờ vẫn còn hiệu lực, chưa cần mở ân hạn.', null, 409);
            }
            $previous = $ticket->han_an_han_feedback;
            $deadline = now()->addHours(24);
            $ticket->update(['han_an_han_feedback' => $deadline]);
            $this->auditLogService->logAudit(
                action: 'GRANT_FEEDBACK_GRACE', eventId: $event->getKey(), regId: $ticketId,
                targetUserId: $ticket->ma_tai_khoan, prevStatus: $previous?->toIso8601String(),
                nextStatus: $deadline->toIso8601String(), reason: $reason, actorUserId: $adminId
            );

            return $ticket->fresh(['suKien', 'taiKhoan']);
        }, 3);
    }
}
