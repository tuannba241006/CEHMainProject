<?php

namespace Tests\Unit\Security;

use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\Context;
use Illuminate\Support\Facades\Log;
use JsonSerializable;
use Monolog\Handler\StreamHandler;
use PDOException;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;

class SensitiveDataRedactionTest extends TestCase
{
    private string $directory;

    protected function setUp(): void
    {
        parent::setUp();

        $this->directory = sys_get_temp_dir().'/ceh-log-'.bin2hex(random_bytes(8));
        mkdir($this->directory, 0700);

        config([
            'logging.default' => 'stack',
            'logging.channels.stack.channels' => ['single', 'stderr'],
            'logging.channels.single.path' => $this->directory.'/single.log',
            'logging.channels.stderr.handler' => StreamHandler::class,
            'logging.channels.stderr.handler_with' => ['stream' => $this->directory.'/stderr.log'],
            'logging.channels.security.path' => $this->directory.'/security.log',
            'logging.channels.emergency.path' => $this->directory.'/emergency.log',
        ]);
    }

    protected function tearDown(): void
    {
        foreach (glob($this->directory.'/*') as $file) {
            unlink($file);
        }
        rmdir($this->directory);

        parent::tearDown();
    }

    public static function destinations(): array
    {
        return [
            'direct channel with placeholders' => ['single', ['single.log']],
            'direct Monolog channel' => ['stderr', ['stderr.log']],
            'default logging stack' => ['stack', ['single.log', 'stderr.log']],
        ];
    }

    #[DataProvider('destinations')]
    public function test_formatted_output_redacts_sensitive_data_before_interpolation(string $channel, array $files): void
    {
        $nested = ['opaque' => 'FAKE-DEPTH'];
        for ($level = 0; $level < 20; $level++) {
            $nested = ['deeper' => $nested];
        }

        $object = new class implements JsonSerializable
        {
            public function jsonSerialize(): string
            {
                throw new RuntimeException('Untrusted object must not be serialized');
            }

            public function __toString(): string
            {
                throw new RuntimeException('Untrusted object must not be stringified');
            }
        };

        Context::add(['db_password' => 'FAKE-EXTRA-PASSWORD', 'phase' => 'context-fixture-phase']);

        Log::channel($channel)->warning("Outcome {outcome} for {PasswordConfirmation}; object={object}\nforged record", [
            'outcome' => 'validated',
            'PasswordConfirmation' => 'FAKE-INTERPOLATED',
            'PaSsWoRd' => 'FAKE-PASSWORD',
            'APP_PREVIOUS_KEYS' => 'FAKE-APP-PREVIOUS',
            'REDIS_PASSWORD' => 'FAKE-REDIS-PASSWORD',
            'POSTMARK_API_KEY' => 'FAKE-POSTMARK-KEY',
            'RESEND_API_KEY' => 'FAKE-RESEND-KEY',
            'SLACK_BOT_USER_OAUTH_TOKEN' => 'FAKE-SLACK-BOT',
            'AWS_ACCESS_KEY_ID' => 'FAKE-AWS-ACCESS-KEY',
            'LOG_SLACK_WEBHOOK_URL' => 'FAKE-SLACK-WEBHOOK',
            'inline_config' => 'MEMCACHED_PASSWORD=FAKE-MEMCACHED; REDIS_PASSWORD: FAKE-INLINE-REDIS',
            'mixed_line' => 'route=fixture-path password=FAKE-FOLLOWED-KEY payload suffix',
            'Mat-Khau-Hien-Tai' => 'FAKE-LOCALIZED',
            'otp_code' => 'FAKE-OTP',
            'ACCESS_TOKEN' => 'FAKE-ACCESS',
            'trace_id' => 'fixture-trace-123',
            'headers' => [
                'HTTP_AUTHORIZATION' => ['Bearer FAKE-AUTHORIZATION'],
                'Cookie' => ['laravel_session=FAKE-COOKIE'],
                'Set-Cookie' => 'foo=FAKE-SET-COOKIE; bar=FAKE-SECOND-COOKIE',
                'X-Cron-Secret' => 'FAKE-CRON',
            ],
            'json' => '{"profile":{"totpSecret":"FAKE-TOTP","name":"fixture-label"},"refresh_token":"FAKE-REFRESH"}',
            'target' => 'https://example.invalid/?%61ccess_token=FAKE-QUERY&mode=api',
            'cookie_line' => 'Cookie: sid=FAKE-COOKIE-LINE; second=FAKE-COOKIE-LINE-TWO',
            'authorization_line' => 'HTTP_AUTHORIZATION: Basic FAKE-BASIC',
            'extra_message' => 'Authorization Bearer FAKE-BEARER',
            'connection' => 'mysql://fixture-user:FAKE-URL-PASSWORD@example.invalid/db',
            'note' => 'password = FAKE-UNQUOTED FIRST-PASSWORD-SUFFIX',
            'sql' => 'select FAKE-RAW-SQL',
            'bindings' => ['FAKE-BINDINGS'],
            'deep' => $nested,
            'object' => $object,
        ]);

        foreach ($files as $file) {
            $formatted = file_get_contents($this->directory.'/'.$file);
            self::assertStringContainsString('validated', $formatted);
            self::assertStringContainsString('fixture-trace-123', $formatted);
            self::assertStringContainsString('context-fixture-phase', $formatted);
            self::assertStringContainsString('fixture-label', $formatted);
            self::assertStringContainsString('mode=api', $formatted);
            self::assertStringContainsString('[REDACTED]', $formatted);
            self::assertStringNotContainsString('FAKE-', $formatted);
            self::assertStringNotContainsString('FIRST-PASSWORD-SUFFIX', $formatted);
            self::assertCount(1, file($this->directory.'/'.$file, FILE_IGNORE_NEW_LINES));
        }
    }

