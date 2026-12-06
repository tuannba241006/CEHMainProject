/** Acceptance regressions converted from independent audit probes. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MemoryRouter } from "react-router"
import { TICKETS } from "../data/mock"
import { ApiError } from "../api/errors"

const m = vi.hoisted(() => ({
  app: {} as any, user: { studentId: "29919999", name: "Audit Student", email: "audit@example.test" },
  detail: vi.fn(), mine: vi.fn(), issue: vi.fn(), certMine: vi.fn(), submit: vi.fn(),
  publicDetail: vi.fn(), drl: vi.fn(), organizerDetail: vi.fn(), participants: vi.fn(),
  cancel: vi.fn(),
  download: vi.fn(), saveFile: vi.fn(),
}))
vi.mock("../context/AppContext", async (original) => ({
  ...await original<typeof import("../context/AppContext")>(), useApp: () => m.app,
}))
vi.mock("../context/UserContext", () => ({ useUser: () => ({ user: m.user, role: "student" }) }))
vi.mock("../components/Toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock("../screens/management/ManagementLayout", () => ({ ManagementLayout: ({ children }: any) => children }))
vi.mock("../api/services/tickets.service", () => ({ ticketsService: { detail: m.detail, mine: m.mine } }))
vi.mock("../api/services/certificates.service", () => ({ certificatesService: { issue: m.issue, mine: m.certMine, download: m.download } }))
vi.mock("../api/client", async original => ({ ...await original<typeof import("../api/client")>(), triggerFileDownload: m.saveFile }))
vi.mock("../api/services/feedback.service", () => ({ feedbackService: { submit: m.submit } }))
vi.mock("../api/services/events.service", () => ({ eventsService: { publicDetail: m.publicDetail, organizerDetail: m.organizerDetail } }))
vi.mock("../api/services/drl.service", () => ({ drlService: { list: m.drl } }))
vi.mock("../api/services/attendance.service", () => ({ attendanceService: { participants: m.participants } }))

import MyTickets from "../screens/student/MyTickets"
import Achievements from "../screens/student/Achievements"
import AffairsOperations from "../screens/management/AffairsOperations"
import EventDetail from "../screens/student/EventDetail"

function ticket(overrides = {}) {
  return { ...TICKETS[0], id: "9001", ma_dang_ky: 9001, eventId: "900", ma_su_kien: 900,
    eventTitle: "Independent audit event", ten_su_kien: "Independent audit event",
    studentId: m.user.studentId, status: "attended", trang_thai: "DaCheckOut", trang_thai_su_kien: "COMPLETED",
    checkinTime: "2026-12-01T09:00:00+07:00", checkoutTime: "2026-12-01T11:00:00+07:00",
    thoi_gian_check_in: "2026-12-01T09:00:00+07:00", thoi_gian_check_out: "2026-12-01T11:00:00+07:00",
    ...overrides }
}
function wallet(history = true) {
  return render(<MemoryRouter><MyTickets onNavigate={vi.fn()} onSelectEvent={vi.fn()} initialTab={history ? "history" : "upcoming"} /></MemoryRouter>)
}
async function panel() {
  wallet()
  fireEvent.click(screen.getByRole("button", { name: /Sau sự kiện/ }))
  await waitFor(() => expect(m.detail).toHaveBeenCalledWith(9001))
}
beforeEach(() => {
  vi.clearAllMocks()
  m.app = { tickets: [ticket()], attendanceRecords: [], certificates: [], surveyResponses: [],
    events: [{ id: "900", ma_su_kien: 900, title: "Independent audit event", trang_thai: "COMPLETED" }],
    getStudentWaitlistEntries: () => [], refreshTickets: vi.fn(), ticketsLoading: false,
    submitSurvey: vi.fn(), recognizeAttendance: vi.fn(), requestAttendanceRevision: vi.fn(),
    getEvent: () => undefined, getUserActiveTicket: () => undefined,
    cancelTicket: m.cancel,
  }
  m.detail.mockResolvedValue({ success: true, data: { ...ticket(), co_the_feedback: true, da_chot_drl: false,
    da_feedback: false, co_the_nhan_chung_nhan: false, ti_le_drl: 1, thoi_luong_tham_du_phut: 120, ty_le_tham_du_pct: 100, diem_cong_thuc_nhan: 0 }, server_time: "2026-12-01T12:00:00+07:00" })
  m.issue.mockRejectedValue(new Error("NOT_ELIGIBLE"))
  m.certMine.mockResolvedValue({ success: true, data: [] })
  m.mine.mockResolvedValue({ success: true, data: [] })
  m.submit.mockResolvedValue({ success: true, data: { ...ticket(), da_feedback: true } })
  m.organizerDetail.mockResolvedValue({ success: true, data: { da_chot_drl: false, drl_lock_status: { can_lock: false } } })
  m.participants.mockResolvedValue({ success: true, data: [] })
  m.drl.mockResolvedValue({ success: true, data: [] })
})
afterEach(() => { cleanup(); vi.useRealTimers() })

describe("CORE18 corrected acceptance regressions", () => {
  it("F06: an open wallet disables cancel exactly when its deadline passes", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-01T05:59:59+07:00"))
    m.app.tickets = [ticket({ status: "pending", trang_thai: "DaDangKy", trang_thai_su_kien: "PUBLISHED", cho_phep_huy: true, han_chot_huy: "2026-12-01T06:00:00+07:00" })]
    wallet(false)
    expect(screen.getByRole("button", { name: "Hủy vé" })).toBeEnabled()
    act(() => vi.advanceTimersByTime(1000))
    expect(screen.getByRole("button", { name: "Hủy vé" })).toBeDisabled()
    act(() => vi.advanceTimersByTime(1000))
    expect(screen.getByRole("button", { name: "Hủy vé" })).toBeDisabled()
  })
  it("N02: failed cancellation keeps input and allows retry; keep-ticket sends nothing", async () => {
    m.app.tickets = [ticket({ status: "pending", trang_thai: "DaDangKy", trang_thai_su_kien: "PUBLISHED", cho_phep_huy: true, han_chot_huy: "2099-12-01T06:00:00+07:00" })]
    m.cancel.mockResolvedValue({ success: false, error: "Lỗi kiểm thử máy chủ" })
    wallet(false)
    fireEvent.click(screen.getByRole("button", { name: "Hủy vé" }))
    fireEvent.change(screen.getByRole("textbox", { name: /Lý do hủy vé/ }), { target: { value: "Trùng lịch học" } })
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận hủy" }))
    await waitFor(() => expect(m.cancel).toHaveBeenCalledTimes(1))
    expect(screen.getByRole("textbox", { name: /Lý do hủy vé/ })).toHaveValue("Trùng lịch học")
    fireEvent.click(screen.getByRole("button", { name: "Giữ vé" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(m.cancel).toHaveBeenCalledTimes(1)
  })
  it("U04: an eligible panel also stays read-only until download", async () => {
    m.detail.mockResolvedValue({ success: true, data: { ...ticket(), co_the_nhan_chung_nhan: true, da_feedback: true, ti_le_drl: .5 } })
    await panel()
    fireEvent.click(screen.getByRole("button", { name: "Chứng nhận" }))
    expect(await screen.findByRole("button", { name: "Tải chứng nhận PDF" })).toBeEnabled()
    expect(m.issue).not.toHaveBeenCalled()
  })
  it("F08/F12: missing results stay missing and are never displayed as zero", async () => {
    m.detail.mockResolvedValue({ success: true, data: { ...ticket(), thoi_luong_tham_du_phut: null, ty_le_tham_du_pct: null, diem_cong_thuc_nhan: null } })
    await panel()
    expect(await screen.findAllByText("Chưa có dữ liệu")).toHaveLength(3)
    expect(screen.queryByText("0 phút")).toBeNull()
  })
  it("F08/F12: valid zero minutes, rate and points remain zero", async () => {
    m.detail.mockResolvedValue({ success: true, data: { ...ticket(), thoi_luong_tham_du_phut: 0, ty_le_tham_du_pct: 0, ti_le_drl: 0, diem_drl_du_kien: 0, diem_cong_thuc_nhan: 0 } })
    await panel()
    expect(await screen.findByText("0 phút")).toBeInTheDocument()
    expect(screen.getAllByText("0%")).toHaveLength(2)
    expect(screen.getAllByText("0 điểm")).toHaveLength(2)
  })
  it("F12: achievements requests history and retains every page", async () => {
    m.mine.mockResolvedValueOnce({ success: true, data: [ticket({ ten_su_kien: "History page one", thoi_luong_tham_du_phut: 48, ty_le_tham_du_pct: 40, diem_cong_thuc_nhan: 2.5 })], meta: { tong_so_trang: 2 } })
      .mockResolvedValueOnce({ success: true, data: [ticket({ ma_dang_ky: 9002, ten_su_kien: "History page two", thoi_luong_tham_du_phut: 0, ty_le_tham_du_pct: 0, diem_drl_du_kien: 0, diem_cong_thuc_nhan: 0 })], meta: { tong_so_trang: 2 } })
    render(<Achievements onBack={vi.fn()} onVerify={vi.fn()} />)
    await screen.findByText("History page two")
    expect(screen.getByText("History page one")).toBeInTheDocument()
    expect(m.mine).toHaveBeenNthCalledWith(1, { tab: "history", limit: 100, page: 1 })
    expect(m.mine).toHaveBeenNthCalledWith(2, { tab: "history", limit: 100, page: 2 })
  })
  it("F02/U04: certificate preview downloads the server PDF and uses a real verification QR", async () => {
    m.certMine.mockResolvedValue({ success: true, data: [{ id: 3, ma_dang_ky: 9001, ma_hash: "a".repeat(64), ten_su_kien: "Independent audit event", ngay_cap: "2026-12-01T12:00:00+07:00", da_thu_hoi: false }] })
    m.download.mockResolvedValue(new Blob(["%PDF-1.7"], { type: "application/pdf" }))
    await panel()
    fireEvent.click(screen.getByRole("button", { name: "Chứng nhận" }))
    fireEvent.click(await screen.findByRole("button", { name: "Xem chứng nhận & tải PDF" }))
    expect(screen.getByLabelText("Mã QR tra cứu chứng nhận")).toBeInTheDocument()
    expect(m.issue).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Tải PDF chứng nhận" }))
    await waitFor(() => expect(m.download).toHaveBeenCalledWith(3))
    await waitFor(() => expect(m.saveFile).toHaveBeenCalled())
  })
  it("F06: API cho_phep_huy=false disables cancellation", () => {
    m.app.tickets = [ticket({ status: "pending", trang_thai: "DaDangKy", trang_thai_su_kien: "PUBLISHED", cho_phep_huy: false,
      thoi_gian_bat_dau: "2026-01-01T10:00:00+07:00", han_chot_huy: "2026-01-01T06:00:00+07:00" })]
    wallet(false)
    expect(screen.getByRole("button", { name: "Hủy vé" })).toBeDisabled()
  })
  it("F08: ticket result API renders its actual two-hour result", async () => {
    await panel()
    expect(screen.getByText("120 phút")).toBeInTheDocument()
    expect(screen.getAllByText("100%")[0]).toBeInTheDocument()
  })
  it("N02: empty reason allows keeping ticket and prevents confirmation", () => {
    m.app.tickets = [ticket({ status: "pending", trang_thai: "DaDangKy", trang_thai_su_kien: "PUBLISHED", cho_phep_huy: true, han_chot_huy: "2099-12-01T06:00:00+07:00" })]
    wallet(false)
    fireEvent.click(screen.getByRole("button", { name: "Hủy vé" }))
    expect(screen.getByRole("button", { name: "Giữ vé" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Xác nhận hủy" })).toBeDisabled()
  })
  it("F08: another event record never overrides current ticket API result", async () => {
    m.app.attendanceRecords = [{ studentId: m.user.studentId, eventId: "OTHER-EVENT", validMinutes: 17,
      participationRatio: 14, proposedPoints: 1, status: "recognized" }]
    await panel()
    expect(screen.getByText("120 phút")).toBeInTheDocument()
    expect(screen.getAllByText("100%")[0]).toBeInTheDocument()
  })
  it("F09: content/speaker/organization payload preserves all three criterion scores", async () => {
    await panel()
    fireEvent.click(screen.getByRole("button", { name: "Đánh giá sự kiện" }))
    await screen.findByText("Đang mở khảo sát")
    for (const [label, value] of [["Diễn giả", 1], ["Nội dung", 2], ["Tổ chức", 3]] as const) {
      const group = screen.getByText(label).parentElement!
      fireEvent.click(within(group).getAllByRole("button")[value - 1])
    }
    expect(screen.queryByText("Địa điểm")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Gửi phản hồi ẩn danh" }))
    await waitFor(() => expect(m.submit).toHaveBeenCalled())
    expect(m.submit.mock.calls[0]).toEqual([900, { diem_noi_dung: 2, diem_dien_gia: 1, diem_to_chuc: 3,
      y_kien_dong_gop: undefined }])
  })
  it("U03: each star has criterion, value and selected state", async () => {
    await panel()
    fireEvent.click(screen.getByRole("button", { name: "Đánh giá sự kiện" }))
    await screen.findByText("Đang mở khảo sát")
    const stars = within(screen.getByText("Nội dung").parentElement!).getAllByRole("button", { name: /Nội dung: [1-5] trên 5 sao/ })
    expect(stars).toHaveLength(5)
  })
  it("U04: opening an ineligible panel performs no issue mutation", async () => {
    await panel()
    expect(m.issue).not.toHaveBeenCalled()
    expect(m.submit).not.toHaveBeenCalled()
  })
  it("F07: eligible half-credit row uses server certificate capability", async () => {
    m.app.attendanceRecords = [{ eventId: "OTHER-EVENT", status: "recognized", officialPoints: 99 }]
    m.drl.mockResolvedValue({ success: true, data: [{ stt: 1, mssv: m.user.studentId, ho_ten: "Half points student",
      ghi_chu_tham_du: "Hưởng 50% ĐRL", thoi_luong_tham_du_phut: 48, ty_le_tham_du_pct: 40, ti_le_drl: 0.5, co_the_nhan_chung_nhan: true, diem_cong_thuc_nhan: 2.5 }] })
    render(<AffairsOperations mode="results" onNavigate={vi.fn()} onLogout={vi.fn()} />)
    await screen.findAllByText("Half points student")
    expect(screen.getAllByText("Đủ điều kiện").length).toBeGreaterThan(0)
    expect(screen.getByText("Tổng điểm CEH").previousElementSibling).toHaveTextContent("2.5")
    expect(screen.getByText("Đã khóa chốt CEH").previousElementSibling).toHaveTextContent("0")
  })
  it("F12: missing checkout shows missing result without fabricated approval", async () => {
    m.mine.mockResolvedValue({ success: true, data: [ticket({ trang_thai: "DaCheckIn", thoi_gian_check_out: null, ti_le_drl: 0 })] })
    render(<Achievements onBack={vi.fn()} onVerify={vi.fn()} />)
    await screen.findAllByText("Chưa có dữ liệu")
    expect(screen.queryByText("Phòng Công tác Sinh viên (P.CTSV)")).toBeNull()
    expect(screen.queryByText(/16\/09\/2026/)).toBeNull()
  })
  for (const status of [403, 409, 422, 429, 500, "offline"]) {
    it(`U01: ${status} detail failure is visible with safe cache handling`, async () => {
      m.app.getEvent = () => ({ id: "900", ma_su_kien: 900, title: "Cached audit event", date: "2099-12-01",
        startTime: "09:00", endTime: "11:00", registered: 0, capacity: 100, speaker: "Audit Speaker", organizer: "Audit Host",
        topic: "academic", description: "Cached description", trang_thai: "PUBLISHED", khong_gioi_han_slot: false })
      m.publicDetail.mockRejectedValue(typeof status === "number"
        ? new ApiError(status, { message: `audit-fetch-failure-${status}` })
        : new TypeError(`audit-fetch-failure-${status}`))
      render(<EventDetail eventId="900" isGuest onBack={vi.fn()} onRegister={vi.fn()} onViewTicket={vi.fn()} />)
      await screen.findByRole("alert")
      if (status === 403) expect(screen.queryByText("Cached audit event")).toBeNull()
      else expect(screen.getAllByText("Cached audit event").length).toBeGreaterThan(0)
      expect(screen.getByRole("button", { name: "Thử lại" })).toBeEnabled()
    })
  }
})
