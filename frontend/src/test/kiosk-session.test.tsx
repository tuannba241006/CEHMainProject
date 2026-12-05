import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../api/errors"
import { attendanceService, type KioskStateData, type KioskTotpData } from "../api/services/attendance.service"
import { useKioskSession } from "../hooks/useKioskSession"

const serverTime = "2026-12-04T12:00:00+07:00"
const state: KioskStateData = {
  ma_su_kien: 9301, ten_su_kien: "Kiosk UAT", ten_phong: "C109", trang_thai: "PUBLISHED",
  thoi_gian_bat_dau: "2026-12-04T11:00:00+07:00", thoi_gian_ket_thuc: "2026-12-04T13:00:00+07:00",
  thoi_gian_ket_thuc_thuc_te: null, thoi_gian_mo_cong_check_in: null,
  thoi_gian_het_han_diem_danh: "2026-12-04T13:15:00+07:00",
  cong_check_in_mo: false, cong_check_out_mo: false, da_dong_cong_thu_cong: false, next_transition_at: null,
  allowed_actions: {
    start_session: true, close_gates: true,
    check_in: { allowed: true, available_at: "2026-12-04T10:30:00+07:00", reason: null },
    check_out: { allowed: false, available_at: "2026-12-04T12:35:00+07:00", reason: "Chưa đến giờ", confirmation_required: false },
  },
}
const stream = (overrides: Partial<KioskTotpData> = {}): KioskTotpData => {
 const mode = overrides.cong_check_out_mo ? "OUT" : overrides.cong_check_in_mo ? "IN" : "CLOSED"
 return ({
  ...structuredClone(state), ma_phien_kiosk: 12, thoi_gian_het_han: state.thoi_gian_het_han_diem_danh,
  che_do_hien_tai: "DONG", manual_code: "K7MP4XQ9", totp_code: "K7MP4XQ9", qr_payload: `CEH2K.9301.12.${mode}.179636040.${"a".repeat(43)}`,
  chu_ky_giay: 10, het_han_luc: "2026-12-04T12:00:10+07:00", expires_in_seconds: 10, ...overrides,
})
}
const envelope = <T,>(data: T) => ({ success: true, data, server_time: serverTime })
async function settle() { await act(async () => { await Promise.resolve() }) }

