<?php

use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;

require __DIR__.'/../vendor/autoload.php';
$app = require __DIR__.'/../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
if (! app()->environment('local') || DB::selectOne('SELECT DATABASE() AS name')->name !== 'ceh') {
    throw new RuntimeException('Read-only inventory requires local ceh.');
}
$runners = [];
foreach (glob('/proc/[0-9]*/cmdline') as $file) {
    $cmd = @file_get_contents($file);
    if ($cmd && preg_match('/phpunit|artisan\x00test|paratest/', $cmd)) {
        $runners[] = basename(dirname($file));
    }
}
echo json_encode([
    'server_time' => now()->toIso8601String(),
    'database' => DB::selectOne('SELECT DATABASE() AS name')->name,
    'queue' => config('queue.default'),
    'mail' => config('mail.default').'/'.config('mail.mailers.smtp.host'),
    'test_runner_pids' => $runners,
    'test_connections' => DB::select("SELECT ID, DB, COMMAND FROM information_schema.PROCESSLIST WHERE DB = 'ceh_test'"),
], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
