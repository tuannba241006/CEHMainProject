<?php

namespace Tests\Feature\Security;

use App\Models\User;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Tests\TestCase;

class SecurityAuditLoggingTest extends TestCase
{
    private string $directory;

    protected function setUp(): void
    {
        parent::setUp();

        $this->directory = sys_get_temp_dir().'/ceh-audit-'.bin2hex(random_bytes(8));
        mkdir($this->directory, 0700);
        config([
            'logging.default' => 'null',
            'logging.channels.security.path' => $this->directory.'/security.log',
        ]);
        Log::forgetChannel('security');
    }

    protected function tearDown(): void
    {
        Log::forgetChannel('security');
        foreach (glob($this->directory.'/*') ?: [] as $file) {
            unlink($file);
        }
        rmdir($this->directory);
        parent::tearDown();
    }

    public function test_login_audit_uses_one_trace_per_request_and_omits_unverified_actor_and_credentials(): void
    {
        $actor = User::where('loai_tai_khoan', 'Admin')->firstOrFail();
        $password = 'SyntheticAuditPassword#83';
        $actor->forceFill(['mat_khau' => Hash::make($password), 'buoc_doi_mat_khau' => false, 'hoat_dong' => true])->save();
        $successful = $this->postJson('/api/v1/auth/login', [
            'ten_dang_nhap' => $actor->email,
            'mat_khau' => $password,
        ])->assertOk();

        $failed = $this->postJson('/api/v1/auth/login', [
            'ten_dang_nhap' => $actor->email,
            'mat_khau' => 'SyntheticWrongPassword#84',
        ])->assertUnauthorized();

        $this->assertEvent('AUTH_LOGIN_SUCCESS', 'success', $successful->headers->get('X-Request-Id'), (int) $actor->getKey());
        $this->assertEvent('AUTH_LOGIN_FAILED', 'failure', $failed->headers->get('X-Request-Id'));
        $this->assertStringNotContainsString($password, $this->auditOutput());
        $this->assertStringNotContainsString('SyntheticWrongPassword#84', $this->auditOutput());
        $this->assertStringNotContainsString($actor->email, $this->auditOutput());
    }

    public function test_records_login_limit_step_up_failure_and_access_denied(): void
    {
        $payload = ['ten_dang_nhap' => 'synthetic-login@example.invalid', 'mat_khau' => 'RejectedSynthetic#99'];
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/v1/auth/login', $payload)->assertUnauthorized();
        }
        $limited = $this->postJson('/api/v1/auth/login', $payload)->assertTooManyRequests();
        $this->assertEvent('AUTH_RATE_LIMITED', 'failure', $limited->headers->get('X-Request-Id'));
        $this->postJson('/api/v1/auth/login', $payload)->assertTooManyRequests();
        $this->assertSame(1, substr_count($this->auditOutput(), '"event":"AUTH_RATE_LIMITED"'));

        $actor = User::where('loai_tai_khoan', 'SinhVien')->firstOrFail();
        $actor->forceFill(['buoc_doi_mat_khau' => false, 'hoat_dong' => true])->save();
        $this->actingAs($actor);

        $stepUp = $this->postJson('/api/v1/auth/confirm-sensitive-action', ['mat_khau' => 'RejectedSynthetic#99'])->assertUnauthorized();
        $this->assertEvent('STEP_UP_FAILED', 'failure', $stepUp->headers->get('X-Request-Id'), (int) $actor->getKey());

