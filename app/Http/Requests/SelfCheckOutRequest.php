<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class SelfCheckOutRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $code = $this->input('manual_code') ?? $this->input('totp_code') ?? $this->input('dynamic_totp_code');
        if (is_string($code)) {
            $code = strtoupper(preg_replace('/[\s-]+/', '', $code));
        }
        $this->merge([
            'device_id' => $this->header('X-Device-Id'),
            'totp_code' => $code,
        ]);
    }

    public function rules(): array
    {
        return [
            'ma_su_kien' => ['required', 'integer', 'min:1'],
            'totp_code' => ['nullable', 'required_without:qr_token', 'prohibits:qr_token', 'string', 'regex:/\A[A-HJ-NP-Z2-9]{8}\z/'],
            'qr_token' => ['nullable', 'required_without:totp_code', 'prohibits:totp_code', 'string', 'max:160', 'regex:/\ACEH2K\.[1-9][0-9]*\.[1-9][0-9]*\.(IN|OUT)\.[0-9]{1,12}\.[A-Za-z0-9_-]{43}\z/'],
            'device_id' => ['required', 'string', 'min:8', 'max:100'],
            'client_fingerprint' => ['nullable', 'string', 'max:255'],
        ];
    }
}
