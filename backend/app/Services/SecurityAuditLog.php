<?php

namespace App\Services;

use App\Support\ApiResponseSecurity;
use App\Support\SecurityEvent;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Monolog\Logger;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class SecurityAuditLog
{
    private const PENDING = 'ceh.pending_security_events';

    public function afterSuccessfulResponse(SecurityEvent $event, ?int $actorId = null): void
    {
        // Laravel resolves FormRequests as copies. Stage events on the kernel's request.
        $request = request();
        $pending = $request->attributes->get(self::PENDING, []);
        $pending[$event->value] = [$event, $actorId];
        $request->attributes->set(self::PENDING, $pending);
    }

    public function finish(Request $request, Response $response): void
    {
        $pending = $request->attributes->get(self::PENDING, []);
        $request->attributes->remove(self::PENDING);

        if ($response->isSuccessful()) {
            foreach ($pending as [$event, $actorId]) {
                $this->record($request, $event, $actorId);
            }
        }

        // Auth endpoints record their own failures and the scheduler has independent credentials.
        if ($response->isForbidden() && ! $request->routeIs('auth.login', 'auth.confirm-sensitive-action', 'internal.scheduler.run')) {
            try {
                $actorId = $request->user()?->getAuthIdentifier();
                $this->record($request, SecurityEvent::AccessDenied, $actorId);
            } catch (Throwable) {
                $this->reportUnavailable(ApiResponseSecurity::traceId($request));
            }
        }
    }

    public function loginRateLimited(Request $request, string $limiterKey, int $retryAfter): void
    {
        try {
            $first = Cache::add('ceh:audit:login-rate:'.hash('sha256', $limiterKey), true, max(1, $retryAfter));
            if ($first) {
                $this->record($request, SecurityEvent::LoginRateLimited);
            }
        } catch (Throwable) {
            $this->reportUnavailable(ApiResponseSecurity::traceId($request));
        }
    }

    public function record(Request $request, SecurityEvent $event, ?int $actorId = null): void
    {
        $traceId = ApiResponseSecurity::traceId($request);

        try {
            $logger = Log::channel('security');
            $monolog = $logger->getLogger();
            if (! $monolog instanceof Logger || $monolog->getName() !== 'ceh-security') {
                throw new RuntimeException('Dedicated audit channel unavailable.');
            }

            $logger->notice('Security event', [
                'event' => $event->value,
                'actor_id' => $actorId,
                'outcome' => $event->outcome(),
                'route' => $request->route()?->getName(),
                'trace_id' => $traceId,
                'timestamp' => now()->toIso8601String(),
            ]);
        } catch (Throwable) {
            $this->reportUnavailable($traceId);
        }
    }

    private function reportUnavailable(string $traceId): void
    {
        try {
            Log::error('Security audit log unavailable', ['trace_id' => $traceId]);
        } catch (Throwable) {
            // Preserve the authentication or authorization result when both sinks are unavailable.
        }
    }
}
