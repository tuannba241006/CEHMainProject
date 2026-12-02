<?php

namespace App\Logging;

use Throwable;

final class ExceptionLogContext
{
    /** @return array{type: string, file: string, line: int} */
    public static function from(Throwable $exception): array
    {
        return [
            'type' => get_debug_type($exception),
            'file' => basename($exception->getFile()),
            'line' => $exception->getLine(),
        ];
    }
}
