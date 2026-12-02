<?php

namespace App\Logging;

use Illuminate\Log\Logger;
use Illuminate\Log\LogManager;

final class RedactingLogManager extends LogManager
{
    protected function createEmergencyLogger(): Logger
    {
        $logger = parent::createEmergencyLogger();
        (new ConfigureSecurityLogging)($logger);

        return $logger;
    }
}
