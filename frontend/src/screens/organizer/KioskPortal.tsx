import { formatManualCode } from "../../lib/kioskCode"
import { useEffect, useRef, useState } from "react"
import { QRCodeSVG } from "qrcode.react"
import { useNavigate, useParams } from "react-router"
import { AlertTriangle, ArrowLeft, Clock, Lock, LogIn, LogOut, Maximize2, Monitor, RefreshCw, Settings2 } from "lucide-react"
import { useUser } from "../../context/UserContext"
import { useKioskSession } from "../../hooks/useKioskSession"

const dateTime = new Intl.DateTimeFormat("vi-VN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" })
const timeOnly = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Ho_Chi_Minh" })
const format = (value?: string | null) => value ? dateTime.format(new Date(value)) : "—"

export default function KioskPortal() {
  const { eventId = "" } = useParams()
  const { role } = useUser()
  const navigate = useNavigate()
  const kiosk = useKioskSession(eventId)
  const { state, session, busy, expired, error, actionError } = kiosk
  const [presenting, setPresenting] = useState(false)
  const [dialog, setDialog] = useState<"early" | "close" | null>(null)
  const [keyword, setKeyword] = useState("")
  const [reason, setReason] = useState("")
  const [fullscreenError, setFullscreenError] = useState("")
  const dialogRef = useRef<HTMLDialogElement>(null)
  const admin = role === "admin" || role === "student_affairs"
  const enabled = session === "active" && !busy && !error && !expired
  const gatesOpen = !!state && (state.cong_check_in_mo || state.cong_check_out_mo)
  const actions = state?.allowed_actions
  const checkinEnded = !!state && (state.cong_check_out_mo || state.thoi_gian_ket_thuc_thuc_te !== null)
  const title = expired ? "Đã kết thúc điểm danh"
    : session === "ended" ? "Phiên trình chiếu đã kết thúc"
      : session === "loading" ? "Đang chuẩn bị điểm danh"
        : error ? "Đang mất đồng bộ máy chủ"
          : state?.cong_check_out_mo ? "Đang mở Check-out"
              : state?.cong_check_in_mo ? "Đang mở Check-in" : "Cổng điểm danh đang đóng"
  const button = "w-full rounded-xl px-4 py-3 text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:cursor-not-allowed disabled:opacity-40"

  useEffect(() => {
    if (dialog && dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal()
  }, [dialog])

  async function present() {
    setPresenting(true)
    setFullscreenError("")
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
    } catch {
      setFullscreenError("Đang trình chiếu trong cửa sổ. Có thể dùng F11 để mở toàn màn hình.")
    }
  }

  async function showControls() {
    setPresenting(false)
    if (document.fullscreenElement) await document.exitFullscreen()
  }

  async function confirm() {
    const ok = dialog === "close"
      ? await kiosk.act("close")
      : await kiosk.act("checkout", { ma_xac_nhan: keyword.trim(), ly_do_mo_som: reason.trim() || undefined })
    if (ok) setDialog(null)
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col p-4 sm:p-6 lg:p-8">
      <header className="w-full max-w-7xl mx-auto flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-5">
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-widest font-semibold text-cyan-300 flex items-center gap-2"><Monitor className="w-4 h-4" /> Điểm danh hội trường</p>
          <h1 className="font-display font-bold text-xl sm:text-3xl mt-2 leading-tight">{state?.ten_su_kien || "Sự kiện #" + eventId}</h1>
          {state && <p className="text-sm text-slate-300 mt-3 leading-relaxed">{state.ten_phong || "Chưa có thông tin phòng"} · {format(state.thoi_gian_bat_dau)} – {format(state.thoi_gian_ket_thuc)}</p>}
        </div>
        {presenting ? <button onClick={() => void showControls()} className="flex items-center gap-2 rounded-xl bg-slate-800 px-3 py-2 text-sm"><Settings2 className="w-4 h-4" /> Hiện điều khiển</button> : (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => navigate(admin ? "/admin/events" : "/organizer/events")} className="flex items-center gap-2 rounded-xl bg-slate-800 px-3 py-2 text-sm"><ArrowLeft className="w-4 h-4" /> Quản lý sự kiện</button>
            <button onClick={() => void present()} className="flex items-center gap-2 rounded-xl bg-cyan-400 px-3 py-2 text-sm font-semibold text-slate-950"><Maximize2 className="w-4 h-4" /> Trình chiếu</button>
          </div>
        )}
      </header>
      <main className={"flex-1 w-full max-w-7xl mx-auto grid gap-6 lg:gap-10 items-center py-6 " + (presenting ? "" : "lg:grid-cols-[minmax(0,1fr)_360px]")}>
        <section aria-label="Mã điểm danh hội trường" className="flex flex-col items-center text-center min-w-0 gap-5">
          <div role="status" aria-live="polite" className={"rounded-full px-5 py-2 text-sm sm:text-lg font-semibold border " + (gatesOpen && !error && !expired && session === "active" ? "bg-emerald-400/10 border-emerald-400/30 text-emerald-300" : "bg-slate-900 border-slate-700 text-slate-200")}>{title}</div>
          <div className="w-full max-w-[420px] aspect-square rounded-3xl bg-white p-6 sm:p-8 flex items-center justify-center shadow-xl">
            {kiosk.qr ? <QRCodeSVG value={kiosk.qr.qr_payload} size={360} level="M" className="w-full h-full" aria-label="QR điểm danh đang có hiệu lực" /> : (
              <div className="text-slate-600 px-2 flex flex-col items-center gap-4">
                {session === "loading" ? <RefreshCw className="w-12 h-12 animate-spin text-cyan-600" /> : <Lock className="w-12 h-12 text-slate-400" />}
                <p className="text-lg sm:text-xl font-bold text-slate-800">{title}</p>
                <p className="text-sm leading-relaxed">{expired ? "Đã hết thời gian quét mã. Vui lòng liên hệ bàn Ban tổ chức nếu cần hỗ trợ."
                  : error ? "Mã điểm danh sẽ hiển thị khi kết nối và phiên được xác nhận hợp lệ."
                    : session === "ended" ? "Ban tổ chức cần khởi tạo lại phiên nếu sự kiện còn trong thời gian điểm danh."
                      : state && !gatesOpen ? "Check-in khả dụng từ " + format(actions?.check_in.available_at) + ". Ban tổ chức sẽ mở cổng khi sẵn sàng."
                        : "Vui lòng chờ mã mới từ máy chủ."}</p>
              </div>
            )}
          </div>
          {kiosk.qr && <div className="w-full max-w-[420px]">
            <p className="text-sm text-slate-300">Không quét được QR? Nhập mã 8 ký tự</p>
            <p aria-label="Mã nhập tay" className="font-mono text-3xl sm:text-5xl font-bold tracking-[0.12em] text-cyan-300 my-3">{formatManualCode(kiosk.qr.manual_code)}</p>
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden"><div className="h-full bg-cyan-400 transition-all" style={{ width: Math.min(100, kiosk.seconds / kiosk.qr.chu_ky_giay * 100) + "%" }} /></div>
            <p className="text-sm text-slate-400 mt-3">Mã đổi sau {kiosk.seconds} giây · Quét bằng ứng dụng Campus Event Hub</p>
          </div>}
          {error && <div role="alert" className="max-w-lg rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-200">{error}</div>}
          {fullscreenError && <p className="text-sm text-amber-200">{fullscreenError}</p>}
          {kiosk.now > 0 && <p className="text-xs text-slate-400 flex items-center gap-2"><Clock className="w-3.5 h-3.5" /> Giờ máy chủ: {timeOnly.format(new Date(kiosk.now))} · Việt Nam</p>}
        </section>
        {!presenting && <aside aria-label="Điều khiển cổng điểm danh" className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 space-y-5">
          <div><p className="text-xs uppercase tracking-wider text-slate-400">{admin ? "Quản trị viên" : "Ban tổ chức"}</p><h2 className="text-xl font-bold mt-1">Điều khiển điểm danh</h2></div>
          {state && <div className="grid grid-cols-2 gap-2">
            {[{label:"Check-in",open:state.cong_check_in_mo}, {label:"Check-out",open:state.cong_check_out_mo}].map(({label,open}) => <p key={label} className="rounded-xl bg-slate-950 p-3 text-sm"><span className="text-slate-400 block mb-1">{label}</span><strong className={open ? "text-emerald-300" : "text-slate-300"}>{open ? "Đang mở" : "Đang đóng"}</strong></p>)}
          </div>}
          {actionError && <p role="alert" className="rounded-xl bg-red-400/10 p-3 text-sm text-red-200">{actionError}</p>}
          {(session === "ended" || session === "error") && <div className="rounded-xl bg-slate-950 p-4 space-y-3">
            <p className="text-sm text-slate-300">{expired || actions?.start_session === false ? "Sự kiện không trong thời gian được phép điểm danh." : "Phiên đã dừng. Khởi tạo phiên mới để tiếp tục điều khiển và trình chiếu."}</p>
            {(!state || actions?.start_session) && <button onClick={() => void kiosk.restart()} className={button + " bg-cyan-400 text-slate-950"}><RefreshCw className="w-4 h-4" /> Khởi tạo lại phiên</button>}
          </div>}
          <div className="space-y-4">
            <div>
              <button onClick={() => void kiosk.act("checkin")} disabled={!enabled || checkinEnded || !actions?.check_in.allowed} className={button + " bg-indigo-500 hover:bg-indigo-400"}><LogIn className="w-4 h-4" /> {checkinEnded ? "Check-in đã kết thúc" : state?.cong_check_in_mo ? "Check-in đang mở" : "Mở cổng Check-in"}</button>
              <p className="text-xs text-slate-400 mt-2 leading-relaxed">{actions?.check_in.reason} {state && !checkinEnded && "Khả dụng từ " + format(actions?.check_in.available_at) + "."}</p>
            </div>
            <div>
              <button onClick={() => { if (actions?.check_out.confirmation_required) { setKeyword(""); setReason(""); setDialog("early") } else { void kiosk.act("checkout") } }} disabled={!enabled || !actions?.check_out.allowed} className={button + (actions?.check_out.confirmation_required ? " bg-amber-500 hover:bg-amber-400 text-slate-950" : " bg-cyan-400 hover:bg-cyan-300 text-slate-950")}><LogOut className="w-4 h-4" /> {state?.cong_check_out_mo ? "Check-out đang mở" : actions?.check_out.confirmation_required ? "Mở Check-out sớm" : "Mở cổng Check-out"}</button>
              <p className="text-xs text-slate-400 mt-2 leading-relaxed">{actions?.check_out.reason} {state && "Mở sớm từ " + format(actions?.check_out.available_at) + "; tự mở lúc " + format(state.thoi_gian_ket_thuc) + " nếu chưa mở và chưa chủ động đóng cổng."}</p>
            </div>
            <button onClick={() => setDialog("close")} disabled={!enabled || !actions?.close_gates} className={button + " border border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700"}><Lock className="w-4 h-4" /> Đóng cổng và kết thúc phiên</button>
            {busy && <p role="status" className="text-sm text-cyan-200">Đang cập nhật cổng điểm danh…</p>}
          </div>
          <div className="border-t border-slate-700 pt-4 text-xs text-slate-400 space-y-2 leading-relaxed">
            <p>Hết thời gian điểm danh: <strong className="text-slate-200">{format(state?.thoi_gian_het_han_diem_danh)}</strong></p>
            {state?.thoi_gian_ket_thuc_thuc_te && <p>Kết thúc thực tế: <strong className="text-slate-200">{format(state.thoi_gian_ket_thuc_thuc_te)}</strong></p>}
            <p>Phiên trình chiếu hoạt động độc lập với đăng nhập trên thiết bị khác.</p>
          </div>
        </aside>}
      </main>
      {dialog && <dialog ref={dialogRef} onCancel={e => { if (busy) e.preventDefault(); else setDialog(null) }} onClose={() => { if (!busy) setDialog(null) }} aria-labelledby="kiosk-dialog-title" className="m-auto w-[90vw] max-w-md rounded-2xl border border-slate-600 bg-slate-900 p-6 text-white shadow-2xl backdrop:bg-black/70">
        <AlertTriangle className="w-8 h-8 text-amber-300 mb-3" />
        <h2 id="kiosk-dialog-title" className="text-xl font-bold">{dialog === "early" ? "Xác nhận mở Check-out sớm" : "Đóng cổng và kết thúc phiên?"}</h2>
        <p className="text-sm text-slate-300 mt-3 leading-relaxed">{dialog === "early" ? "Thao tác sẽ đóng Check-in, chuyển sang Check-out và chốt thời gian kết thúc thực tế để tính thời lượng tham dự và tỷ lệ điểm rèn luyện. Không thể mở lại Check-in sau bước này; trường hợp cần cứu xét sử dụng chức năng điều chỉnh điểm danh. Hệ thống ghi nhận người xác nhận trong nhật ký." : "Cả hai cổng sẽ đóng và mọi phiên trình chiếu của sự kiện sẽ bị thu hồi. Khi khởi tạo lại phiên, chỉ được mở lại cổng phù hợp với giai đoạn điểm danh; Check-in không thể mở lại nếu đã chuyển sang Check-out."}</p>
        {dialog === "early" && <div className="space-y-3 mt-4">
          <label className="block text-sm">Nhập CONFIRM hoặc XÁC NHẬN<input autoFocus value={keyword} onChange={e => setKeyword(e.target.value)} disabled={busy} className="block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 mt-2 text-white" /></label>
          <label className="block text-sm">Lý do mở sớm (không bắt buộc)<textarea value={reason} maxLength={1000} onChange={e => setReason(e.target.value)} disabled={busy} className="block w-full rounded-lg border border-slate-600 bg-slate-950 p-3 mt-2 text-white" /></label>
        </div>}
        {actionError && <p role="alert" className="text-sm text-red-200 mt-3">{actionError}</p>}
        <div className="flex gap-3 mt-5">
          <button disabled={busy} onClick={() => setDialog(null)} className="flex-1 rounded-lg bg-slate-700 px-4 py-3 text-sm font-semibold">Hủy</button>
          <button onClick={() => void confirm()} disabled={busy || (dialog === "early" && !["CONFIRM", "XÁC NHẬN"].includes(keyword.trim().toUpperCase()))} className="flex-1 rounded-lg bg-amber-400 px-4 py-3 text-sm font-bold text-slate-950 disabled:opacity-40">{busy ? "Đang xử lý…" : "Xác nhận"}</button>
        </div>
      </dialog>}
    </div>
  )
}
