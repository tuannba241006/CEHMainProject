import { kioskQrPattern, manualCodePattern } from "../lib/kioskCode"
import { useEffect, useRef, useState } from "react"
import { getApiErrorMessage, isApiError } from "../api/errors"
import { attendanceService, type KioskStateData, type KioskTotpData } from "../api/services/attendance.service"

export type KioskAction = "checkin" | "checkout" | "close"
type CheckoutConfirmation = { ma_xac_nhan: string; ly_do_mo_som?: string }
const starts = new Map<string, ReturnType<typeof attendanceService.startKiosk>>()

function startOnce(eventId: string) {
  const pending = starts.get(eventId)
  if (pending) return pending
  const request = attendanceService.startKiosk(eventId)
  starts.set(eventId, request)
  void request.finally(() => {
    if (starts.get(eventId) === request) starts.delete(eventId)
  }).catch(() => {})
  return request
}

export function useKioskSession(eventId: string) {
  const [state, setState] = useState<KioskStateData | null>(null)
  const [qr, setQr] = useState<KioskTotpData | null>(null)
  const [session, setSession] = useState<"loading" | "active" | "ended" | "error">("loading")
  const [error, setError] = useState("")
  const [actionError, setActionError] = useState("")
  const [busy, setBusy] = useState(false)
  const [clock, setClock] = useState({ server: 0, received: 0 })
  const [tick, setTick] = useState(0)
  const controller = useRef<{
    act: (action: KioskAction, payload?: CheckoutConfirmation) => Promise<boolean>
    restart: () => Promise<void>
    refresh: () => Promise<void>
  } | null>(null)

  useEffect(() => {
    let active = true
    let token = ""
    let revision = 0
    let readSequence = 0
    let pendingAction = false
    let timer: number | undefined
    const stopTimer = () => window.clearTimeout(timer)
    const apply = (data: KioskStateData, serverTime?: string) => {
      if (!serverTime || !Number.isFinite(Date.parse(serverTime))) throw new Error("Không nhận được giờ máy chủ hợp lệ.")
      if (data.cong_check_in_mo && (data.cong_check_out_mo || data.thoi_gian_ket_thuc_thuc_te !== null)) {
        throw new Error("Trạng thái cổng không hợp lệ: Check-in phải đóng khi đã chuyển sang Check-out.")
      }
      setState(data)
      setClock({ server: Date.parse(serverTime), received: performance.now() })
      setTick(performance.now())
    }
    async function status() {
      const response = await attendanceService.kioskStatus(eventId)
      if (active) apply(response.data, response.server_time)
      return response.data
    }
    async function read() {
      if (!active || !token) return
      const readingRevision = revision
      const sequence = ++readSequence
      stopTimer()
      try {
        const response = await attendanceService.totpStream(token)
        if (!active || readingRevision !== revision || sequence !== readSequence) return
        const data = response.data
        if (data.ma_su_kien !== Number(eventId) || !manualCodePattern.test(data.manual_code)
          || !validQr(data)
          || !Number.isInteger(data.expires_in_seconds) || data.expires_in_seconds < 1 || data.expires_in_seconds > 10 || data.chu_ky_giay !== 10
          || !Number.isFinite(Date.parse(data.het_han_luc))) {
          throw new Error("Mã điểm danh máy chủ trả về không hợp lệ.")
        }
        apply(data, response.server_time)
        setQr(data)
        setSession("active")
        setError("")
        const serverNow = Date.parse(response.server_time!)
        const deadlines = [Date.parse(data.het_han_luc), Date.parse(data.thoi_gian_het_han)]
        if (data.next_transition_at) deadlines.push(Date.parse(data.next_transition_at))
        const delay = Math.max(250, Math.min(5000, ...deadlines.map(time => time - serverNow + 100)))
        timer = window.setTimeout(() => { void read() }, delay)
      } catch (cause) {
        if (!active || readingRevision !== revision || sequence !== readSequence) return
        setQr(null)
        if (isApiError(cause) && cause.code === "KIOSK_TOKEN_INVALID") {
          token = ""
          setSession("ended")
          setError("Phiên trình chiếu đã hết hạn hoặc bị thu hồi. Hãy khởi tạo lại từ bảng điều khiển khi còn trong thời gian điểm danh.")
          try { await status() } catch { /* Preserve the terminal session message. */ }
        } else {
          setError(`Không thể đồng bộ máy chủ. ${getApiErrorMessage(cause)}`)
          timer = window.setTimeout(() => { void read() }, 3000)
        }
      }
    }
    async function begin() {
      stopTimer()
      revision++
      setSession("loading")
      setQr(null)
      setError("")
      setActionError("")
      try {
        const current = await status()
        if (!active) return
        if (!current.allowed_actions.start_session) {
          setSession("ended")
          return
        }
        const response = await startOnce(eventId)
        if (!active) return
        if (!response.data.kiosk_token) throw new Error("Không nhận được phiên trình chiếu.")
        token = response.data.kiosk_token
        apply(response.data.kiosk, response.server_time)
        setSession("active")
        await read()
      } catch (cause) {
        if (active) {
          setSession("error")
          setError(getApiErrorMessage(cause))
        }
      }
    }
    controller.current = {
      refresh: read,
      restart: begin,
      async act(action, payload) {
        if (pendingAction || !active || !token) return false
        pendingAction = true
        revision++
        stopTimer()
        setBusy(true)
        setActionError("")
        try {
          const response = action === "checkin"
            ? await attendanceService.openCheckin(eventId)
            : action === "checkout"
              ? await attendanceService.openCheckout(eventId, payload)
              : await attendanceService.closeGates(eventId)
          if (!active) return false
          apply(response.data.kiosk, response.server_time)
          setQr(null)
          if (action === "close") {
            token = ""
            setSession("ended")
          } else {
            await read()
          }
          return true
        } catch (cause) {
          if (active) {
            setActionError(getApiErrorMessage(cause))
            await read()
          }
          return false
        } finally {
          pendingAction = false
          if (active) setBusy(false)
        }
      },
    }
    setState(null)
    setBusy(false)
    void begin()
    const ticker = window.setInterval(() => { if (active) setTick(performance.now()) }, 250)
    const onVisible = () => { if (document.visibilityState === "visible" && !pendingAction) void read() }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      active = false
      revision++
      stopTimer()
      window.clearInterval(ticker)
      document.removeEventListener("visibilitychange", onVisible)
      controller.current = null
    }
  }, [eventId])

  const now = clock.server ? clock.server + Math.max(0, tick - clock.received) : 0
  const seconds = qr ? Math.max(0, Math.ceil((Date.parse(qr.het_han_luc) - now) / 1000)) : 0
  const expired = !!state && now >= Date.parse(state.thoi_gian_het_han_diem_danh)
  const canDisplayQr = session === "active" && !error && !expired && seconds > 0
    && !!state && (state.cong_check_in_mo || state.cong_check_out_mo)

  return {
    state, qr: canDisplayQr ? qr : null, seconds, now, session, expired, error, actionError, busy,
    act: (action: KioskAction, payload?: CheckoutConfirmation) => controller.current?.act(action, payload) ?? Promise.resolve(false),
    restart: () => controller.current?.restart(),
    refresh: () => controller.current?.refresh(),
  }
}

function validQr(data: KioskTotpData) {
  const parts = kioskQrPattern.exec(data.qr_payload)
  const mode = data.cong_check_out_mo ? "OUT" : data.cong_check_in_mo ? "IN" : "CLOSED"
  return !!parts && Number(parts[1]) === data.ma_su_kien && Number(parts[2]) === data.ma_phien_kiosk && parts[3] === mode
}