        $denied = $this->getJson('/api/v1/admin/users')->assertForbidden();
        $this->assertEvent('ACCESS_DENIED', 'failure', $denied->headers->get('X-Request-Id'), (int) $actor->getKey());
    }

    public function test_single_session_middleware_audits_an_actual_revocation_before_a_downstream_error(): void
    {
        $actor = User::where('loai_tai_khoan', 'SinhVien')->firstOrFail();
        $actor->forceFill(['buoc_doi_mat_khau' => false, 'hoat_dong' => true])->save();
        $this->actingAs($actor);
        DB::table('sessions')->insert([
            'id' => 'ceh-sec-audit-previous-session',
            'user_id' => $actor->getKey(),
            'ip_address' => '127.0.0.1',
            'user_agent' => 'Synthetic session fixture',
            'payload' => base64_encode('a:0:{}'),
            'last_activity' => now()->timestamp,
        ]);

        $response = $this->postJson('/api/v1/auth/change-password', [])->assertUnprocessable();
        $this->assertDatabaseMissing('sessions', ['id' => 'ceh-sec-audit-previous-session']);
        $this->assertEvent('SESSION_REVOKED', 'success', $response->headers->get('X-Request-Id'), (int) $actor->getKey());
    }

    public function test_audit_sink_failure_never_turns_valid_login_into_an_error(): void
    {
        file_put_contents($this->directory.'/blocked', 'synthetic path conflict');
        config([
            'logging.channels.security.path' => $this->directory.'/blocked/security.log',
            'logging.channels.single.path' => $this->directory.'/application.log',
            'logging.default' => 'single',
        ]);
        Log::forgetChannel('security');
        $actor = User::where('loai_tai_khoan', 'Admin')->firstOrFail();
        $actor->forceFill(['mat_khau' => Hash::make('SyntheticLogin#12'), 'hoat_dong' => true])->save();

        $response = $this->postJson('/api/v1/auth/login', [
            'ten_dang_nhap' => $actor->email,
            'mat_khau' => 'SyntheticLogin#12',
        ])->assertOk();
        $this->assertAuthenticatedAs($actor);
        $fallback = file_get_contents($this->directory.'/application.log');
        $this->assertStringContainsString('Security audit log unavailable', $fallback);
        $this->assertStringContainsString($response->headers->get('X-Request-Id'), $fallback);
        $this->assertStringNotContainsString($this->directory, $fallback);
        $this->assertStringNotContainsString('SyntheticLogin#12', $fallback);
    }

    public function test_password_reset_audit_is_emitted_after_success_and_not_on_rollback(): void
    {
        $actor = User::where('loai_tai_khoan', 'Admin')->firstOrFail();
        $actor->forceFill(['mat_khau' => Hash::make('BeforeAuditReset#12')])->save();
        $otpId = DB::table('otp_quen_mat_khau')->insertGetId([
            'ma_tai_khoan' => $actor->getKey(),
            'ma_otp_hash' => hash('sha256', '214785'),
            'het_han' => now()->addMinutes(10),
            'da_su_dung' => false,
            'so_lan_thu_sai' => 0,
            'thoi_gian_tao' => now(),
        ]);
        $token = 'synthetic-audit-reset-fixture';
        Cache::put('password_reset_'.$token, ['user_id' => $actor->getKey(), 'otp_id' => $otpId, 'email' => $actor->email], 60);
        $payload = [
            'email' => $actor->email,
            'reset_token' => $token,
            'mat_khau_moi' => 'AfterAuditReset#12',
            'xac_nhan_mat_khau_moi' => 'AfterAuditReset#12',
        ];

        $failOnce = true;
        DB::listen(function (QueryExecuted $query) use (&$failOnce): void {
            if ($failOnce && str_starts_with($query->sql, 'delete from `sessions` where `user_id`')) {
                $failOnce = false;
                throw new RuntimeException('synthetic transactional failure');
            }
        });
        $this->postJson('/api/v1/auth/reset-password', $payload)->assertInternalServerError();
        $this->assertFalse($failOnce);
        $this->assertTrue(Hash::check('BeforeAuditReset#12', $actor->fresh()->mat_khau));
        $this->assertStringNotContainsString('PASSWORD_RESET', $this->auditOutput());

        $result = $this->postJson('/api/v1/auth/reset-password', $payload)->assertOk();
        $this->assertTrue(Hash::check('AfterAuditReset#12', $actor->fresh()->mat_khau));
        $this->assertEvent('PASSWORD_RESET', 'success', $result->headers->get('X-Request-Id'));
        $this->assertStringNotContainsString($token, $this->auditOutput());
    }

    private function assertEvent(string $event, string $outcome, ?string $traceId, ?int $actorId = null): void
    {
        $this->assertNotNull($traceId);
        $records = array_map(fn (string $line) => json_decode($line, true, 512, JSON_THROW_ON_ERROR), preg_split('/\R/', trim($this->auditOutput()), -1, PREG_SPLIT_NO_EMPTY));
        $matches = array_values(array_filter($records, fn (array $record) => ($record['context']['event'] ?? null) === $event
            && ($record['context']['trace_id'] ?? null) === $traceId));
        $this->assertCount(1, $matches, 'Expected exactly one '.$event.' event');
        $context = $matches[0]['context'];
        $this->assertSame(['event', 'actor_id', 'outcome', 'route', 'trace_id', 'timestamp'], array_keys($context));
        $this->assertSame($actorId, $context['actor_id']);
        $this->assertSame($outcome, $context['outcome']);
        $this->assertNotEmpty($context['timestamp']);
    }

    private function auditOutput(): string
    {
        $paths = glob($this->directory.'/security-*.log') ?: [];

        return implode('', array_map('file_get_contents', $paths));
    }
}
