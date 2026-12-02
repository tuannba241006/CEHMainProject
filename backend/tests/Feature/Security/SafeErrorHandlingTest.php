<?php

namespace Tests\Feature\Security;

use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use PDOException;
use RuntimeException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

class SafeErrorHandlingTest extends TestCase
{
    public function test_api_server_errors_hide_internals_even_with_production_debug_enabled(): void
    {
        $this->app['env'] = 'production';
        config(['app.debug' => true, 'logging.default' => 'null']);
        Route::get('api/error-unexpected', fn () => throw new RuntimeException('synthetic-private-message'));
        Route::get('api/error-query', fn () => throw new QueryException(
            'mysql', 'select * from private_table where password = ?', ['synthetic-private-binding'], new PDOException('synthetic-driver-message')
        ));
        Route::get('api/error-direct', fn () => response('synthetic-private-output', 503, ['Retry-After' => '20', 'X-Internal-Debug' => 'synthetic-private-header']));

        foreach (['unexpected' => 500, 'query' => 500, 'direct' => 503] as $path => $status) {
            $response = $this->getJson('/api/error-'.$path)->assertStatus($status);
            $response->assertExactJson([
                'success' => false,
                'error' => 'INTERNAL_ERROR',
                'message' => 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.',
                'trace_id' => $response->headers->get('X-Request-Id'),
            ]);
            if ($path === 'direct') {
                $response->assertHeader('Retry-After', '20')->assertHeaderMissing('X-Internal-Debug');
            }
        }
    }

    public function test_public_validation_and_forbidden_contracts_are_kept(): void
    {
        Route::post('api/error-validation', fn (Request $request) => $request->validate(['title' => 'required']));
        Route::get('api/error-forbidden', fn () => throw new AccessDeniedHttpException('synthetic-private-message'));
        $validation = $this->postJson('/api/error-validation')->assertUnprocessable()
            ->assertJsonPath('error', 'VALIDATION_FAILED')->assertJsonValidationErrors('title');
        $validation->assertJsonPath('trace_id', $validation->headers->get('X-Request-Id'));
        $this->getJson('/api/error-forbidden')->assertForbidden()
            ->assertJsonPath('error', 'FORBIDDEN')->assertDontSee('synthetic-private-message');
    }

    public function test_real_login_csrf_failure_and_missing_routes_get_safe_traces(): void
    {
        $this->app['env'] = 'production';
        config(['app.debug' => true, 'session.driver' => 'array']);
        $csrf = $this->postJson('/api/v1/auth/login', [])->assertStatus(419)
            ->assertJsonPath('error', 'CSRF_TOKEN_MISMATCH');
        $csrf->assertJsonPath('trace_id', $csrf->headers->get('X-Request-Id'));

        $missing = $this->getJson('/api/nonexistent-security-probe')->assertNotFound()
            ->assertJsonPath('error', 'NOT_FOUND');
        $missing->assertJsonPath('trace_id', $missing->headers->get('X-Request-Id'));
    }

    public function test_local_debug_still_renders_diagnostics(): void
    {
        $this->app['env'] = 'local';
        config(['app.debug' => true, 'logging.default' => 'null']);
        Route::get('api/error-local', fn () => throw new RuntimeException('synthetic-local-diagnostic'));
        $this->getJson('/api/error-local')->assertInternalServerError()->assertSee('synthetic-local-diagnostic');
    }
}