    public function test_default_exception_report_is_safe_for_database_and_unexpected_errors(): void
    {
        report(new QueryException(
            'mysql',
            'select * from users where email = ?',
            ['FAKE-SQL-BINDING'],
            new PDOException('FAKE-DRIVER-EXCEPTION'),
        ));
        report(new RuntimeException('FAKE-UNEXPECTED-EXCEPTION'));

        $formatted = file_get_contents($this->directory.'/single.log');
        self::assertStringContainsString('Application exception', $formatted);
        self::assertStringContainsString('QueryException', $formatted);
        self::assertStringContainsString('RuntimeException', $formatted);
        self::assertStringNotContainsString('FAKE-', $formatted);
        self::assertStringNotContainsString('select * from users', $formatted);
        self::assertStringNotContainsString('stacktrace', $formatted);
    }

    public function test_emergency_fallback_redacts_failed_channel_configuration_and_default_reports(): void
    {
        config(['logging.default' => 'stderr', 'logging.channels.stderr.driver' => 'FAKE-BAD-DRIVER']);

        Log::channel('stderr')->notice('Credential {token}', ['token' => 'FAKE-EMERGENCY-CREDENTIAL']);
        report(new RuntimeException('FAKE-EMERGENCY-EXCEPTION'));

        $formatted = file_get_contents($this->directory.'/emergency.log');
        self::assertStringContainsString('Unable to create configured logger', $formatted);
        self::assertStringContainsString('InvalidArgumentException', $formatted);
        self::assertStringContainsString('Credential [REDACTED]', $formatted);
        self::assertStringContainsString('Application exception', $formatted);
        self::assertStringContainsString('RuntimeException', $formatted);
        self::assertStringNotContainsString('FAKE-', $formatted);
    }

    public function test_security_channel_produces_redacted_json_records(): void
    {
        Log::channel('security')->notice('AUTH_TEST', ['trace_id' => 'fixture-trace', 'token' => 'FAKE-AUDIT-TOKEN']);

        $files = glob($this->directory.'/security-*.log');
        self::assertCount(1, $files);

        $formatted = file_get_contents($files[0]);
        $audit = json_decode($formatted, associative: true, flags: JSON_THROW_ON_ERROR);
        self::assertSame('AUTH_TEST', $audit['message']);
        self::assertSame('fixture-trace', $audit['context']['trace_id']);
        self::assertSame('[REDACTED]', $audit['context']['token']);
        self::assertStringNotContainsString('FAKE-', $formatted);
        self::assertSame(14, config('logging.channels.security.max_files'));
    }
}