describe("Kiosk server state and session lifecycle", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(attendanceService, "kioskStatus").mockResolvedValue(envelope(structuredClone(state)))
    vi.spyOn(attendanceService, "startKiosk").mockResolvedValue(envelope({ ma_phien_kiosk: 12, kiosk_token: "test-token", thoi_gian_het_han: state.thoi_gian_het_han_diem_danh, kiosk: structuredClone(state) }))
    vi.spyOn(attendanceService, "totpStream").mockResolvedValue(envelope(stream()))
  })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

  it("hides QR while closed and displays only checkout in the checkout phase", async () => {
    const { result } = renderHook(() => useKioskSession("9301"))
    await settle()
    expect(result.current.qr).toBeNull()
    vi.mocked(attendanceService.totpStream).mockResolvedValue(envelope(stream({ cong_check_in_mo: false, cong_check_out_mo: true, thoi_gian_ket_thuc_thuc_te: serverTime })))
    await act(async () => { await result.current.refresh() })
    expect(result.current.state?.cong_check_in_mo).toBe(false)
    expect(result.current.state?.cong_check_out_mo).toBe(true)
    expect(result.current.qr?.totp_code).toBe("K7MP4XQ9")
  })

  it("hides the QR when a server response incorrectly opens both gates", async () => {
    const { result } = renderHook(() => useKioskSession("9301"))
    await settle()
    vi.mocked(attendanceService.totpStream).mockResolvedValue(envelope(stream({ cong_check_in_mo: true, cong_check_out_mo: true })))
    await act(async () => { await result.current.refresh() })
    expect(result.current.qr).toBeNull()
    expect(result.current.error).toContain("Check-in phải đóng")
  })

  it("applies the server checkout transition and keeps checkin disabled after session restart", async () => {
    vi.mocked(attendanceService.totpStream).mockResolvedValue(envelope(stream({ cong_check_in_mo: true })))
    const { result } = renderHook(() => useKioskSession("9301"))
    await settle()
    const checkout = stream({
      cong_check_in_mo: false, cong_check_out_mo: true, thoi_gian_ket_thuc_thuc_te: serverTime,
      allowed_actions: { ...state.allowed_actions, check_in: { ...state.allowed_actions.check_in, allowed: false, reason: "Check-in đã kết thúc." } },
    })
    vi.spyOn(attendanceService, "openCheckout").mockResolvedValue(envelope({ kiosk: checkout }))
    vi.mocked(attendanceService.totpStream).mockResolvedValue(envelope(checkout))
    await act(async () => { expect(await result.current.act("checkout", { ma_xac_nhan: "CONFIRM" })).toBe(true) })
    expect(result.current.state?.cong_check_in_mo).toBe(false)
    expect(result.current.state?.cong_check_out_mo).toBe(true)
    await act(async () => { await result.current.restart() })
    expect(result.current.state?.allowed_actions.check_in.allowed).toBe(false)
    expect(result.current.state?.thoi_gian_ket_thuc_thuc_te).toBe(serverTime)
  })

  it("uses server time even when the device clock is wrong", async () => {
    vi.setSystemTime(new Date("2040-01-01"))
    const { result } = renderHook(() => useKioskSession("9301"))
    await settle()
    expect(Math.abs(result.current.now - Date.parse(serverTime))).toBeLessThan(100)
    expect(result.current.expired).toBe(false)
  })

  it("does not generate a local QR when starting fails", async () => {
    vi.mocked(attendanceService.startKiosk).mockRejectedValue(new Error("Không kết nối được"))
    const { result } = renderHook(() => useKioskSession("9301"))
    await settle()
    expect(result.current.session).toBe("error")
    expect(result.current.qr).toBeNull()
    expect(attendanceService.totpStream).not.toHaveBeenCalled()
  })

  it("preserves server gate state on network failure while hiding the QR", async () => {
    vi.mocked(attendanceService.totpStream).mockResolvedValue(envelope(stream({ cong_check_in_mo: true })))
    const { result } = renderHook(() => useKioskSession("9301"))
    await settle()
    vi.mocked(attendanceService.totpStream).mockRejectedValue(new Error("Network offline"))
    await act(async () => { await result.current.refresh() })
    expect(result.current.state?.cong_check_in_mo).toBe(true)
    expect(result.current.qr).toBeNull()
    expect(result.current.error).toContain("Không thể đồng bộ")
  })

  it("stops polling a revoked token until the operator starts again", async () => {
    const { result } = renderHook(() => useKioskSession("9301"))
    await settle()
    vi.mocked(attendanceService.totpStream).mockRejectedValue(new ApiError(401, { error: "KIOSK_TOKEN_INVALID" }))
    await act(async () => { await result.current.refresh() })
    const calls = vi.mocked(attendanceService.totpStream).mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(result.current.session).toBe("ended")
    expect(result.current.qr).toBeNull()
    expect(attendanceService.totpStream).toHaveBeenCalledTimes(calls)
  })

  it("ignores a stale poll that arrives after a successful gate command", async () => {
    const { result } = renderHook(() => useKioskSession("9301"))
    await settle()
    let resolvePoll!: (value: ReturnType<typeof envelope<KioskTotpData>>) => void
    vi.mocked(attendanceService.totpStream).mockImplementationOnce(() => new Promise(resolve => { resolvePoll = resolve }))
    let oldPoll: Promise<void> | undefined
    act(() => { oldPoll = result.current.refresh() })
    const opened = stream({ cong_check_in_mo: true })
    vi.spyOn(attendanceService, "openCheckin").mockResolvedValue(envelope({ kiosk: opened }))
    vi.mocked(attendanceService.totpStream).mockResolvedValue(envelope(opened))
    await act(async () => { expect(await result.current.act("checkin")).toBe(true) })
    await act(async () => { resolvePoll(envelope(stream())); await oldPoll })
    expect(result.current.state?.cong_check_in_mo).toBe(true)
    expect(result.current.qr).not.toBeNull()
  })

  it("ends the session after close and requires a new session before reopening", async () => {
    const { result } = renderHook(() => useKioskSession("9301"))
    await settle()
    vi.spyOn(attendanceService, "closeGates").mockResolvedValue(envelope({ kiosk: { ...state, da_dong_cong_thu_cong: true } }))
    await act(async () => { expect(await result.current.act("close")).toBe(true) })
    expect(result.current.session).toBe("ended")
    expect(await result.current.act("checkin")).toBe(false)
    await act(async () => { await result.current.restart() })
    expect(result.current.session).toBe("active")
    expect(attendanceService.startKiosk).toHaveBeenCalledTimes(2)
  })
})
