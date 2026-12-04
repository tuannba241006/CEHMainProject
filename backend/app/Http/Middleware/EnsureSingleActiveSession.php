<?php

namespace App\Http\Middleware;

use App\Services\SecurityAuditLog;
use App\Support\SecurityEvent;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

class EnsureSingleActiveSession
{
    public function __construct(private readonly SecurityAuditLog $securityAudit) {}

    /**
     * Enforce Single Active Session for 'SinhVien' users (NFR-SEC-01, UC-AUTH-02).
     * Admin and ToChuc roles are permitted multiple concurrent sessions.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user && $user->loai_tai_khoan === 'SinhVien' && $request->hasSession()) {
            $currentSessionId = $request->session()->getId();

            if (! empty($currentSessionId)) {
                $revoked = DB::table('sessions')
                    ->where('user_id', $user->ma_tai_khoan)
                    ->where('id', '!=', $currentSessionId)
                    ->delete();
                if ($revoked > 0) {
                    $this->securityAudit->record($request, SecurityEvent::SessionRevoked, $user->getAuthIdentifier());
                }
            }
        }

        return $next($request);
    }
}
