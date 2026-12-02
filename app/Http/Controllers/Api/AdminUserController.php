<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\Admin\CreateInternalUserRequest;
use App\Http\Resources\TicketResource;
use App\Http\Resources\UserResource;
use App\Models\DangKy;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\SecurityAuditLog;
use App\Support\SecurityEvent;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class AdminUserController extends Controller
{
    use ApiResponseTrait;

    public function __construct(
        protected AuditLogService $auditLogService,
        private readonly SecurityAuditLog $securityAudit
    ) {}

    /**
     * UC-ADM-01: Retrieve system users list with search and pagination
     * GET /api/v1/admin/users
     */
    public function index(Request $request): JsonResponse
    {
        $query = User::with(['donViToChuc', 'donViKhoa']);

        if ($request->filled('q')) {
            $keyword = trim($request->input('q'));
            $query->where(function ($q) use ($keyword) {
                $q->where('ho_ten', 'like', "%{$keyword}%")
                    ->orWhere('email', 'like', "%{$keyword}%")
                    ->orWhere('mssv', 'like', "%{$keyword}%");
            });
        }

        if ($request->filled('loai_tai_khoan')) {
            $query->where('loai_tai_khoan', $request->input('loai_tai_khoan'));
        }

        if ($request->filled('ma_don_vi_to_chuc')) {
            $query->where('ma_don_vi_to_chuc', $request->input('ma_don_vi_to_chuc'));
        }

        if ($request->filled('ma_khoa')) {
            $query->where('ma_khoa', $request->input('ma_khoa'));
        }

        if ($request->has('hoat_dong')) {
            $query->where('hoat_dong', $request->boolean('hoat_dong'));
        }

        $limit = min(100, max(1, (int) $request->input('limit', 20)));
        $users = $query->orderBy('ma_tai_khoan', 'desc')->paginate($limit);

        return response()->json([
            'success' => true,
            'data' => UserResource::collection($users->items()),
            'meta' => [
                'current_page' => $users->currentPage(),
                'last_page' => $users->lastPage(),
                'per_page' => $users->perPage(),
                'total' => $users->total(),
            ],
            'server_time' => now()->setTimezone('+07:00')->toIso8601String(),
        ], 200);
    }

    /**
     * UC-ADM-01: Provision internal staff/organizer account (@uit.edu.vn)
     * POST /api/v1/admin/users
     * POST /api/v1/admin/users/create-internal
     */
    public function createInternal(CreateInternalUserRequest $request): JsonResponse
    {
        $hoTen = $request->input('ho_ten');
        $email = $request->input('email');
        $loaiTaiKhoan = $request->input('loai_tai_khoan');
        $maDonVi = $request->input('ma_don_vi_to_chuc');
        $soDienThoai = $request->input('so_dien_thoai');

        // Generate temporary password if not provided
        $plainPassword = $request->input('mat_khau') ?: Str::password(12, true, true, false, false);
        $passwordHash = Hash::make($plainPassword, ['rounds' => 12]);

        $user = User::create([
            'ho_ten' => $hoTen,
            'email' => $email,
            'mat_khau' => $passwordHash,
            'loai_tai_khoan' => $loaiTaiKhoan,
            'ma_don_vi_to_chuc' => $maDonVi,
            'so_dien_thoai' => $soDienThoai,
            'dong_y_nghi_dinh_13' => true,
            'thoi_gian_dong_y_nd13' => now(),
            'buoc_doi_mat_khau' => true,
            'hoat_dong' => true,
        ]);

        // Audit log (NFR-RELI-01)
        $this->auditLogService->logAudit(
            action: 'GRANT_ORGANIZER',
            eventId: null,
            regId: null,
            targetUserId: $user->ma_tai_khoan,
            prevStatus: null,
            nextStatus: 'ACTIVE',
            reason: "Cấp phát tài khoản nội bộ {$loaiTaiKhoan} cho {$hoTen} ({$email})",
            actorUserId: $request->user()->ma_tai_khoan
        );

        return $this->successResponse(
            new UserResource($user),
            'Tạo tài khoản nội bộ thành công. Tài khoản phải đổi mật khẩu ở lần đăng nhập đầu tiên.',
            201
        );
    }

    /**
     * UC-ADM-01.AC.1: Lock or unlock account with audit log
     * PUT /api/v1/admin/users/{id}/status
     */
    public function updateStatus(Request $request, int $id): JsonResponse
    {
        $request->validate([
            'hoat_dong' => 'required|boolean',
            'ly_do' => 'nullable|string|min:5|max:500',
        ]);

        $user = User::findOrFail($id);
        $prevStatus = $user->hoat_dong ? 'ACTIVE' : 'LOCKED';
        $isLocking = ! $request->boolean('hoat_dong');
        $nextStatus = $isLocking ? 'LOCKED' : 'ACTIVE';
        $reason = $request->input('ly_do') ?: ($isLocking ? 'Khóa tài khoản bởi Quản trị viên' : 'Mở khóa tài khoản bởi Quản trị viên');

        $user->hoat_dong = ! $isLocking;
        $user->save();

        $revoked = 0;
        if ($isLocking) {
            // Revoke active sessions / personal access tokens (UC-ADM-01.AC.1)
            $revoked = DB::table('sessions')->where('user_id', $user->ma_tai_khoan)->delete();
            $revoked += DB::table('personal_access_tokens')->where('tokenable_id', $user->ma_tai_khoan)->delete();
        }

        $this->auditLogService->logAudit(
            action: $isLocking ? 'LOCK_ACCOUNT' : 'UNLOCK_ACCOUNT',
            eventId: null,
            regId: null,
            targetUserId: $user->ma_tai_khoan,
            prevStatus: $prevStatus,
            nextStatus: $nextStatus,
            reason: $reason,
            actorUserId: $request->user()->ma_tai_khoan
        );

        if ($revoked > 0) {
            $this->securityAudit->afterSuccessfulResponse(SecurityEvent::SessionRevoked, $request->user()->getAuthIdentifier());
        }

        return $this->successResponse(
            new UserResource($user),
            $isLocking ? 'Đã khóa tài khoản thành công.' : 'Đã mở khóa tài khoản thành công.',
            200
        );
    }

    /**
     * UC-ADM-01: Grant Organizer role to existing account
     * PUT /api/v1/admin/users/{id}/assign-organizer
     */
    public function assignOrganizer(Request $request, int $id): JsonResponse
    {
        $request->validate([
            'ma_don_vi_to_chuc' => 'required|integer|exists:don_vi_to_chuc,ma_don_vi_to_chuc',
        ]);

        $user = User::findOrFail($id);
        $prevRole = $user->loai_tai_khoan;
        $user->loai_tai_khoan = 'ToChuc';
        $user->ma_don_vi_to_chuc = $request->input('ma_don_vi_to_chuc');
        $user->save();

        $this->auditLogService->logAudit(
            action: 'GRANT_ORGANIZER',
            eventId: null,
            regId: null,
            targetUserId: $user->ma_tai_khoan,
            prevStatus: $prevRole,
            nextStatus: 'ToChuc',
            reason: "Gán quyền Ban tổ chức cho tài khoản {$user->ho_ten}",
            actorUserId: $request->user()->ma_tai_khoan
        );

        return $this->successResponse(
            new UserResource($user),
            'Đã gán quyền Ban tổ chức thành công.',
            200
        );
    }

    /**
     * UC-ADM-01: Get tickets for a specific student (CTSV / Admin support)
     * GET /api/v1/admin/users/{id}/tickets
     */
    public function studentTickets(int $id): JsonResponse
    {
        $user = User::findOrFail($id);
        $tickets = DangKy::with(['suKien.phongHoiTruong', 'chungNhan'])
            ->where('ma_tai_khoan', $user->ma_tai_khoan)
            ->orderByDesc('thoi_gian_dang_ky')
            ->get();

        return response()->json([
            'success' => true,
            'data' => TicketResource::collection($tickets),
            'server_time' => now()->setTimezone('+07:00')->toIso8601String(),
        ], 200);
    }
}
