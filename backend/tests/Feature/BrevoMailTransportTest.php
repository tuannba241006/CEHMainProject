<?php

namespace Tests\Feature;

use App\Mail\UpcomingEventReminderMail;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Mailer\Exception\TransportException;

class BrevoMailTransportTest extends TestCase
{
    public function test_brevo_api_transport_sends_transactional_email_payload(): void
    {
        Http::fake([
            'https://api.brevo.com/v3/smtp/email' => Http::response([
                'messageId' => '<brevo-test-id@smtp-relay.mailin.fr>',
            ], 201),
        ]);

        config()->set('mail.default', 'brevo');
        config()->set('mail.from.address', 'no-reply@bot-keep.xyz');
        config()->set('mail.from.name', 'Campus Event Hub UIT');
        config()->set('services.brevo.api_key', 'xkeysib-test-secret-key');

        Mail::html('<p>Ma OTP cua ban la <strong>123456</strong></p>', function ($message): void {
            $message->to('22520001@gm.uit.edu.vn', 'Nguyen Van An')
                ->subject('[Campus Event Hub] Ma OTP xac thuc');
        });

        Http::assertSent(function ($request): bool {
            $data = $request->data();

            return $request->url() === 'https://api.brevo.com/v3/smtp/email'
                && $request->hasHeader('api-key', 'xkeysib-test-secret-key')
                && ($data['sender']['email'] ?? null) === 'no-reply@bot-keep.xyz'
                && ($data['sender']['name'] ?? null) === 'Campus Event Hub UIT'
                && ($data['to'][0]['email'] ?? null) === '22520001@gm.uit.edu.vn'
                && ($data['subject'] ?? null) === '[Campus Event Hub] Ma OTP xac thuc'
                && str_contains((string) ($data['htmlContent'] ?? ''), '123456');
        });
    }

    public function test_brevo_api_transport_throws_when_api_key_missing(): void
    {
        config()->set('mail.default', 'brevo');
        config()->set('services.brevo.api_key', '');

        $this->expectException(TransportException::class);

        Mail::raw('Test missing key', function ($message): void {
            $message->to('22520001@gm.uit.edu.vn')
                ->subject('Missing key test');
        });
    }

    public function test_brevo_api_transport_throws_on_brevo_http_error(): void
    {
        Http::fake([
            'https://api.brevo.com/v3/smtp/email' => Http::response([
                'code' => 'unauthorized',
                'message' => 'Key not found',
            ], 401),
        ]);

        config()->set('mail.default', 'brevo');
        config()->set('services.brevo.api_key', 'xkeysib-invalid');

        $this->expectException(TransportException::class);

        Mail::raw('Test unauthorized key', function ($message): void {
            $message->to('22520001@gm.uit.edu.vn')
                ->subject('Error response test');
        });
    }

    public function test_email_templates_use_configured_frontend_url(): void
    {
        config()->set('app.frontend_url', 'https://ceh-das.bot-keep.xyz');

        $html = (new UpcomingEventReminderMail(
            recipientName: 'Nguyễn Văn An',
            eventName: 'Ngày hội Việc làm CNTT UIT',
            eventStartTime: '08:30 10/12/2026',
            roomName: 'Hội trường A · Cơ sở 1 (Thủ Đức)',
            ticketUuid: '11111111-2222-3333-4444-555555555555',
            ticketId: 55,
            canCancel: true,
            cancelDeadline: '04:30 10/12/2026',
        ))->render();

        $this->assertStringContainsString('https://ceh-das.bot-keep.xyz/#/student/tickets', $html);
        $this->assertStringNotContainsString('http://localhost', $html);
    }

    public function test_ceh_test_mail_command_succeeds(): void
    {
        Mail::fake();

        $this->artisan('ceh:test-mail', ['to' => '22520001@gm.uit.edu.vn'])
            ->assertExitCode(0);
    }
}
