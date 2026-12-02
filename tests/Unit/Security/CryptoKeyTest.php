<?php

namespace Tests\Unit\Security;

use App\Services\CryptoService;
use Illuminate\Foundation\Testing\TestCase;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;

class CryptoKeyTest extends TestCase
{
    private const FIXTURE_KEY = 'ceh-signature-compat-fixture-key';

    private const TICKET_ID = '550e8400-e29b-41d4-a716-446655440000';

    private const TICKET_SIGNATURE = '90500cf050c9a8741b4cc94d0e8dc021437e798bc77a394d0b8671e0738d320f';

    private const CERTIFICATE_SIGNATURE = 'bed0ddabe444b992fd1ae56885267e4066ebd8711d0d08f7638a26e645ef0766';

    #[DataProvider('validKeys')]
    public function test_existing_signatures_still_verify_with_the_same_key_bytes(string $key): void
    {
        config(['app.key' => $key]);

        $crypto = new CryptoService;

        $this->assertSame(self::TICKET_SIGNATURE, $crypto->signTicket(self::TICKET_ID, 101, 202));
        $this->assertTrue($crypto->verifyTicket(self::TICKET_SIGNATURE, self::TICKET_ID, 101, 202));

        $this->assertSame(self::CERTIFICATE_SIGNATURE, $crypto->signCertificate(15, 101, 202));
        $this->assertTrue($crypto->verifyCertificate(self::CERTIFICATE_SIGNATURE, 15, 101, 202));
    }

    #[DataProvider('invalidKeys')]
    public function test_signing_fails_closed_when_key_is_unusable(?string $key): void
    {
        config(['app.key' => $key]);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Application signing key is missing or invalid.');

        (new CryptoService)->signTicket(self::TICKET_ID, 101, 202);
    }

    #[DataProvider('invalidKeys')]
    public function test_verification_fails_closed_when_key_is_unusable(?string $key): void
    {
        config(['app.key' => $key]);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Application signing key is missing or invalid.');

        (new CryptoService)->verifyCertificate(self::CERTIFICATE_SIGNATURE, 15, 101, 202);
    }

    public static function validKeys(): array
    {
        return [
            'raw key' => [self::FIXTURE_KEY],
            'Laravel base64 key' => ['base64:'.base64_encode(self::FIXTURE_KEY)],
        ];
    }

    public static function invalidKeys(): array
    {
        return [
            'missing' => [null],
            'empty' => [''],
            'blank' => [str_repeat(' ', 32)],
            'raw key too short for the configured cipher' => ['short-key'],
            'empty base64 payload' => ['base64:'],
            'malformed base64' => ['base64:not-valid!'],
            'decoded key too short for the configured cipher' => ['base64:'.base64_encode('short-key')],
        ];
    }
}
