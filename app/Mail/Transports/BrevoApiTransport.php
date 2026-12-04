<?php

namespace App\Mail\Transports;

use Illuminate\Support\Facades\Http;
use Stringable;
use Symfony\Component\Mailer\Exception\TransportException;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mailer\Transport\AbstractTransport;
use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\Email;
use Symfony\Component\Mime\MessageConverter;

class BrevoApiTransport extends AbstractTransport implements Stringable
{
    public function __construct(
        protected string $apiKey,
        protected string $endpoint = 'https://api.brevo.com/v3/smtp/email',
        protected int $timeout = 15,
    ) {
        parent::__construct();
    }

    protected function doSend(SentMessage $message): void
    {
        if (trim($this->apiKey) === '') {
            throw new TransportException('BREVO_API_KEY chưa được cấu hình để gửi email qua Brevo API.');
        }

        $email = MessageConverter::toEmail($message->getOriginalMessage());
        $payload = $this->buildPayload($email);

        $response = Http::timeout($this->timeout)
            ->acceptJson()
            ->withHeaders([
                'api-key' => $this->apiKey,
            ])
            ->post($this->endpoint, $payload);

        if ($response->failed()) {
            $body = $response->body();

            throw new TransportException(
                sprintf('Brevo API trả về lỗi HTTP %d: %s', $response->status(), $body),
                $response->status()
            );
        }
    }

    /**
     * @return array<string, mixed>
     */
    protected function buildPayload(Email $email): array
    {
        $fromAddresses = $email->getFrom();
        $senderAddress = $fromAddresses[0] ?? new Address(
            (string) config('mail.from.address', 'no-reply@bot-keep.xyz'),
            (string) config('mail.from.name', config('app.name', 'Campus Event Hub'))
        );

        $sender = ['email' => $senderAddress->getAddress()];
        if ($senderAddress->getName() !== '') {
            $sender['name'] = $senderAddress->getName();
        }

        $payload = [
            'sender' => $sender,
            'to' => $this->formatAddresses($email->getTo()),
            'subject' => (string) ($email->getSubject() ?? ''),
        ];

        $cc = $this->formatAddresses($email->getCc());
        if ($cc !== []) {
            $payload['cc'] = $cc;
        }

        $bcc = $this->formatAddresses($email->getBcc());
        if ($bcc !== []) {
            $payload['bcc'] = $bcc;
        }

        $replyTo = $email->getReplyTo();
        if ($replyTo !== []) {
            $reply = ['email' => $replyTo[0]->getAddress()];
            if ($replyTo[0]->getName() !== '') {
                $reply['name'] = $replyTo[0]->getName();
            }
            $payload['replyTo'] = $reply;
        }

        $htmlBody = $email->getHtmlBody();
        if (is_string($htmlBody) && $htmlBody !== '') {
            $payload['htmlContent'] = $htmlBody;
        }

        $textBody = $email->getTextBody();
        if (is_string($textBody) && $textBody !== '') {
            $payload['textContent'] = $textBody;
        }

        if (! isset($payload['htmlContent']) && ! isset($payload['textContent'])) {
            $payload['textContent'] = '';
        }

        $attachments = [];
        foreach ($email->getAttachments() as $attachment) {
            $attachments[] = [
                'name' => $attachment->getFilename() ?: 'attachment',
                'content' => base64_encode($attachment->getBody()),
            ];
        }

        if ($attachments !== []) {
            $payload['attachment'] = $attachments;
        }

        return $payload;
    }

    /**
     * @param  array<int, Address>  $addresses
     * @return array<int, array{email: string, name?: string}>
     */
    protected function formatAddresses(array $addresses): array
    {
        return array_map(static function (Address $address): array {
            $entry = ['email' => $address->getAddress()];
            if ($address->getName() !== '') {
                $entry['name'] = $address->getName();
            }

            return $entry;
        }, $addresses);
    }

    public function __toString(): string
    {
        return 'brevo';
    }
}
