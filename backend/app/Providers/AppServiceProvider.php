<?php

namespace App\Providers;

use App\Mail\Transports\BrevoApiTransport;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Mail::extend('brevo', function (array $config = []) {
            return new BrevoApiTransport(
                apiKey: (string) ($config['api_key'] ?? config('services.brevo.api_key', '')),
                endpoint: (string) ($config['endpoint'] ?? config('services.brevo.endpoint', 'https://api.brevo.com/v3/smtp/email')),
                timeout: (int) ($config['timeout'] ?? config('services.brevo.timeout', 15)),
            );
        });
    }
}
