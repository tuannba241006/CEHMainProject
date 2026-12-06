<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StaffScanRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'ma_su_kien' => ['required', 'integer', 'min:1'],
            'che_do_quet' => ['required', 'in:CHECK_IN,CHECK_OUT'],
            'chuoi_qr_ve' => ['required', 'string', 'regex:/^CEH1\.[0-9a-fA-F-]{36}\.[0-9]+\.[0-9]+\.[0-9a-f]{64}$/'],
        ];
    }

    public function messages(): array
    {
        return [
            'ma_su_kien.required' => 'Vui lòng chọn sự kiện cần soát vé.',
            'ma_su_kien.integer' => 'Sự kiện không hợp lệ. Vui lòng chọn lại.',
            'ma_su_kien.min' => 'Sự kiện không hợp lệ. Vui lòng chọn lại.',
            'che_do_quet.required' => 'Vui lòng chọn chế độ vào hoặc ra.',
            'che_do_quet.in' => 'Chế độ soát vé không hợp lệ. Vui lòng chọn vào hoặc ra.',
            'chuoi_qr_ve.required' => 'Vui lòng quét hoặc nhập mã vé của sinh viên.',
            'chuoi_qr_ve.string' => 'Mã vé không hợp lệ. Vui lòng quét lại mã QR trên vé.',
            'chuoi_qr_ve.regex' => 'Mã vé không đúng định dạng. Vui lòng quét lại mã QR trên vé.',
        ];
    }
}
