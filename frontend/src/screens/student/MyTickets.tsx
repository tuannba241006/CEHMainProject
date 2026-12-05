import { ticketsService } from "../../api/services/tickets.service"
import { triggerFileDownload } from "../../api/client"
import Modal from "../../components/Modal"
import type { Ticket as ApiTicket } from "../../data/contract"
import { useState, useEffect } from "react"
import { useLocation } from "react-router"
import { QRCodeSVG } from "qrcode.react"
import type { Ticket } from "../../data/mock"
import { useApp } from "../../context/AppContext"
import { useUser } from "../../context/UserContext"
import { useToast } from "../../components/Toast"
import { parseCalendarDate, formatVietnamDateTime } from "../../utils/date"
import {
  CertificateBadge,
  CertificatePreview,
} from "../management/AffairsOperations"
import type { Certificate } from "../../context/AppContext"
import { feedbackService } from "../../api/services/feedback.service"
import { certificatesService } from "../../api/services/certificates.service"
import { getApiErrorMessage } from "../../api/errors"
import {
  QrCode,
  Calendar,
  MapPin,
  User as UserIcon,
  CheckCircle2,
  Sun,
  AlertTriangle,
  Clock,
  Sparkles,
  X,
  Star,
} from "lucide-react"

const STATUS_STYLES: Record<string, { bg: string; text: string; label: string }> =
  {
    pending: { bg: "#eef2ff", text: "#4338ca", label: "Chưa check-in" },
    attended: { bg: "#dcfce7", text: "#15803d", label: "Đã tham dự" },
    cancelled: { bg: "#fee2e2", text: "#b91c1c", label: "Đã hủy" },
    DaDangKy: { bg: "#eef2ff", text: "#4338ca", label: "Chưa check-in" },
    checked_in: { bg: "#dcfce7", text: "#15803d", label: "Đã check-in" },
    checked_out: { bg: "#e0f2fe", text: "#0369a1", label: "Đã check-out" },
    DaCheckIn: { bg: "#dcfce7", text: "#15803d", label: "Đã check-in" },
    DaCheckOut: { bg: "#e0f2fe", text: "#0369a1", label: "Đã check-out" },
    DaHuy: { bg: "#fee2e2", text: "#b91c1c", label: "Đã hủy" },
  }

function canCancel(ticket: Ticket, now: number): boolean {
  const deadline = Date.parse(ticket.han_chot_huy || "")
  return ticket.cho_phep_huy === true && ticket.trang_thai === "DaDangKy" && Number.isFinite(deadline) && now < deadline
}

interface Props {
  onNavigate: (screen: string) => void
  onSelectEvent: (eventId: string) => void
  initialTab?: "upcoming" | "waitlist" | "history"
}

