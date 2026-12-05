<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        DB::table('su_kien')->where('cong_check_in_mo', true)
            ->where(fn ($query) => $query->where('cong_check_out_mo', true)->orWhereNotNull('thoi_gian_ket_thuc_thuc_te'))
            ->update(['cong_check_in_mo' => false]);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        // A rollback must not reopen attendance gates or erase the recorded event end.
    }
};
