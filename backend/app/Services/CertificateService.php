<?php

namespace App\Services;

use App\Exceptions\BusinessException;
use App\Models\ChungNhan;
use App\Models\DangKy;
use App\Models\SuKien;
use Dompdf\Dompdf;
use Dompdf\Options;
use Endroid\QrCode\QrCode;
use Endroid\QrCode\Writer\SvgWriter;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;

class CertificateService
{
    public function __construct(
        protected CryptoService $cryptoService,
        protected AuditLogService $auditLogService
    ) {}

    /**
     * Mask full name according to Decree 13/2023/ND-CP (e.g. "Nguyễn Văn An" -> "Nguyễn V** A").
     */
    public static function maskName(string $fullName): string
    {
        $parts = preg_split('/\s+/u', trim($fullName), -1, PREG_SPLIT_NO_EMPTY);
        if (empty($parts)) {
            return '***';
        }

        if (count($parts) === 1) {
            $first = mb_substr($parts[0], 0, 1);
            $last = mb_strlen($parts[0]) > 2 ? mb_substr($parts[0], -1, 1) : '';

            return $first.'**'.$last;
        }

        if (count($parts) === 2) {
            return $parts[0].' '.mb_substr($parts[1], 0, 1).'**';
        }

        // 3 or more words
        $first = $parts[0];
        $last = mb_substr($parts[count($parts) - 1], 0, 1);
        $middle = mb_substr($parts[1], 0, 1).'**';

        return "{$first} {$middle} {$last}";
    }

    /**
     * Mask MSSV according to Decree 13/2023/ND-CP (e.g. "22520001" -> "2252****").
     */
    public static function maskMssv(string $mssv): string
    {
        $len = strlen($mssv);
        if ($len <= 4) {
            return str_repeat('*', $len);
        }

        return substr($mssv, 0, 4).str_repeat('*', $len - 4);
    }

    /**
     * Issue or retrieve certificate for a ticket (Idempotent - UC-CERT-01).
     */
    public function issueOrGetCertificate(int $ticketId, int $userId): array
    {
        $snapshot = DangKy::findOrFail($ticketId);

        return DB::transaction(function () use ($snapshot, $ticketId, $userId): array {
            SuKien::whereKey($snapshot->ma_su_kien)->lockForUpdate()->firstOrFail();
            $ticket = DangKy::with('suKien.donViToChuc', 'taiKhoan')->whereKey($ticketId)->lockForUpdate()->firstOrFail();

            if ((int) $ticket->ma_tai_khoan !== $userId) {
                throw new BusinessException(
                    'FORBIDDEN',
                    'Bạn không có quyền thực hiện thao tác này',
                    null,
                    403
                );
            }

            if (! $ticket->isEligibleForBenefits()) {
                throw new BusinessException(
                    'NOT_ELIGIBLE',
                    'Bạn chưa đủ điều kiện nhận Giấy chứng nhận cho sự kiện này.',
                    null,
                    403
                );
            }

            $existing = ChungNhan::with('dangKy.suKien.donViToChuc', 'dangKy.taiKhoan')
                ->where('ma_dang_ky', $ticket->ma_dang_ky)
                ->lockForUpdate()
                ->first();

            if ($existing) {
                if ($existing->da_thu_hoi) {
                    throw new BusinessException(
                        'CERT_REVOKED',
                        'Giấy chứng nhận này đã bị thu hồi.',
                        null,
                        403
                    );
                }

                return [
                    'certificate' => $existing,
                    'created' => false,
                ];
            }

            $hash = $this->cryptoService->signCertificate(
                $ticket->ma_dang_ky,
                $ticket->ma_tai_khoan,
                $ticket->ma_su_kien
            );

            $cert = ChungNhan::create([
                'ma_dang_ky' => $ticket->ma_dang_ky,
                'ma_hash' => $hash,
                'ngay_cap' => now(),
                'da_thu_hoi' => false,
                'thoi_gian_thu_hoi' => null,
                'nguoi_thu_hoi' => null,
            ]);

            return [
                'certificate' => $cert->load('dangKy.suKien.donViToChuc', 'dangKy.taiKhoan'),
                'created' => true,
            ];
        }, 3);
    }

    /**
     * Get paginated list of student's certificates (UC-CERT-01).
     */
    public function getMyCertificates(int $userId, int $perPage = 10): LengthAwarePaginator
    {
        return ChungNhan::whereHas('dangKy', function ($q) use ($userId) {
            $q->where('ma_tai_khoan', $userId);
        })
            ->with('dangKy.suKien.donViToChuc', 'dangKy.taiKhoan')
            ->orderByDesc('ngay_cap')
            ->paginate($perPage);
    }

    /**
     * Retrieve certificate for download, verifying ownership and non-revocation (UC-CERT-01).
     */
    public function getCertificateForDownload(int $certId, int $userId, bool $isAdmin = false): ChungNhan
    {
        $cert = ChungNhan::with('dangKy.suKien.donViToChuc', 'dangKy.taiKhoan')->findOrFail($certId);

        if (! $isAdmin && (int) ($cert->dangKy?->ma_tai_khoan) !== $userId) {
            throw new BusinessException(
                'FORBIDDEN',
                'Bạn không có quyền thực hiện thao tác này',
                null,
                403
            );
        }

        if ($cert->da_thu_hoi) {
            throw new BusinessException(
                'CERT_REVOKED',
                'Giấy chứng nhận này đã bị thu hồi.',
                null,
                403
            );
        }

        if (! $cert->dangKy?->isEligibleForBenefits()) {
            throw new BusinessException('NOT_ELIGIBLE', 'Vé không còn đủ điều kiện nhận chứng nhận.', null, 403);
        }

        return $cert;
    }

