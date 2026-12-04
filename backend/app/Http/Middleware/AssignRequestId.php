<?php

namespace App\Http\Middleware;

use App\Services\SecurityAuditLog;
use App\Support\ApiResponseSecurity;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Context;
use Symfony\Component\HttpFoundation\Response;

final class AssignRequestId
{
    public function __construct(private readonly SecurityAuditLog $audit) {}

    public function handle(Request $request, Closure $next): Response
    {
        if (! ApiResponseSecurity::applies($request)) {
            return $next($request);
        }

        Context::add('trace_id', ApiResponseSecurity::traceId($request));

        try {
            $response = ApiResponseSecurity::finalize($request, $next($request));
            $this->audit->finish($request, $response);

            return $response;
        } finally {
            Context::forget('trace_id');
        }
    }
}
