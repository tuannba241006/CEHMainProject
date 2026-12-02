<?php

namespace App\Logging;

use JsonException;
use Monolog\LogRecord;
use Monolog\Processor\ProcessorInterface;
use Monolog\Processor\PsrLogMessageProcessor;
use Throwable;

final class SensitiveDataProcessor implements ProcessorInterface
{
    private const REDACTED = '[REDACTED]';

    private const MAX_DEPTH = 8;

    private const MAX_TEXT_BYTES = 8192;

    private const SENSITIVE_KEYS = [
        'password', 'passwordconfirmation', 'confirmpassword', 'passwordhash',
        'oldpassword', 'currentpassword', 'newpassword', 'passphrase', 'dbpassword', 'mailpassword',
        'matkhau', 'matkhaucu', 'matkhaumoi', 'matkhauhientai', 'xacnhanmatkhau', 'xacnhanmatkhaumoi',
        'otp', 'otpcode', 'otphash', 'maotp', 'maotphash', 'totp', 'totpcode', 'dynamictotpcode', 'totpsecret',
        'token', 'tokenhash', 'resettoken', 'passwordresettoken', 'accesstoken', 'refreshtoken',
        'sessionid', 'sessiontoken', 'kiosktoken', 'kiosktokenhash', 'xkiosktoken',
        'authorization', 'proxyauthorization', 'httpauthorization',
        'cookie', 'httpcookie', 'setcookie', 'sessioncookie', 'laravelsession',
        'csrf', 'csrftoken', 'xcsrftoken', 'xsrf', 'xsrftoken', 'xxsrftoken',
        'apikey', 'xapikey', 'secret', 'clientsecret', 'secretaccesskey', 'awssecretaccesskey',
        'appkey', 'apppreviouskeys', 'cronsecret', 'xcronsecret', 'cronkey', 'crontoken', 'credential', 'credentials',
        'redispassword', 'memcachedpassword', 'redisurl', 'mailurl', 'dburl',
        'postmarkapikey', 'resendapikey', 'slackbotuseroauthtoken', 'awsaccesskeyid', 'logslackwebhookurl',
        'email', 'mssv', 'danhsachmssv', 'tendangnhap', 'hoten', 'sodienthoai', 'phonenumber',
        'sql', 'rawsql', 'bindings', 'sqlbindings', 'requestbody',
    ];

    public function __construct(private readonly PsrLogMessageProcessor $interpolate = new PsrLogMessageProcessor) {}

    public function __invoke(LogRecord $record): LogRecord
    {
        $message = $record->message;
        $exception = $record->context['exception'] ?? null;

        if ($exception instanceof Throwable && $exception->getMessage() !== ''
            && str_contains($message, $exception->getMessage())) {
            $message = 'Application exception';
        }

        $safeRecord = ($this->interpolate)($record->with(
            message: $this->cleanText($message, 0),
            context: $this->cleanArray($record->context, 0),
            extra: $this->cleanArray($record->extra, 0),
        ));

        return $safeRecord->with(message: $this->cleanText($safeRecord->message, 0));
    }

    private function cleanArray(array $data, int $depth): array
    {
        if ($depth >= self::MAX_DEPTH) {
            return [self::REDACTED];
        }

        $clean = [];
        foreach ($data as $key => $value) {
            $safeKey = is_string($key) ? $this->cleanText($key, $depth + 1) : $key;
            $clean[$safeKey] = is_string($key) && $this->sensitiveKey($key)
                ? self::REDACTED
                : $this->cleanValue($value, $depth + 1);
        }

        return $clean;
    }

    private function cleanValue(mixed $value, int $depth): mixed
    {
        return match (true) {
            is_array($value) => $this->cleanArray($value, $depth),
            is_string($value) => $this->cleanText($value, $depth),
            $value instanceof Throwable => ExceptionLogContext::from($value),
            is_scalar($value), $value === null => $value,
            default => self::REDACTED,
        };
    }

    private function sensitiveKey(string $key): bool
    {
        $key = rawurldecode($key);
        $normalized = strtolower(preg_replace('/[^a-z0-9]/i', '', $key) ?? '');

        if (in_array($normalized, self::SENSITIVE_KEYS, true)) {
            return true;
        }

        foreach (preg_split('/[\[\].]+/', $key) ?: [] as $part) {
            $normalizedPart = strtolower(preg_replace('/[^a-z0-9]/i', '', $part) ?? '');
            if (in_array($normalizedPart, self::SENSITIVE_KEYS, true)) {
                return true;
            }
        }

        return false;
    }

    private function cleanText(string $text, int $depth): string
    {
        if (strlen($text) > self::MAX_TEXT_BYTES || $depth >= self::MAX_DEPTH) {
            return self::REDACTED;
        }

        if (preg_match('/^\s*(?:\{\s*"|\[\s*[\[{"\d-])/', $text)) {
            try {
                $data = json_decode($text, associative: true, depth: 32, flags: JSON_THROW_ON_ERROR);
                if (is_array($data)) {
                    return json_encode($this->cleanArray($data, $depth + 1), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
                }
            } catch (JsonException) {
                // Treat malformed or excessively deep structured text as opaque.
                return self::REDACTED;
            }
        }

        if (preg_match('/\bSQLSTATE\b|\A\s*(?:select\b.+\bfrom|insert\s+into|update\b.+\bset|delete\s+from)\b/is', $text)) {
            return self::REDACTED;
        }

        $text = preg_replace('~([a-z][a-z0-9+.-]*://)[^@\s/?#]+@~i', '$1'.self::REDACTED.'@', $text) ?? self::REDACTED;

        $text = preg_replace_callback(
            '~([?&])([^=&\s\#]+)=([^&\s\#]*)~',
            fn (array $match): string => $this->sensitiveKey($match[2]) ? $match[1].$match[2].'='.self::REDACTED : $match[0],
            $text,
        ) ?? self::REDACTED;

        $text = preg_replace(
            '/\b((?:(?:proxy|http)[-_])?authorization|(?:(?:set|http)[-_])?cookie|x[-_]cron[-_]secret|x[-_]kiosk[-_]token|x[-_](?:xsrf|csrf)[-_]token)([ \t]*:[ \t]*)[^\r\n]*/i',
            '$1$2'.self::REDACTED,
            $text,
        ) ?? self::REDACTED;

        $text = preg_replace('/\b(Bearer)[ \t]+[a-z0-9._~+\/=|-]+/i', '$1 '.self::REDACTED, $text) ?? self::REDACTED;
        $text = preg_replace_callback(
            <<<'REGEX'
            ~(?<![\w.-])(["']?)([a-z_][a-z0-9_.-]*)\1([ \t]*[:=][ \t]*)(\[REDACTED\]|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|(?:(?![ \t]+["']?[a-z_][a-z0-9_.-]*["']?[ \t]*[:=])[^\r\n,;}\]&#])+)~i
            REGEX,
            fn (array $match): string => $this->sensitiveKey($match[2]) ? $match[1].$match[2].$match[1].$match[3].self::REDACTED : $match[0],
            $text,
        ) ?? self::REDACTED;

        $text = str_replace(["\u{0085}", "\u{2028}", "\u{2029}"], ' ', $text);

        return preg_replace('/[\x00-\x1F\x7F]+/', ' ', $text) ?? self::REDACTED;
    }
}