    /**
     * Generate standard PDF vector stream for certificate.
     */
    public function generatePdf(ChungNhan $certificate): string
    {
        $certificate->loadMissing('dangKy.suKien.donViToChuc', 'dangKy.taiKhoan');
        $ticket = $certificate->dangKy;
        $event = $ticket->suKien;
        $verifyUrl = rtrim(config('app.frontend_url'), '/').'/verify-certificate/'.$certificate->ma_hash;
        $qr = (new SvgWriter)->write(
            new QrCode(data: $verifyUrl, size: 300, margin: 24),
            options: [SvgWriter::WRITER_OPTION_EXCLUDE_XML_DECLARATION => true]
        );
        $options = new Options([
            'defaultFont' => 'DejaVu Sans',
            'isRemoteEnabled' => false,
            'isPhpEnabled' => false,
            'isJavascriptEnabled' => false,
            'chroot' => [base_path('vendor/dompdf/dompdf/lib/fonts')],
            'isFontSubsettingEnabled' => true,
        ]);
        $pdf = new Dompdf($options);
        $pdf->loadHtml(view('certificates.participation', [
            'student' => $ticket->taiKhoan,
            'event' => $event,
            'certificate' => $certificate,
            'result' => $ticket->participationResult(),
            'creditRate' => (float) $ticket->ti_le_drl * 100,
            'verifyUrl' => $verifyUrl,
            'qrDataUri' => $qr->getDataUri(),
        ])->render(), 'UTF-8');
        $pdf->setPaper('A4');
        $pdf->render();

        return $pdf->output();
    }

    /**
     * Public verification of certificate by hash (UC-CERT-01.AC.1).
     */
    public function verifyPublic(string $hash): ChungNhan
    {
        return ChungNhan::where('ma_hash', $hash)
            ->with('dangKy.suKien.donViToChuc', 'dangKy.taiKhoan')
            ->firstOrFail();
    }

    /**
     * Admin list certificates with search and filters (UC-CERT-01.AC.2).
     */
    public function adminListCertificates(array $filters, int $perPage = 15): LengthAwarePaginator
    {
        $query = ChungNhan::with('dangKy.suKien.donViToChuc', 'dangKy.taiKhoan')
            ->orderByDesc('id');

        if (! empty($filters['q'])) {
            $term = trim($filters['q']);
            $query->where(function ($q) use ($term) {
                $q->where('ma_hash', 'like', "%{$term}%")
                    ->orWhereHas('dangKy.taiKhoan', function ($tq) use ($term) {
                        $tq->where('mssv', 'like', "%{$term}%")
                            ->orWhere('ho_ten', 'like', "%{$term}%");
                    });
            });
        }

        if (! empty($filters['ma_su_kien'])) {
            $query->whereHas('dangKy', function ($dq) use ($filters) {
                $dq->where('ma_su_kien', (int) $filters['ma_su_kien']);
            });
        }

        if (isset($filters['da_thu_hoi'])) {
            $val = filter_var($filters['da_thu_hoi'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
            if ($val !== null) {
                $query->where('da_thu_hoi', $val);
            }
        }

        return $query->paginate($perPage);
    }

    /**
     * Revoke certificate (UC-CERT-01.AC.2).
     */
    public function revokeCertificate(int $certId, string $reason, int $adminId): ChungNhan
    {
        $snapshot = ChungNhan::with('dangKy')->findOrFail($certId);

        return DB::transaction(function () use ($snapshot, $certId, $reason, $adminId): ChungNhan {
            SuKien::whereKey($snapshot->dangKy->ma_su_kien)->lockForUpdate()->firstOrFail();
            DangKy::whereKey($snapshot->ma_dang_ky)->lockForUpdate()->firstOrFail();
            $cert = ChungNhan::with('dangKy.suKien.donViToChuc', 'dangKy.taiKhoan')->whereKey($certId)->lockForUpdate()->firstOrFail();

            if (! $cert->da_thu_hoi) {
                DB::transaction(function () use ($cert, $reason, $adminId) {
                    $cert->update([
                        'da_thu_hoi' => true,
                        'thoi_gian_thu_hoi' => now(),
                        'nguoi_thu_hoi' => $adminId,
                    ]);

                    $this->auditLogService->logAudit(
                        action: 'REVOKE_CERTIFICATE',
                        eventId: $cert->dangKy?->ma_su_kien,
                        regId: $cert->ma_dang_ky,
                        targetUserId: $cert->dangKy?->ma_tai_khoan,
                        prevStatus: 'HOP_LE',
                        nextStatus: 'DA_THU_HOI',
                        reason: $reason,
                        actorUserId: $adminId
                    );
                });
            }

            return $cert->fresh(['dangKy.suKien.donViToChuc', 'dangKy.taiKhoan']);
        }, 3);
    }
}
