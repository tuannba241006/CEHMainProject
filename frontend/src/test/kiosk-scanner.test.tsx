import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import CheckInScanner from "../screens/student/CheckInScanner"
import { ticketsService } from "../api/services/tickets.service"
import { attendanceService } from "../api/services/attendance.service"
import type { Ticket } from "../data/contract"

const camera = vi.hoisted(() => ({ onCode: (_code: string) => {}, stop: vi.fn() }))
vi.mock("../context/UserContext", () => ({ useUser: () => ({ user: { studentId: "21520001" } }) }))
vi.mock("../context/AppContext", () => ({ useApp: () => ({ tickets: [], checkIn: vi.fn(), checkOut: vi.fn() }) }))
vi.mock("../hooks/useKioskCamera", () => ({ useKioskCamera: (onCode: (code: string) => void) => {
  camera.onCode = onCode
  return { cameraState: "idle", videoRef: { current: null }, startCamera: vi.fn(), stopCamera: camera.stop }
} }))
const ticket: Ticket = {
  ma_dang_ky: 5, ma_su_kien: 317, ten_su_kien: "Kiosk UAT", trang_thai: "DaDangKy", ten_phong: "C109", co_so: "CoSo1",
  ma_ve_uuid: "test-ticket", trang_thai_su_kien: "PUBLISHED",
  thoi_gian_bat_dau: "2026-12-04T11:00:00+07:00", thoi_gian_ket_thuc: "2026-12-04T13:00:00+07:00",
  thoi_gian_dang_ky: "2026-12-01T11:00:00+07:00", han_chot_huy: "2026-12-04T07:00:00+07:00",
  cho_phep_huy: false, ti_le_drl: 0, diem_drl_du_kien: 0, da_feedback: false, co_the_feedback: false,
  du_dieu_kien_drl: false, co_the_nhan_chung_nhan: false, vi_pham_no_show: false, nghi_van_gian_lan: false,
}
describe("Student kiosk scanner credentials", () => {
  beforeEach(() => {
    vi.spyOn(ticketsService, "mine").mockResolvedValue({ success: true, data: [ticket] })
    vi.spyOn(attendanceService, "selfCheckin").mockResolvedValue({ success: true, data: { ma_dang_ky: 5, trang_thai: "DaCheckIn", thoi_gian_check_in: "2026-12-04T12:00:00+07:00" } })
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it("submits a normalized grouped manual code and binds the device", async () => {
    render(<CheckInScanner onNavigate={vi.fn()} />)
    await screen.findByRole("option", { name: /Kiosk UAT/ })
    fireEvent.change(screen.getByLabelText("Mã nhập tay"), { target: { value: " k7mp - 4xq9 " } })
    const codeInput = screen.getByLabelText("Mã nhập tay") as HTMLInputElement
    expect(codeInput.maxLength === -1 || codeInput.maxLength >= " k7mp - 4xq9 ".length).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }))
    await waitFor(() => expect(attendanceService.selfCheckin).toHaveBeenCalledWith({ ma_su_kien: 317, manual_code: "K7MP4XQ9" }, expect.any(String)))
  })

  it("retains a partial entry and keeps a rejected expired code for editing", async () => {
    vi.mocked(attendanceService.selfCheckin).mockRejectedValue(new Error("Mã điểm danh đã hết hạn"))
    render(<CheckInScanner onNavigate={vi.fn()} />)
    await screen.findByRole("option", { name: /Kiosk UAT/ })
    const input = screen.getByLabelText("Mã nhập tay")
    fireEvent.change(input, { target: { value: "K7MP" } })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    expect((input as HTMLInputElement).value).toBe("K7MP")
    expect((screen.getByRole("button", { name: "Xác nhận" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(input, { target: { value: "K7MP-4XQ9" } })
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }))
    await waitFor(() => expect(screen.getByText(/Mã điểm danh đã hết hạn/)).toBeDefined())
    expect((input as HTMLInputElement).value).toBe("K7MP-4XQ9")
  })

  it("sends the complete signed QR without converting it to a manual code", async () => {
    render(<CheckInScanner onNavigate={vi.fn()} />)
    await screen.findByRole("option", { name: /Kiosk UAT/ })
    const qr = "CEH2K.317.12.IN.179636040." + "a".repeat(43)
    await act(async () => { camera.onCode(qr) })
    expect(attendanceService.selfCheckin).toHaveBeenCalledWith({ ma_su_kien: 317, qr_token: qr }, expect.any(String))
  })
})