export default function MyTickets({
  onNavigate,
  onSelectEvent,
  initialTab = "upcoming",
}: Props) {
  const {
    tickets,
    cancelTicket,
    getStudentWaitlistEntries,
    claimWaitlistOffer,
    declineWaitlistOffer,
    refreshTickets,
    ticketsLoading,
    ticketsError,
  } = useApp()
  const { user } = useUser()
  const { showToast } = useToast()
  const location = useLocation()
  const newlyBookedTicket =
    (location.state as { newTicket?: Ticket } | null)?.newTicket || null

  const userIdentifier = user?.studentId || user?.email || user?.ma_tai_khoan
  useEffect(() => {
    if (refreshTickets) {
      void refreshTickets(user)
    }
  }, [userIdentifier, refreshTickets])
  const [tab, setTab] = useState<"upcoming" | "waitlist" | "history">(
    initialTab,
  )
  const [processingWaitlistId, setProcessingWaitlistId] = useState<number | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [offerSyncMs, setOfferSyncMs] = useState(() => Date.now())
  const [showQR, setShowQR] = useState<Ticket | null>(null)
  const [showCancelModal, setShowCancelModal] = useState<Ticket | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [cancelReason, setCancelReason] = useState("")
  const [afterEvent, setAfterEvent] = useState<Ticket | null>(null)
  const [wakeLockActive, setWakeLockActive] = useState(false)

  // UC-TCK-01: Auto-request Screen Wake Lock when ticket QR is open
  useEffect(() => {
    let sentinel: { release: () => Promise<void> } | null = null
    if (showQR && "wakeLock" in navigator) {
      ;(navigator as unknown as { wakeLock: { request: (type: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock
        .request("screen")
        .then((s) => {
          sentinel = s
          setWakeLockActive(true)
        })
        .catch(() => {
          setWakeLockActive(false)
        })
    }
    return () => {
      if (sentinel) {
        sentinel.release().catch(() => {})
        setWakeLockActive(false)
      }
    }
  }, [showQR])

  const myTickets = tickets.filter(
    (t) =>
      t.studentId === user.studentId,
  )
  const isUpcoming = (ticket: Ticket) => {
    if (ticket.trang_thai === "DaHuy" || ticket.status === "cancelled") return false
    if (ticket.trang_thai_su_kien) return !["COMPLETED", "CANCELLED"].includes(ticket.trang_thai_su_kien)
    return ticket.status === "pending"
  }
  const upcoming = myTickets.filter(isUpcoming)
  const history = myTickets.filter(t => !isUpcoming(t))
  const list = tab === "upcoming" ? upcoming : history
  const waitlistPriority: Record<string, number> = {
    OFFERED: 0,
    WAITING: 1,
  }
  const allWaitlistEntries = getStudentWaitlistEntries(user.studentId)
  const waitlist = [
    ...allWaitlistEntries.filter((w) =>
      ["WAITING", "OFFERED"].includes(w.trang_thai),
    ),
  ].sort(
    (a, b) =>
      (waitlistPriority[a.trang_thai] ?? 2) -
      (waitlistPriority[b.trang_thai] ?? 2),
  )
  const historyWaitlist = allWaitlistEntries.filter(
    (w) => !["WAITING", "OFFERED"].includes(w.trang_thai),
  )
  const hasOfferedWaitlist = waitlist.some((w) => w.trang_thai === "OFFERED")
  const offerSyncKey = waitlist
    .map((w) => `${w.id}:${w.trang_thai}:${w.so_giay_con_lai ?? ""}`)
    .join(",")

  useEffect(() => {
    const syncAt = Date.now()
    setOfferSyncMs(syncAt)
    setNowMs(syncAt)
    const timer = setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => clearInterval(timer)
  }, [hasOfferedWaitlist, offerSyncKey])

  async function handleCancel() {
    if (!showCancelModal || !canCancel(showCancelModal, Date.now()) || cancelling || cancelReason.trim().length < 3 || cancelReason.trim().length > 255) return
    setCancelling(true)
    try {
    const result = await cancelTicket(showCancelModal.id, cancelReason.trim())
    if (result.success) {
      showToast("Đã hủy vé thành công", "success")
      setShowCancelModal(null)
      setCancelReason("")
    } else {
      showToast(result.error ?? "Hủy vé thất bại", "error")
    }
    } catch (error) { showToast(getApiErrorMessage(error), "error") }
    finally { setCancelling(false) }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {/* Web Breadcrumb Navigation */}
      <nav className="flex items-center gap-2 text-xs sm:text-sm text-slate-500 font-medium mb-6">
        <button
          onClick={() => onNavigate("home")}
          className="hover:text-indigo-600 transition-colors cursor-pointer"
        >
          Trang chủ
        </button>
        <span>/</span>
        <span className="text-slate-900 font-semibold">Vé của tôi</span>
      </nav>

      {/* Newly booked ticket confirmation banner (UC-BOOK-01 Bước 6) */}
      {newlyBookedTicket && (
        <div className="mb-6 rounded-2xl bg-emerald-50 border border-emerald-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-sm text-emerald-950">
                Đặt vé thành công: {newlyBookedTicket.eventTitle}
              </h2>
              <p className="text-xs text-emerald-800 mt-0.5 leading-relaxed">
                Vé điện tử kèm mã QR bảo mật đã được lưu vào Ví vé và đang được
                gửi tới email của bạn. Mã vé:{" "}
                <span className="font-mono font-bold">
                  {newlyBookedTicket.ma_ve_uuid || newlyBookedTicket.id}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowQR(newlyBookedTicket)}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shrink-0 cursor-pointer transition-colors"
          >
            Mở mã QR check-in
          </button>
        </div>
      )}

      {/* Page Header */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-xs mb-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display font-bold text-2xl sm:text-3xl text-slate-900">
              Vé sự kiện của tôi
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Quản lý vé đã đăng ký, hiển thị mã QR khi check-in tại hội trường
              và thực hiện khảo sát / nhận chứng chỉ số sau sự kiện.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              onClick={() => onNavigate("checkin")}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-600 text-white font-semibold text-xs hover:bg-cyan-700 transition-colors shadow-xs cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
              <QrCode className="w-4 h-4 shrink-0" />
              <span>Tự quét mã Kiosk Hội trường</span>
            </button>
            <button
              onClick={() => onNavigate("home")}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold text-xs hover:bg-indigo-700 transition-colors cursor-pointer"
            >
              <span>+ Khám phá sự kiện</span>
            </button>
          </div>
        </div>

        {/* Web Tabs */}
        <div className="flex border-b border-slate-200 mt-8 gap-8">
          {(["upcoming", "waitlist", "history"] as const).map((t) => {
            const count =
              t === "upcoming"
                ? upcoming.length
                : t === "waitlist"
                  ? waitlist.length
                  : history.length + historyWaitlist.length
            const label =
              t === "upcoming"
                ? "Sắp diễn ra"
                : t === "waitlist"
                  ? "Danh sách chờ"
                  : "Lịch sử tham dự"
            const active = tab === t
            return (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`pb-3 text-sm font-semibold border-b-2 transition-all cursor-pointer flex items-center gap-2 ${
                  active
                    ? "border-indigo-600 text-indigo-600"
                    : "border-transparent text-slate-500 hover:text-slate-900"
                }`}
              >
                <span>{label}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                    active
                      ? "bg-indigo-100 text-indigo-700"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {count}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {tab === "waitlist" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {waitlist.length === 0 ? (
            <div className="md:col-span-2 bg-white rounded-3xl border border-slate-200 p-10 text-center">
              <h3 className="font-display font-bold text-lg text-navy">
                Chưa có bản ghi danh sách chờ
              </h3>
              <p className="text-sm text-slate-500 mt-2">
                Khi sự kiện giới hạn chỗ hết vé, bạn có thể tham gia hàng đợi
                theo thứ tự đăng ký, đóng trước giờ bắt đầu 2 giờ.
              </p>
            </div>
          ) : (
            waitlist.map((entry) => {
              const wlStatusLabel: Record<string, { badge: string; desc: string }> = {
                OFFERED: {
                  badge: "Có suất chờ xác nhận",
                  desc: "Bạn đang có suất ưu tiên chờ xác nhận.",
                },
                WAITING: {
                  badge: `Hàng đợi #${entry.so_thu_tu}`,
                  desc: `Đang chờ chỗ trống (Thứ tự đăng ký #${entry.so_thu_tu}). Khi có sinh viên hủy vé trước 4 giờ trước khi bắt đầu, hệ thống tự động kiểm tra trùng lịch và gửi suất nhận vé ưu tiên cho bạn. Hàng đợi tự động đóng tại mốc 2 giờ trước khi bắt đầu.`,
                },
                ACCEPTED: {
                  badge: "Đã nhận vé",
                  desc: "Bạn đã xác nhận nhận vé từ danh sách chờ.",
                },
                DECLINED: {
                  badge: "Đã từ chối",
                  desc: "Bạn đã từ chối suất nhận vé.",
                },
                EXPIRED: {
                  badge: "Hết hạn xác nhận",
                  desc: "Suất nhận vé đã hết thời hạn xác nhận.",
                },
                SKIPPED_CONFLICT: {
                  badge: "Bỏ qua do trùng lịch",
                  desc: "Lượt chờ bị bỏ qua vì trùng khung giờ với sự kiện giới hạn slot bạn đang giữ vé.",
                },
                CLOSED_WAITLIST: {
                  badge: "Hàng đợi đã đóng trước giờ bắt đầu 2 giờ",
                  desc: "Danh sách chờ đã đóng trước giờ sự kiện 2 tiếng.",
                },
                CANCELLED: {
                  badge: "Sự kiện đã hủy",
                  desc: "Danh sách chờ đã đóng do sự kiện bị hủy.",
                },
              }
              const meta = wlStatusLabel[entry.trang_thai] || wlStatusLabel.WAITING

              return (
              <article
                key={entry.id}
                className={`rounded-3xl border p-6 shadow-sm ${
                  entry.trang_thai === "OFFERED"
                    ? "bg-amber-50 border-amber-300"
                    : "bg-white border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-bold ${
                      entry.trang_thai === "OFFERED" || entry.trang_thai === "WAITING"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {meta.badge}
                  </span>
                  <span className="font-mono text-xs text-slate-400">
                    #{entry.id}
                  </span>
                </div>
                <h3 className="font-display font-bold text-lg text-navy mt-4">
                  {entry.ten_su_kien}
                </h3>
                <p className="text-sm text-slate-500 mt-2">
                  {entry.ten_phong} ·{" "}
                  {new Date(entry.thoi_gian_bat_dau).toLocaleString("vi-VN")}
                </p>
                {entry.trang_thai === "OFFERED" ? (
                  <>
                    {(() => {
                      const remainingSec =
                        typeof entry.so_giay_con_lai === "number"
                          ? Math.max(
                              0,
                              entry.so_giay_con_lai -
                                Math.max(0, Math.floor((nowMs - offerSyncMs) / 1000)),
                            )
                          : entry.han_chot_xac_nhan
                            ? Math.max(
                                0,
                                Math.floor(
                                  (new Date(entry.han_chot_xac_nhan).getTime() -
                                    nowMs) /
                                    1000,
                                ),
                              )
                            : null
                      const countdownText =
                        remainingSec !== null
                          ? `${String(Math.floor(remainingSec / 60)).padStart(2, "0")}:${String(remainingSec % 60).padStart(2, "0")}`
                          : null
                      const isExpired = remainingSec === 0 || entry.co_the_nhan_ve === false
                      const isProcessing = processingWaitlistId === entry.id

                      return (
                        <>
                          <div className="mt-4 p-3 rounded-xl bg-white/70 border border-amber-200 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                                <span>
                                  {isExpired
                                    ? "Suất giữ chỗ đã hết hạn"
                                    : countdownText !== null
                                      ? `Còn ${countdownText} để xác nhận`
                                      : "Suất nhận vé ưu tiên đã sẵn sàng"}
                                </span>
                              </p>
                              <span className="text-[11px] font-semibold text-amber-800">
                                {entry.han_chot_xac_nhan
                                  ? new Date(
                                      entry.han_chot_xac_nhan,
                                    ).toLocaleTimeString("vi-VN", {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })
                                  : ""}
                              </span>
                            </div>
                            <p className="text-xs text-amber-700">
                              Quá hạn hoặc phát hiện trùng lịch, suất sẽ chuyển
                              cho người kế tiếp.
                            </p>
                          </div>
                          <div className="flex gap-2 mt-4">
                            <button
                              type="button"
                              disabled={isExpired || isProcessing}
                              onClick={async () => {
                                if (isProcessing || isExpired) return
                                setProcessingWaitlistId(entry.id)
                                try {
                                  const result =
                                    await claimWaitlistOffer(entry.id)
                                  showToast(
                                    result.success
                                      ? "Đã nhận vé từ danh sách chờ."
                                      : result.error || "Không thể nhận vé.",
                                    result.success ? "success" : "error",
                                  )
                                  if (result.success) setTab("upcoming")
                                } finally {
                                  setProcessingWaitlistId(null)
                                }
                              }}
                              className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-bold cursor-pointer"
                            >
                              {isProcessing
                                ? "Đang xử lý..."
                                : "Xác nhận nhận vé"}
                            </button>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={async () => {
                                if (isProcessing) return
                                setProcessingWaitlistId(entry.id)
                                try {
                                  const result =
                                    await declineWaitlistOffer(entry.id)
                                  showToast(
                                    result.success
                                      ? "Đã từ chối suất giữ chỗ."
                                      : result.error || "Không thể từ chối suất.",
                                    result.success ? "info" : "error",
                                  )
                                } finally {
                                  setProcessingWaitlistId(null)
                                }
                              }}
                              className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold cursor-pointer"
                            >
                              Tôi không tham gia nữa
                            </button>
                          </div>
                        </>
                      )
                    })()}
                  </>
                ) : (
                  <div className="mt-4 space-y-3">
                    <p
                      className={`p-3 rounded-xl text-xs leading-relaxed border ${
                        entry.trang_thai === "WAITING"
                          ? "bg-amber-50/70 border-amber-200/60 text-amber-900"
                          : "bg-slate-50 border-slate-200 text-slate-600"
                      }`}
                    >
                      {meta.desc}
                    </p>
                  </div>
                )}
              </article>
            )})
          )}
        </div>
      )}

      {ticketsError && (
        <div className="mb-4 bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 rounded-2xl flex items-center justify-between text-xs">
          <span className="flex items-center gap-1.5"><AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" /> {ticketsError}</span>
          <div className="flex items-center gap-3">
            <button
              onClick={() => onNavigate("/login")}
              className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-medium cursor-pointer transition-colors"
            >
              Đăng nhập lại
            </button>
            <button
              onClick={() => refreshTickets && refreshTickets(user)}
              className="underline font-semibold cursor-pointer text-amber-900"
            >
              Thử lại
            </button>
          </div>
        </div>
      )}

      {/* Ticket List View */}
      {tab !== "waitlist" &&
        (ticketsLoading && list.length === 0 && (tab !== "history" || historyWaitlist.length === 0) ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center max-w-md mx-auto my-6 animate-pulse">
            <div className="w-12 h-12 rounded-full bg-slate-200 mx-auto mb-3" />
            <div className="h-4 bg-slate-200 rounded-md w-3/4 mx-auto mb-2" />
            <div className="h-3 bg-slate-100 rounded-md w-1/2 mx-auto" />
          </div>
        ) : list.length === 0 && (tab !== "history" || historyWaitlist.length === 0) ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center max-w-md mx-auto my-6">
            <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-indigo-400 flex items-center justify-center mx-auto mb-4">
              <svg
                className="w-8 h-8"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M16.5 6v.75m0 3v.75m0 3v.75m0 3V18m-9-5.25h5.25M7.5 15h3M3.375 5.25c-.621 0-1.125.504-1.125 1.125v3.026a2.999 2.999 0 0 1 0 5.198v3.026c0 .621.504 1.125 1.125 1.125h17.25c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 0 1 0-5.198V6.375c0-.621-.504-1.125-1.125-1.125H3.375Z"
                />
              </svg>
            </div>
            <h3 className="font-display font-bold text-lg text-slate-900 mb-1">
              {tab === "upcoming"
                ? "Chưa có vé sắp diễn ra"
                : "Chưa có lịch sử tham dự"}
            </h3>
            <p className="text-xs text-slate-500 mb-5">
              {tab === "upcoming"
                ? "Bạn chưa đăng ký sự kiện nào sắp tới. Hãy xem danh sách sự kiện đang mở để giữ chỗ!"
                : "Lịch sử tham dự và chứng nhận sự kiện đã hoàn thành sẽ xuất hiện tại đây."}
            </p>
            <button
              onClick={() => onNavigate("home")}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold text-xs hover:bg-indigo-700 transition-colors cursor-pointer"
            >
              Khám phá sự kiện ngay
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {list.map((ticket) => {
              const ss = STATUS_STYLES[ticket.trang_thai || ticket.status] ?? STATUS_STYLES.pending
              const dateObj = parseCalendarDate(ticket.eventDate) ?? new Date(0)
              const dayStr = dateObj.toLocaleDateString("vi-VN", {
                day: "2-digit",
              })
              const monthStr = dateObj.toLocaleDateString("vi-VN", {
                month: "short",
                year: "numeric",
              })

              return (
                <div
                  key={ticket.id}
                  className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div className="p-6">
                    {/* Top row: Status badge + Ticket ID */}
                    <div className="flex items-center justify-between gap-2 mb-4">
                      <span
                        className="px-3 py-1 rounded-full text-xs font-semibold"
                        style={{ background: ss.bg, color: ss.text }}
                      >
                        {ss.label}
                      </span>
                      <span className="font-mono text-xs text-slate-400 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-100">
                        #{ticket.id}
                      </span>
                    </div>

                    {/* Event title & link */}
                    <button
                      onClick={() => onSelectEvent(ticket.eventId)}
                      className="font-display font-bold text-lg text-slate-900 hover:text-indigo-600 transition-colors text-left line-clamp-2 leading-snug mb-3 cursor-pointer"
                    >
                      {ticket.eventTitle}
                    </button>

                    {/* Metadata rows */}
                    <div className="space-y-2 text-xs text-slate-600 mb-5">
                      <div className="flex items-center gap-2">
                        <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="font-medium text-slate-800">
                          {(
                            parseCalendarDate(ticket.eventDate) ?? new Date(0)
                          ).toLocaleDateString("vi-VN", {
                            weekday: "short",
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                          })}{" "}
                          · {ticket.eventTime}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{ticket.eventLocation}</span>
                      </div>

                      <div className="flex items-center gap-2">
                        <UserIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>
                          {ticket.studentName} ({ticket.studentId})
                        </span>
                      </div>

                      {ticket.checkinTime && (
                        <div className="flex items-center gap-2 text-emerald-700 font-medium pt-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>Check-in lúc {formatVietnamDateTime(ticket.checkinTime)}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Action Footer */}
                  <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <button
                      onClick={() => onSelectEvent(ticket.eventId)}
                      className="text-xs font-semibold text-slate-600 hover:text-indigo-600 cursor-pointer"
                    >
                      Xem chi tiết sự kiện →
                    </button>

                    <div className="flex items-center gap-2">
                      {ticket.status === "pending" && (
                        <>
                          {!canCancel(ticket, nowMs) && (
                            <span className="text-[11px] font-medium text-slate-400">
                              Khóa hủy (&lt;4h)
                            </span>
                          )}
                          <button
                            onClick={() => setShowCancelModal(ticket)}
                            disabled={!canCancel(ticket, nowMs)}
                            title={
                              canCancel(ticket, nowMs)
                                ? undefined
                                : "Đã khóa hủy vé trong vòng 4 giờ trước khi sự kiện bắt đầu"
                            }
                            className="px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer disabled:text-slate-400 disabled:opacity-60 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                          >
                            Hủy vé
                          </button>
                          <button
                            onClick={() => setShowQR(ticket)}
                            className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
                          >
                            <svg
                              className="w-4 h-4"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z"
                              />
                            </svg>
                            <span>Hiện mã QR</span>
                          </button>
                        </>
                      )}

                      {ticket.status === "attended" && (
                        <button
                          onClick={() => setAfterEvent(ticket)}
                          className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer"
                        >
                          Sau sự kiện (Điểm & Chứng nhận) →
                        </button>
                      )}

                      {ticket.status === "cancelled" && (
                        <span className="text-xs font-medium text-rose-600">
                          Vé đã hủy
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        ))}

      {tab === "history" && historyWaitlist.length > 0 && (
        <div className="mt-8">
          <h2 className="font-display font-bold text-base text-slate-900 mb-4">
            Lịch sử Danh sách chờ ({historyWaitlist.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {historyWaitlist.map((entry) => {
              const historyLabels: Record<string, string> = {
                ACCEPTED: "Đã nhận vé",
                DECLINED: "Đã từ chối",
                EXPIRED: "Hết hạn xác nhận",
                SKIPPED_CONFLICT: "Bỏ qua do trùng lịch",
                CLOSED_WAITLIST: "Hàng đợi đã đóng trước giờ bắt đầu 2 giờ",
                CANCELLED: "Sự kiện đã hủy",
              }
              return (
                <article
                  key={`hist-wl-${entry.id}`}
                  className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700">
                      {historyLabels[entry.trang_thai] || entry.trang_thai}
                    </span>
                    <span className="font-mono text-xs text-slate-400">
                      #{entry.id}
                    </span>
                  </div>
                  <h3 className="font-display font-bold text-base text-navy mt-3">
                    {entry.ten_su_kien}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1.5">
                    {entry.ten_phong} ·{" "}
                    {new Date(entry.thoi_gian_bat_dau).toLocaleString("vi-VN")}
                  </p>
                </article>
              )
            })}
          </div>
        </div>
      )}

      {/* Centered Web QR Code Modal */}
      {showQR && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          onClick={() => setShowQR(null)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-md p-6 sm:p-8 shadow-2xl border border-slate-100 animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display font-bold text-lg text-slate-900">
                Mã vé điện tử
              </h2>
              <button
                onClick={() => setShowQR(null)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center cursor-pointer transition-colors"
                title="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 mb-6">{showQR.eventTitle}</p>

            <div className="flex justify-center mb-6">
              <div className="p-4 bg-white border-2 border-slate-200 rounded-3xl shadow-inner">
                <QRCodeSVG
                  value={
                    showQR.payload_qr ||
                    showQR.qrCode ||
                    showQR.ma_ve_uuid ||
                    showQR.id
                  }
                  size={180}
                  level="M"
                  includeMargin
                  aria-label="Mã QR vé điện tử"
                />
              </div>
            </div>

            {wakeLockActive && (
              <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full mb-4 border border-emerald-100">
                <Sun className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Screen Wake Lock đang giữ sáng màn hình</span>
              </div>
            )}

            <div className="bg-slate-50 rounded-2xl p-4 text-center mb-6 border border-slate-100">
              <p className="font-mono font-bold text-xs sm:text-sm text-slate-900 tracking-wider break-all">
                {showQR.ma_ve_uuid || showQR.id}
              </p>
              <p className="text-xs text-slate-600 mt-1.5 font-medium">
                {showQR.studentName} · {showQR.studentId}
              </p>
              <p className="text-[10px] text-slate-400 mt-1 font-mono break-all">
                Mã xác thực QR:{" "}
                {showQR.payload_qr ||
                  showQR.qrCode ||
                  `CEHTK.${showQR.id}.${user.studentId}.HMAC_SIG`}
              </p>
              <p className="text-[11px] text-indigo-600 mt-1 font-medium">
                Xuất trình mã này tại bàn đón tiếp để CTV quét mã điểm danh
              </p>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => window.print()}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                In vé / Lưu PDF
              </button>
              <button
                onClick={() => setShowQR(null)}
                className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Web Cancel Confirm Modal */}
      {showCancelModal && (
        <Modal open title="Xác nhận hủy đăng ký" onClose={() => { if (!cancelling) setShowCancelModal(null) }}>
          <div
            className="bg-white rounded-3xl w-full max-w-sm p-6 sm:p-8 shadow-2xl border border-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-4">
              <svg
                className="w-6 h-6"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z"
                />
              </svg>
            </div>

            <h3 className="font-display font-bold text-lg text-slate-900 text-center mb-2">
              Xác nhận hủy đăng ký
            </h3>
            <p className="text-xs font-semibold text-slate-700 text-center mb-1">
              {showCancelModal.eventTitle}
            </p>
            <p className="text-xs text-slate-500 text-center mb-6">
              Bạn có chắc muốn hủy vé này? Suất tham gia sẽ được nhường lại cho
              sinh viên khác trong danh sách chờ.
            </p>
            <label className="block mb-4">
              <span className="block text-xs font-semibold text-slate-600 mb-1.5">
                Lý do hủy vé
              </span>
              <textarea
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                rows={3}
                placeholder="Nhập lý do để Ban tổ chức đối soát..."
                className="w-full p-3 rounded-xl border border-slate-200 text-sm outline-none focus:border-indigo"
              />
              <span className="block text-[11px] text-slate-400 mt-1">
                Chỉ vé chưa sử dụng và trước giờ bắt đầu ít nhất 4 giờ mới được hủy.
              </span>
            </label>

            <div className="flex gap-3">
              <button
                onClick={() => setShowCancelModal(null)}
                disabled={cancelling}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Giữ vé
              </button>
              <button
                onClick={handleCancel}
                disabled={cancelling || !canCancel(showCancelModal, nowMs) || cancelReason.trim().length < 3 || cancelReason.trim().length > 255}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer disabled:opacity-50"
              >
                {cancelling ? "Đang hủy..." : "Xác nhận hủy"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Centered Web AfterEvent Modal */}
      {afterEvent && (
        <AfterEvent key={afterEvent.id} ticket={afterEvent} onClose={() => setAfterEvent(null)} />
      )}
    </div>
  )
}

function AfterEvent({
  ticket,
  onClose,
}: {
  ticket: Ticket
  onClose: () => void
}) {
  const { user } = useUser()
  const {
    attendanceRecords,
    surveyResponses,
    certificates,
    requestStudentReview,
  } = useApp()
  const { showToast } = useToast()
  const [tab, setTab] = useState<"result" | "survey" | "certificate">("result")
  const [preview, setPreview] = useState<Certificate | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [reviewReason, setReviewReason] = useState("")
  const [form, setForm] = useState({
    speaker: 5,
    content: 5,
    organization: 4,
    useful: "",
    improvement: "",
  })

  const [freshTicket, setFreshTicket] = useState<ApiTicket | null>(null)
  const [feedbackError, setFeedbackError] = useState("")
  const [sendingFeedback, setSendingFeedback] = useState(false)
  useEffect(() => {
    let active = true
    setFreshTicket(null)
    setFeedbackError("")
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const response = await ticketsService.detail(ticket.ma_dang_ky || Number(ticket.id))
        if (!active) return
        setFreshTicket(response.data)
        setFeedbackError("")
        const serverNow = Date.parse(response.server_time || "") || Date.now()
        const left = Date.parse(response.data.han_feedback || "") - serverNow
        timer = setTimeout(read, left > 0 ? Math.max(250, Math.min(30000, left)) : 30000)
      } catch (error) { if (active) setFeedbackError(getApiErrorMessage(error)) }
    }
    void read()
    return () => { active = false; clearTimeout(timer) }
  }, [ticket.id, ticket.ma_dang_ky])
  const feedbackAllowed = !feedbackError && !!freshTicket?.co_the_feedback && !freshTicket.da_chot_drl
  const feedbackReason = freshTicket?.da_chot_drl ? "Danh sách ĐRL đã khóa chốt. Cần Admin mở khóa để cứu xét."
    : freshTicket?.han_feedback && Date.parse(freshTicket.han_feedback) <= Date.now() ? "Đã hết thời hạn làm khảo sát."
      : "Bạn cần hoàn thành Check-out với tỷ lệ ĐRL hợp lệ và sự kiện đã kết thúc."
  const [remoteCert, setRemoteCert] = useState<Certificate | null>(null)

  useEffect(() => {
    let cancelled = false
    setRemoteCert(null)
    const ticketId = ticket.ma_dang_ky || Number(ticket.id)
    if (ticketId && !isNaN(Number(ticketId))) {
      certificatesService
        .mine()
        .then((res) => {
          if (!cancelled && Array.isArray(res.data)) {
            const found = res.data.find((c) => c.ma_dang_ky === ticketId)
            setRemoteCert(found ? found as unknown as Certificate : null)
          }
        })
        .catch(() => { if (!cancelled) setRemoteCert(null) })
    }
    return () => {
      cancelled = true
    }
  }, [ticket])

  const record = attendanceRecords.find(
    (row) => row.studentId === user.studentId && row.eventId === ticket.eventId,
  )
  const formatResult = (value: number | null | undefined, unit: string) => value == null ? "Chưa có dữ liệu" : `${value}${unit}`
  const formatTime = formatVietnamDateTime
  const [downloading, setDownloading] = useState(false)
  async function downloadCertificate() {
    if (downloading || !freshTicket?.co_the_nhan_chung_nhan || feedbackError) return
    setDownloading(true)
    try {
      const result = await certificatesService.issue(ticket.ma_dang_ky || Number(ticket.id))
      setRemoteCert(result.data as unknown as Certificate)
      const blob = await certificatesService.download(result.data.id)
      triggerFileDownload(blob, `chung-nhan-${result.data.id}.pdf`, "application/pdf")
    } catch (error) { showToast(getApiErrorMessage(error), "error") }
    finally { setDownloading(false) }
  }
  const myCertificate = certificates.find(
    (item) =>
      item.studentId === user.studentId && item.eventId === ticket.eventId,
  )
  const activeCertificate = remoteCert
    ? {
        ...remoteCert,
        id: (remoteCert as any).id,
        code: (remoteCert as any).code || (remoteCert as any).ma_hash?.slice(0, 16) || `CERT-${(remoteCert as any).id}`,
        eventTitle: ticket.eventTitle || ticket.ten_su_kien || "Sự kiện",
        recipientName: user.name,
        participantRole: "Người tham dự",
        status: (remoteCert as any).da_thu_hoi ? "revoked" : ((remoteCert as any).status || "issued"),
      }
    : myCertificate
  const sent = !!freshTicket?.da_feedback || surveyResponses.some(
    (item) =>
      item.eventId === ticket.eventId && item.studentId === user.studentId,
  )

  async function sendSurvey() {
    if (sendingFeedback || !feedbackAllowed) return
    setSendingFeedback(true)
    setFeedbackError("")
    try {
      const comment = [form.useful, form.improvement]
        .filter(Boolean)
        .join(". ")
        .trim()
      const numericEventId = Number(ticket.ma_su_kien) || Number(ticket.eventId)
      if (!Number.isFinite(numericEventId) || numericEventId <= 0) throw new Error("Không xác định được sự kiện của vé.")
      const response = await feedbackService.submit(numericEventId, {
        diem_noi_dung: form.content,
        diem_dien_gia: form.speaker,
        diem_to_chuc: form.organization,
        y_kien_dong_gop: comment || undefined,
      })
      setFreshTicket(response.data)
      showToast("Đã gửi đánh giá thành công.", "success")
    } catch (err) {
      setFeedbackError(getApiErrorMessage(err))
      showToast(getApiErrorMessage(err), "error")
    } finally { setSendingFeedback(false) }
  }

  function sendReview() {
    if (!record) return
    const result = requestStudentReview(record.id, reviewReason)
    showToast(
      result.success
        ? "Đã gửi yêu cầu kiểm tra lại."
        : result.error || "Không thể gửi yêu cầu.",
      result.success ? "success" : "error",
    )
    if (result.success) setReviewOpen(false)
  }

  return (
    <Modal open title="Kết quả sau sự kiện" onClose={onClose}>
      <div
        className="bg-white rounded-3xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-100 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="p-6 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white/95 backdrop-blur-xs z-10">
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900">
              Khu vực Sau sự kiện
            </h2>
            <p className="text-xs text-slate-500 truncate max-w-md">
              {ticket.eventTitle}
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center cursor-pointer transition-colors"
            title="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6">
          <div className="flex gap-1 p-1 bg-slate-100 rounded-xl mb-6">
            {([
              ["result", "Kết quả tham gia"],
              ["survey", "Đánh giá sự kiện"],
              ["certificate", "Chứng nhận"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                onClick={() => setTab(value)}
                className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-semibold flex-1 transition-all cursor-pointer ${
                  tab === value
                    ? "bg-white text-indigo-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "result" && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-semibold text-slate-900">
                  Kết quả đối soát điểm danh
                </h3>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                    freshTicket?.da_chot_drl
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-amber-50 text-amber-700"
                  }`}
                >
                  {freshTicket?.da_chot_drl ? "Đã khóa chốt kết quả CEH" : "Đang đối soát kết quả CEH"}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  ["Check-in", formatTime(freshTicket?.thoi_gian_check_in)],
                  ["Check-out", formatTime(freshTicket?.thoi_gian_check_out)],
                  ["Thời lượng hợp lệ", formatResult(freshTicket?.thoi_luong_tham_du_phut, " phút")],
                  ["Tỷ lệ tham gia", formatResult(freshTicket?.ty_le_tham_du_pct, "%")],
                  ["Tỷ lệ hưởng ĐRL", formatResult(freshTicket?.ti_le_drl == null ? null : freshTicket.ti_le_drl * 100, "%")],
                  ["Điểm đề xuất", formatResult(freshTicket?.diem_drl_du_kien, " điểm")],
                  [
                    "Điểm thực nhận CEH",
                    formatResult(freshTicket?.diem_cong_thuc_nhan, " điểm"),
                  ],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="p-3.5 rounded-xl bg-slate-50 border border-slate-100"
                  >
                    <p className="text-[11px] text-slate-400 font-medium">
                      {label}
                    </p>
                    <p className="text-sm font-bold text-slate-800 mt-1">
                      {value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-100 text-xs text-indigo-800 leading-relaxed">
                Kết quả hoạt động tại CEH; điểm rèn luyện học kỳ chính thức được xác định theo quy trình của nhà trường.
              </div>

              <button
                onClick={() => setReviewOpen(true)}
                className="w-full py-2.5 rounded-xl border border-indigo-200 text-indigo-700 font-semibold text-xs hover:bg-indigo-50 transition-colors cursor-pointer"
              >
                Gửi yêu cầu phúc khảo / kiểm tra lại kết quả
              </button>
            </section>
          )}

          {tab === "survey" && (
            <section className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display font-semibold text-slate-900">
                    Khảo sát đánh giá sự kiện
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {freshTicket?.han_feedback ? "Hạn gửi: " + new Date(freshTicket.han_feedback).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "Đang kiểm tra thời hạn khảo sát"}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                    sent
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-purple-50 text-purple-700"
                  }`}
                >
                  {sent ? "Đã gửi đánh giá" : feedbackAllowed ? "Đang mở khảo sát" : "Chưa thể gửi khảo sát"}
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-purple-50 text-purple-900 text-xs leading-relaxed border border-purple-100">
                Quyền gửi và chống gửi trùng được kiểm tra hoàn toàn độc lập với
                nội dung. Ban tổ chức chỉ xem báo cáo tổng hợp khi có tối thiểu
                5 phản hồi.
              </div>

              {feedbackError && <p role="alert" className="text-xs text-rose-700">{feedbackError}</p>}
              {!sent && !feedbackAllowed && <p role="status" className="text-sm text-amber-800">{freshTicket ? feedbackReason : "Đang kiểm tra điều kiện khảo sát…"}</p>}
              {sent ? (
                <div className="text-center py-8">
                  <p className="font-semibold text-emerald-700 text-sm">
                    Cảm ơn bạn đã đóng góp ý kiến!
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    Phản hồi của bạn đã được ghi nhận ẩn danh an toàn.
                  </p>
                </div>
              ) : (
                <div className="space-y-4 pt-2">
                  <Rating
                    label="Diễn giả"
                    value={form.speaker}
                    onChange={(value) => setForm({ ...form, speaker: value })}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Rating
                      label="Nội dung"
                      value={form.content}
                      onChange={(value) => setForm({ ...form, content: value })}
                    />
                    <Rating
                      label="Tổ chức"
                      value={form.organization}
                      onChange={(value) =>
                        setForm({ ...form, organization: value })
                      }
                    />
                  </div>
                  <label className="block text-xs font-medium text-slate-700">
                    Điều bạn thấy ấn tượng / hữu ích nhất
                    <textarea
                      value={form.useful}
                      onChange={(e) =>
                        setForm({ ...form, useful: e.target.value })
                      }
                      rows={2}
                      className="w-full mt-1 p-3 rounded-xl border border-slate-200 text-xs outline-none focus:border-indigo-500"
                      placeholder="Chia sẻ ngắn gọn..."
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Ý kiến đóng góp để cải thiện
                    <textarea
                      value={form.improvement}
                      onChange={(e) =>
                        setForm({ ...form, improvement: e.target.value })
                      }
                      rows={2}
                      className="w-full mt-1 p-3 rounded-xl border border-slate-200 text-xs outline-none focus:border-indigo-500"
                      placeholder="Góp ý cho sự kiện sau..."
                    />
                  </label>
                  <button
                    onClick={sendSurvey}
                    disabled={!feedbackAllowed || sendingFeedback}
                    className="w-full py-3 rounded-xl bg-indigo-600 text-white font-semibold text-xs hover:bg-indigo-700 transition-colors cursor-pointer"
                  >
                    {sendingFeedback ? "Đang gửi…" : "Gửi phản hồi ẩn danh"}
                  </button>
                </div>
              )}
            </section>
          )}

          {tab === "certificate" && (
            <section className="space-y-4">
              <h3 className="font-display font-semibold text-slate-900">
                Chứng nhận số của sự kiện
              </h3>
              {activeCertificate ? (
                <div className="rounded-2xl border border-slate-200 p-5 bg-slate-50/50">
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div>
                      <p className="font-semibold text-sm text-slate-900">
                        {activeCertificate.eventTitle}
                      </p>
                      <p className="text-xs font-mono text-slate-400 mt-1">
                        {activeCertificate.code}
                      </p>
                    </div>
                    <CertificateBadge status={activeCertificate.status} />
                  </div>
                  <button
                    disabled={activeCertificate.status !== "issued"}
                    onClick={() => setPreview(activeCertificate as any)}
                    className="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 transition-colors cursor-pointer"
                  >
                    Xem chứng nhận & tải PDF
                  </button>
                </div>
              ) : (
                <div className="text-center py-8 bg-slate-50 rounded-2xl border border-slate-100">
                  <p className="font-semibold text-slate-700 text-xs">
                    {freshTicket?.co_the_nhan_chung_nhan ? "Bạn đủ điều kiện tải chứng nhận" : "Chưa đủ điều kiện nhận chứng nhận"}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Chứng nhận số sẽ được cấp sau khi hoàn tất đối soát dữ liệu
                    điểm danh.
                  </p>
                </div>
              )}
              <button type="button" onClick={downloadCertificate}
                disabled={downloading || !freshTicket?.co_the_nhan_chung_nhan || !!feedbackError}
                className="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold disabled:opacity-50">
                {downloading ? "Đang tải…" : "Tải chứng nhận PDF"}
              </button>
            </section>
          )}
        </div>
      </div>

      {/* Review Request Modal */}
      {reviewOpen && (
        <div
          className="fixed inset-0 z-60 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setReviewOpen(false)}
        >
          <div
            className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display font-bold text-base text-slate-900">
              Yêu cầu kiểm tra lại kết quả
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Mô tả sự cố về check-in hoặc thời lượng tham gia.
            </p>
            <textarea
              value={reviewReason}
              onChange={(e) => setReviewReason(e.target.value)}
              rows={4}
              className="w-full p-3 rounded-xl border border-slate-200 text-xs mt-3 outline-none focus:border-indigo-500"
              placeholder="Nhập lý do kiểm tra lại..."
            />
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => setReviewOpen(false)}
                className="flex-1 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Hủy
              </button>
              <button
                onClick={sendReview}
                className="flex-1 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
              >
                Gửi yêu cầu
              </button>
            </div>
          </div>
        </div>
      )}

      {preview && (
        <CertificatePreview
          certificate={preview}
          onClose={() => setPreview(null)}
        />
      )}
    </Modal>
  )
}

function Rating({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (value: number) => void
}) {
  return (
    <div>
      <p className="text-xs font-medium text-slate-600 mb-1.5">{label}</p>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            aria-label={`${label}: ${star} trên 5 sao`}
            aria-pressed={star === value}
            onClick={() => onChange(star)}
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
              star <= value
                ? "bg-amber-50 text-amber-500"
                : "bg-slate-50 text-slate-300"
            }`}
          >
            <Star className={`w-4 h-4 ${star <= value ? "fill-amber-400" : ""}`} />
          </button>
        ))}
      </div>
    </div>
  )
}
