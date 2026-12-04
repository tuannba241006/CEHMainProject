<?php

namespace Tests\Feature\Security;

use App\Exceptions\BusinessException;
use App\Http\Middleware\RequireRecentAuthentication;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Session\TokenMismatchException;
use Illuminate\Support\Facades\Context;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use RuntimeException;

class RequestTraceabilityTest extends TestCase
{
    public function test_client_request_ids_are_replaced_and_context_is_cleaned_per_request(): void
    {
        Route::get('api/trace-probe', fn () => ['probe' => Context::get('trace_id')]);
        Context::add('unrelated', 'keep this');
        $previousId = null;

        foreach ([(string) Str::uuid(), str_repeat('x', 512), "ignored\r\nInjected: value", null] as $supplied) {
            $headers = $supplied === null ? [] : ['X-Request-Id' => $supplied];
            $response = $this->getJson('/api/trace-probe', $headers)->assertOk();
            $id = $response->headers->get('X-Request-Id');
            $this->assertTrue(Str::isUuid($id));
            $this->assertNotSame($supplied, $id);
            $this->assertNotSame($previousId, $id);
            $response->assertJsonPath('probe', $id);
            $this->assertNull(Context::get('trace_id'));
            $this->assertSame('keep this', Context::get('unrelated'));
            $previousId = $id;
        }
    }

    public function test_existing_error_responses_get_the_same_trace_as_the_header(): void
    {
        config(['ceh_security.step_up_enabled' => true]);
        Route::get('api/trace-auth', fn () => [])->middleware('auth');
        Route::get('api/trace-csrf', fn () => throw new TokenMismatchException);
        Route::get('api/trace-step-up', fn () => [])->middleware(RequireRecentAuthentication::class);
        Route::get('api/trace-conflict', fn () => throw new BusinessException('TEST_CONFLICT', 'Public conflict.', statusCode: 409));
        Route::get('api/trace-rate', fn () => [])->middleware('throttle:1,1');
        $this->getJson('/api/trace-rate')->assertOk();

        foreach ([
            ['/api/trace-auth', 401, 'UNAUTHENTICATED'],
            ['/api/trace-csrf', 419, 'CSRF_TOKEN_MISMATCH'],
            ['/api/trace-step-up', 428, 'REAUTHENTICATION_REQUIRED'],
            ['/api/trace-conflict', 409, 'TEST_CONFLICT'],
            ['/api/trace-rate', 429, 'RATE_LIMIT_EXCEEDED'],
        ] as [$url, $status, $code]) {
            $response = $this->getJson($url)->assertStatus($status)->assertJsonPath('error', $code);
            $id = $response->headers->get('X-Request-Id');
            $this->assertTrue(Str::isUuid($id));
            $response->assertJsonPath('trace_id', $id);
            if ($status === 429) {
                $this->assertGreaterThan(0, (int) $response->headers->get('Retry-After'));
            }
        }
    }

    public function test_default_report_keeps_the_trace_until_the_exception_is_logged(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'ceh-trace-');
        config(['logging.default' => 'single', 'logging.channels.single.path' => $path]);
        Log::forgetChannel('single');
        Route::get('api/trace-report', fn () => throw new RuntimeException('synthetic-trace-private-data'));

        try {
            $result = $this->getJson('/api/trace-report')->assertInternalServerError();
            $trace = $result->headers->get('X-Request-Id');
            $this->assertTrue(Str::isUuid($trace));
            $result->assertJsonPath('trace_id', $trace);

            Log::info('Unrelated application record');
            $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
            $this->assertCount(2, $lines);
            $this->assertStringContainsString($trace, $lines[0]);
            $this->assertStringNotContainsString('synthetic-trace-private-data', $lines[0]);
            $this->assertStringNotContainsString($trace, $lines[1]);
        } finally {
            Log::forgetChannel('single');
            unlink($path);
        }
    }

    public function test_preflight_and_sanctum_keep_cross_origin_and_cookie_headers(): void
    {
        config(['session.driver' => 'array']);
        $origin = 'http://localhost:5173';
        $preflight = $this->options('/api/trace-probe', [], [
            'Origin' => $origin,
            'Access-Control-Request-Method' => 'GET',
        ])->assertNoContent()->assertHeader('Access-Control-Allow-Origin', $origin);
        $this->assertTrue(Str::isUuid($preflight->headers->get('X-Request-Id')));

        $response = $this->get('/sanctum/csrf-cookie', ['Origin' => $origin])
            ->assertNoContent()
            ->assertCookie('XSRF-TOKEN')
            ->assertHeader('Access-Control-Allow-Origin', $origin);
        $this->assertTrue(Str::isUuid($response->headers->get('X-Request-Id')));
        $this->assertStringContainsString('X-Request-Id', $response->headers->get('Access-Control-Expose-Headers'));
    }
}
