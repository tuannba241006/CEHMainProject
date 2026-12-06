import { useState, useEffect, useMemo } from "react"
import { useApp } from "../../context/AppContext"
import { useUser } from "../../context/UserContext"
import { useToast } from "../../components/Toast"
import { getApiErrorMessage } from "../../api/errors"
import {
  CertificateBadge,
  CertificatePreview,
} from "../management/AffairsOperations"
import type { Certificate } from "../../context/AppContext"
import type { Ticket as ContractTicket } from "../../data/contract"
import { certificatesService } from "../../api/services/certificates.service"
import { ticketsService } from "../../api/services/tickets.service"
import { triggerFileDownload } from "../../api/client"
import {
  GraduationCap,
  Award,
  CheckCircle2,
  Clock,
  FileCheck2,
  Printer,
  Eye,
  Info,
  ShieldCheck,
  Search,
} from "lucide-react"

interface Props {
  onBack: () => void
  onVerify: () => void
}

export default function Achievements({ onBack, onVerify }: Props) {
  const { user } = useUser()
  const { showToast } = useToast()
  const { certificates } = useApp()
  const [preview, setPreview] = useState<Certificate | null>(null)
  const [remoteCertificates, setRemoteCertificates] = useState<Certificate[] | null>(null)
  const [remoteTickets, setRemoteTickets] = useState<ContractTicket[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState("")
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let active = true
    async function loadAchievements() {
      setLoading(true)
      setLoadError("")
      try {
        async function loadHistory() {
          const all: ContractTicket[] = []
          let page = 1
          let lastPage = 1
          do {
            const response = await ticketsService.mine({ tab: "history", limit: 100, page })
            all.push(...response.data)
            lastPage = Number(response.meta?.tong_so_trang ?? response.meta?.last_page ?? 1)
            page++
          } while (active && page <= lastPage)
          return { data: all }
        }
        const [certRes, tckRes] = await Promise.allSettled([
          certificatesService.mine(),
          loadHistory(),
        ])
        if (certRes.status === "fulfilled" && certRes.value?.data && Array.isArray(certRes.value.data) && active) {
          setRemoteCertificates(certRes.value.data as unknown as Certificate[])
        }
        if (tckRes.status === "fulfilled" && tckRes.value?.data && Array.isArray(tckRes.value.data) && active) {
          setRemoteTickets(tckRes.value.data)
        }
        if (active && (certRes.status === "rejected" || tckRes.status === "rejected")) {
          setLoadError("Không thể tải đầy đủ kết quả. Vui lòng thử lại.")
          if (tckRes.status === "rejected") setRemoteTickets([])
          if (certRes.status === "rejected") setRemoteCertificates([])
        }
      } catch {
        // keep local context fallback
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadAchievements()
    return () => {
      active = false
    }
  }, [reloadTick])

  const handleDownloadCertificate = async (certId: number | string) => {
    try {
      const blob = await certificatesService.download(certId)
      triggerFileDownload(blob, `chung-nhan-${certId}.pdf`, "application/pdf")
      showToast("Tải Giấy chứng nhận thành công.", "success")
    } catch (err: any) {
      console.error("Failed to download certificate:", err)
      const msg = getApiErrorMessage(err) || "Không thể tải Giấy chứng nhận số."
      showToast(msg, "error")
    }
  }

  const mappedTicketsAsResults = useMemo(() => {
    if (!remoteTickets || remoteTickets.length === 0) return []
    return remoteTickets
      .filter((t) => t.trang_thai === "DaCheckOut" || t.thoi_gian_check_in)
      .map((t) => {
        return {
          id: `AT-TCK-${t.ma_dang_ky}`,
          eventId: `EVT${t.ma_su_kien}`,
          title: t.ten_su_kien,
          studentId: user.studentId,
          studentName: user.name,
          checkin: t.thoi_gian_check_in ? new Date(t.thoi_gian_check_in).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "Chưa có dữ liệu",
          checkout: t.thoi_gian_check_out ? new Date(t.thoi_gian_check_out).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "Chưa có dữ liệu",
          validMinutes: t.thoi_luong_tham_du_phut ?? null,
          participationRatio: t.ty_le_tham_du_pct ?? null,
          proposedPoints: t.diem_drl_du_kien,
          officialPoints: t.diem_cong_thuc_nhan ?? undefined,
          certificateEligible: t.co_the_nhan_chung_nhan,
          status: (t.da_chot_drl ? "recognized" : "pending") as "recognized" | "pending",
          ruleVersion: "",
        }
      })
  }, [remoteTickets, user.studentId, user.name])

  const myResults =
    remoteTickets !== null
      ? mappedTicketsAsResults
      : []

  const myCertificates = useMemo(() => {
    if (remoteCertificates) {
      return remoteCertificates.map((c: any) => ({
        ...c,
        id: c.id,
        code: c.code || c.ma_hash?.slice(0, 16) || `CERT-${c.id}`,
        eventId: c.eventId || String(c.ma_su_kien),
        eventTitle: c.eventTitle || c.ten_su_kien || "Sự kiện học thuật",
        studentId: user.studentId,
        studentName: user.name,
        recipientName: user.name,
        issuedAt: c.issuedAt || c.ngay_cap,
        issuer: c.issuer || c.don_vi_to_chuc || "Chưa có dữ liệu",
        status: c.da_thu_hoi ? "revoked" : (c.status || "valid"),
        hash: c.ma_hash || c.hash,
        pdfUrl: c.file_pdf_url || c.pdfUrl,
      }))
    }
    return certificates.filter((item) => item.studentId === user.studentId)
  }, [remoteCertificates, certificates, user.studentId, user.name])
  const officialContribution = myResults.reduce(
    (sum, row) => sum + (row.officialPoints || 0),
    0,
  )

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {loadError && <p role="alert" className="mb-4 text-rose-700">{loadError} <button onClick={() => setReloadTick(t => t + 1)} className="underline">Thử lại</button></p>}
      {/* Web Breadcrumb */}
      <nav className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-500 font-medium">
          <button
            onClick={onBack}
            className="hover:text-indigo-600 transition-colors cursor-pointer"
          >
            Trang chủ
          </button>
          <span>/</span>
          <span className="text-slate-900 font-semibold">
            Bảng điểm Rèn luyện & Chứng nhận
          </span>
        </div>

        <button
          onClick={onVerify}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 text-indigo-700 text-xs font-semibold hover:bg-indigo-100 transition-colors cursor-pointer shadow-2xs"
        >
          <Search className="w-3.5 h-3.5" />
          <span>Tra cứu chứng chỉ số công khai</span>
        </button>
      </nav>

      {/* Official Academic Transcript Header */}
      <div className="bg-slate-900 rounded-2xl p-6 sm:p-8 text-white shadow-sm border border-slate-800 mb-8 relative">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg text-xs font-semibold bg-slate-800 text-indigo-300 border border-slate-700/80">
              <GraduationCap className="w-4 h-4 text-indigo-400" />
              <span>Hồ sơ tích lũy học vụ</span>
              <span>·</span>
              <span className="font-mono text-white">
                {user.name} ({user.studentId})
              </span>
            </div>
            <h1 className="font-display font-bold text-2xl sm:text-3xl text-white tracking-tight">
              Sổ theo dõi Điểm rèn luyện & Chứng chỉ số
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Bảng đối soát thời lượng tham gia thực tế, tỷ lệ hiện diện sự kiện (&Delta;t), 
              điểm từ hoạt động CEH và kho chứng nhận có mã xác thực.
            </p>
          </div>

          {/* Quick Metrics Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-2 gap-3 shrink-0">
            <div className="bg-slate-800/90 rounded-xl border border-slate-700/80 p-4 text-center min-w-[140px]">
              <p className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">
                Điểm hoạt động CEH
              </p>
              <div className="font-display font-bold text-3xl sm:text-4xl text-emerald-400 mt-1">
                +{officialContribution}
              </div>
              <p className="text-[10px] text-slate-400 mt-0.5">
                Kết quả hoạt động CEH
              </p>
            </div>

            <div className="bg-slate-800/90 rounded-xl border border-slate-700/80 p-4 text-center min-w-[140px]">
              <p className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">
                Chứng nhận số
              </p>
              <div className="font-display font-bold text-3xl sm:text-4xl text-indigo-300 mt-1">
                {myCertificates.length}
              </div>
              <p className="text-[10px] text-slate-400 mt-0.5">
                Bản ghi chính thức
              </p>
            </div>
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-800 flex items-center gap-2.5 text-xs text-slate-400">
          <Info className="w-4 h-4 text-indigo-400 shrink-0" />
          <span>
            Kết quả tại CEH được đối soát từ Check-in/Check-out và khảo sát; điểm rèn luyện học kỳ chính thức theo quy trình của nhà trường.
          </span>
        </div>
      </div>

      {/* 2-Column Desktop Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
        {/* Column 1: Attendance Verification Records */}
        <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 shadow-2xs space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h2 className="font-display font-bold text-base sm:text-lg text-slate-900 flex items-center gap-2">
                <FileCheck2 className="w-5 h-5 text-indigo-600" />
                <span>Đối soát tham gia sự kiện</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Dữ liệu thời lượng tham gia thực tế và điểm rèn luyện từ cổng soát vé
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
              {myResults.length} bản ghi
            </span>
          </div>

          {myResults.length === 0 ? (
            <div className="text-center py-12 bg-slate-50 rounded-xl border border-slate-100">
              <Award className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">
                Chưa có bản ghi đối soát
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                Hãy tham gia các sự kiện đã đăng ký và thực hiện đủ cả Check-in lẫn Check-out để hệ thống ghi nhận thời lượng.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {myResults.map((row) => (
                <div
                  key={row.id}
                  className="p-4 sm:p-5 rounded-xl bg-slate-50/80 border border-slate-200 space-y-3 hover:border-slate-300 transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-sm text-slate-900 leading-snug">
                        {(row as { title?: string }).title || "Chưa có tên sự kiện"}
                      </h3>
                      <div className="flex items-center gap-3 text-xs text-slate-500 mt-1.5">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          Thời lượng: <strong className="text-slate-800">{row.validMinutes == null ? "Chưa có dữ liệu" : `${row.validMinutes} phút`}</strong>
                        </span>
                        <span>·</span>
                        <span>
                          Tỷ lệ tham dự: <strong className="text-slate-800">{row.participationRatio == null ? "Chưa có dữ liệu" : `${row.participationRatio}%`}</strong>
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-2">Điểm thực nhận CEH: {row.officialPoints ?? "Chưa có dữ liệu"}</p>
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold flex-shrink-0 ${
                        row.status === "recognized"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-amber-50 text-amber-700 border border-amber-200"
                      }`}
                    >
                      {row.status === "recognized"
                        ? `${row.officialPoints ?? "Chưa có dữ liệu"} điểm CEH · Đã khóa chốt`
                        : "Đang đối soát"}
                    </span>
                  </div>

                </div>
              ))}
            </div>
          )}
        </section>

        {/* Column 2: Digital Certificates Library */}
        <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 shadow-2xs space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h2 className="font-display font-bold text-base sm:text-lg text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-indigo-600" />
                <span>Kho chứng nhận số</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Chứng chỉ kỹ năng và giấy chứng nhận điện tử có mã định danh số
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-100">
              {myCertificates.length} chứng nhận
            </span>
          </div>

          {myCertificates.length === 0 ? (
            <div className="text-center py-12 bg-slate-50 rounded-xl border border-slate-100">
              <Award className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">
                Chưa có chứng nhận số
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                Hoàn thành Check-in/Check-out, khảo sát và đủ điều kiện để tải chứng nhận từ ví vé.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {myCertificates.map((cert) => (
                <div
                  key={cert.id}
                  className="p-5 rounded-xl border border-slate-200 bg-white hover:border-indigo-300 transition-all shadow-2xs space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="font-semibold text-sm text-slate-900 leading-snug">
                        {cert.ten_su_kien || cert.eventTitle}
                      </h3>
                      <p className="text-[11px] font-mono text-indigo-700 font-medium break-all">
                        Mã hash: {cert.ma_hash || cert.code}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        Đơn vị cấp:{" "}
                        <span className="font-medium text-slate-800">
                          {cert.don_vi_to_chuc ||
                            cert.issuer ||
                            "Trường ĐH Công nghệ Thông tin"}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Ngày cấp: {cert.ngay_cap || cert.issuedAt ? new Date(cert.ngay_cap || cert.issuedAt!).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "Chưa có dữ liệu"}
                      </p>
                    </div>
                    <CertificateBadge status={cert.status} />
                  </div>

                  <div className="flex gap-2 pt-1 border-t border-slate-100">
                    <button
                      onClick={() => setPreview(cert)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold transition-colors cursor-pointer text-center"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Xem chứng nhận</span>
                    </button>
                    {cert.status === "issued" && (
                      <button
                        onClick={() => handleDownloadCertificate(cert.id)}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 text-slate-500" />
                        <span>In / Lưu PDF</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {preview && (
        <CertificatePreview
          certificate={preview}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  )
}
