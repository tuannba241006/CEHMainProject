<?php

use App\Http\Middleware\AssignRequestId;
use App\Http\Middleware\EnsurePasswordChanged;
use App\Http\Middleware\EnsureSingleActiveSession;
use App\Http\Middleware\EnsureUserRole;
use App\Http\Middleware\RequireRecentAuthentication;
use App\Http\Middleware\VerifyApiSessionCsrf;
use App\Support\ApiResponseSecurity;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Cookie\Middleware\AddQueuedCookiesToResponse;
use Illuminate\Cookie\Middleware\EncryptCookies;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\Request;
use Illuminate\Session\Middleware\StartSession;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->prepend(AssignRequestId::class);

        // API browser sessions have their own CSRF middleware below.
        // Do not register a blanket api/* CSRF exemption.

        $middleware->api(prepend: [
            EncryptCookies::class,
            AddQueuedCookiesToResponse::class,
            StartSession::class,
            VerifyApiSessionCsrf::class,
        ]);

        $middleware->alias([
            'single.session' => EnsureSingleActiveSession::class,
            'role' => EnsureUserRole::class,
            'step-up' => RequireRecentAuthentication::class,
            'password.changed' => EnsurePasswordChanged::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => ApiResponseSecurity::applies($request) || $request->expectsJson(),
        );

        $exceptions->render(function (ValidationException $e, Request $request) {
            if (ApiResponseSecurity::applies($request) || $request->expectsJson()) {
                return response()->json([
                    'success' => false,
                    'error' => 'VALIDATION_FAILED',
                    'message' => 'Dữ liệu cung cấp không hợp lệ.',
                    'errors' => $e->errors(),
                    'details' => $e->errors(),
                ], 422);
            }
        });

        $exceptions->render(function (AuthenticationException $e, Request $request) {
            if (ApiResponseSecurity::applies($request) || $request->expectsJson()) {
                return response()->json([
                    'success' => false,
                    'error' => 'UNAUTHENTICATED',
                    'message' => 'Phiên làm việc không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
                ], 401);
            }
        });

        $exceptions->render(function (AuthorizationException|AccessDeniedHttpException $e, Request $request) {
            if (ApiResponseSecurity::applies($request) || $request->expectsJson()) {
                return response()->json([
                    'success' => false,
                    'error' => 'FORBIDDEN',
                    'message' => 'Bạn không có quyền thực hiện thao tác này.',
                ], 403, $e instanceof HttpExceptionInterface ? $e->getHeaders() : []);
            }
        });

        $exceptions->render(function (ModelNotFoundException $e, Request $request) {
            if (ApiResponseSecurity::applies($request) || $request->expectsJson()) {
                return response()->json([
                    'success' => false,
                    'error' => 'RESOURCE_NOT_FOUND',
                    'message' => 'Tài nguyên yêu cầu không tồn tại trong hệ thống.',
                ], 404);
            }
        });

        $exceptions->render(function (NotFoundHttpException $e, Request $request) {
            if (ApiResponseSecurity::applies($request) || $request->expectsJson()) {
                if ($e->getPrevious() instanceof ModelNotFoundException) {
                    return response()->json([
                        'success' => false,
                        'error' => 'RESOURCE_NOT_FOUND',
                        'message' => 'Tài nguyên yêu cầu không tồn tại trong hệ thống.',
                    ], 404);
                }

                return response()->json([
                    'success' => false,
                    'error' => 'NOT_FOUND',
                    'message' => 'Đường dẫn hoặc tài nguyên yêu cầu không tồn tại.',
                ], 404);
            }
        });

        $exceptions->render(function (ThrottleRequestsException $e, Request $request) {
            if (ApiResponseSecurity::applies($request) || $request->expectsJson()) {
                $retryAfter = $e->getHeaders()['Retry-After'] ?? 60;

                return response()->json([
                    'success' => false,
                    'error' => 'RATE_LIMIT_EXCEEDED',
                    'message' => "Bạn đã thao tác quá nhanh. Vui lòng thử lại sau {$retryAfter} giây.",
                ], 429, $e->getHeaders());
            }
        });
        $exceptions->render(function (Throwable $exception, Request $request) {
            if (! ApiResponseSecurity::applies($request) || $exception instanceof HttpResponseException) {
                return null;
            }

            $status = $exception instanceof HttpExceptionInterface ? $exception->getStatusCode() : 500;
            $headers = $exception instanceof HttpExceptionInterface ? $exception->getHeaders() : [];
            if ($status >= 500) {
                if (! ApiResponseSecurity::showDebugDetails()) {
                    return response()->json([], $status, $headers);
                }

                return null;
            }

            [$code, $message] = match ($status) {
                419 => ['CSRF_TOKEN_MISMATCH', 'Phiên làm việc đã hết hạn. Vui lòng thử lại.'],
                default => ['HTTP_'.$status, Response::$statusTexts[$status] ?? 'Yêu cầu không thể được xử lý.'],
            };

            return response()->json(['success' => false, 'error' => $code, 'message' => $message], $status, $headers);
        });

        // The global middleware covers normal responses. This also covers errors raised outside it.
        $exceptions->respond(fn (Response $response, Throwable $exception, Request $request) => ApiResponseSecurity::finalize($request, $response));
    })->create();
