<?php

namespace App\Support;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\JsonResponse as SymfonyJsonResponse;
use Symfony\Component\HttpFoundation\Response;

final class ApiResponseSecurity
{
    public const TRACE_ATTRIBUTE = 'ceh.trace_id';

    public static function applies(Request $request): bool
    {
        return $request->is('api', 'api/*', 'sanctum/csrf-cookie');
    }

    public static function traceId(Request $request): string
    {
        $id = $request->attributes->get(self::TRACE_ATTRIBUTE);
        if (! is_string($id)) {
            $id = (string) Str::uuid();
            $request->attributes->set(self::TRACE_ATTRIBUTE, $id);
        }

        return $id;
    }

    public static function showDebugDetails(): bool
    {
        return app()->environment('local') && config('app.debug');
    }

    public static function finalize(Request $request, Response $response): Response
    {
        if (! self::applies($request)) {
            return $response;
        }

        $id = self::traceId($request);
        $status = $response->getStatusCode();
        if ($status >= 500 && ! self::showDebugDetails()) {
            $response = self::safeServerError($response, $id);
        } elseif ($status >= 400 && $response instanceof SymfonyJsonResponse) {
            $payload = json_decode((string) $response->getContent());
            if ($payload instanceof \stdClass) {
                $payload->trace_id = $id;
                $response->setData($payload);
            }
        }

        $response->headers->set('X-Request-Id', $id);

        return $response;
    }

    private static function safeServerError(Response $original, string $id): JsonResponse
    {
        $payload = [
            'success' => false,
            'error' => 'INTERNAL_ERROR',
            'message' => 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.',
            'trace_id' => $id,
        ];

        if ($original instanceof SymfonyJsonResponse) {
            $data = json_decode((string) $original->getContent(), true);
            if (($data['error'] ?? null) === 'PCTSV_UNIT_NOT_CONFIGURED') {
                $payload['error'] = 'PCTSV_UNIT_NOT_CONFIGURED';
            }
            if (($data['error_code'] ?? null) === 'CRON_SECRET_NOT_CONFIGURED') {
                $payload['error_code'] = 'CRON_SECRET_NOT_CONFIGURED';
            }
        }

        $headers = array_filter(
            $original->headers->all(),
            static fn (string $name): bool => str_starts_with($name, 'access-control-')
                || in_array($name, ['retry-after', 'set-cookie', 'vary'], true),
            ARRAY_FILTER_USE_KEY,
        );

        return new JsonResponse($payload, $original->getStatusCode(), $headers);
    }
}
