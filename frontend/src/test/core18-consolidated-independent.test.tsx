/** Regressions for approved CORE24 behavior; historical observations remain in raw evidence. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MemoryRouter, useLocation } from "react-router"
import { ApiError } from "../api/errors"
import { TICKETS } from "../data/mock"

const m = vi.hoisted(() => ({
  cohostInvitations: vi.fn(),
  app: {} as any, identity: {} as any, realApproval: false, realTickets: false, realLayout: false,
  publicList: vi.fn(), organizerList: vi.fn(), detail: vi.fn(), publicDetail: vi.fn(), queue: vi.fn(),
  participants: vi.fn(), staff: vi.fn(), scan: vi.fn(), myStaff: vi.fn(), summary: vi.fn(), manual: vi.fn(),
  roomList: vi.fn(), schedule: vi.fn(), certVerify: vi.fn(), mine: vi.fn(),
  exportDrl: vi.fn(), toast: vi.fn(), apiGet: vi.fn(), analytics: vi.fn(), createDraft: vi.fn(), submitDraft: vi.fn(),
}))
vi.mock("../context/AppContext", async original => {
  const real = await original<typeof import("../context/AppContext")>()
  const approvals = await import("../context/ApprovalDataContext")
  const tickets = await import("../context/TicketDataContext")
  return { ...real, useApp: () => m.realApproval ? approvals.useApprovalData()
    : m.realTickets ? { ...m.app, ...tickets.useTicketData() } : m.app }
})
vi.mock("../context/EventDataContext", async original => ({
  ...await original<typeof import("../context/EventDataContext")>(),
  useEventData: () => ({ events: m.app.events, setEvents: vi.fn() }),
}))
vi.mock("../context/UserContext", () => ({ useUser: () => m.identity }))
vi.mock("../components/Toast", () => ({ useToast: () => ({ showToast: m.toast }) }))
vi.mock("../screens/organizer/OrgLayout", async original => {
  const real = await original<typeof import("../screens/organizer/OrgLayout")>()
  return {
    OrgLayout: (props: any) =>
      m.realLayout ? <real.OrgLayout {...props} /> : props.children
  }
})
vi.mock("../screens/admin/AdminLayout", () => ({ default: ({ children }: any) => children }))
vi.mock("../screens/management/ManagementLayout", async original => {
  const real = await original<typeof import("../screens/management/ManagementLayout")>()
  return { ManagementLayout: (props: any) => m.realLayout ? <real.ManagementLayout {...props} /> : props.children }
})
vi.mock("../api/services/events.service", () => ({ eventsService: {
  getEvents: m.publicList, listPublic: m.publicList, organizerList: m.organizerList,
  organizerDetail: m.detail, publicDetail: m.publicDetail, reviewQueue: m.queue,
  createDraft: m.createDraft, submitApproval: m.submitDraft,
  getCohostInvitations: m.cohostInvitations,
} }))
vi.mock("../api/services/attendance.service", () => ({ attendanceService: {
  participants: m.participants, staff: m.staff, staffScan: m.scan, myStaffEvents: m.myStaff, staffSummary: m.summary, manualOverride: m.manual,
} }))
vi.mock("../api/services/rooms.service", () => ({ roomsService: { list: m.roomList, schedule: m.schedule } }))
vi.mock("../api/services/tickets.service", () => ({ ticketsService: { mine: m.mine } }))
vi.mock("../api/services/certificates.service", () => ({ certificatesService: { verify: m.certVerify } }))
vi.mock("../api/services/drl.service", () => ({ drlService: { export: m.exportDrl } }))
vi.mock("../api/services/reports.service", () => ({ reportsService: { organizerAnalytics: m.analytics } }))
vi.mock("../api/client", async original => ({ ...await original<typeof import("../api/client")>(), api: { get: m.apiGet } }))

import { ApprovalDataProvider, useApprovalData } from "../context/ApprovalDataContext"
import { TicketDataProvider } from "../context/TicketDataContext"
import PublicCertificateVerify from "../screens/PublicCertificateVerify"
import AdminParticipants from "../screens/admin/AdminParticipants"
import Staff from "../screens/organizer/Staff"
import RoomManagement from "../screens/admin/RoomManagement"
import MyTickets from "../screens/student/MyTickets"
import QRScanner from "../screens/staff/QRScanner"
import EventDetail from "../screens/student/EventDetail"
import ApprovalWorkspace from "../screens/management/ApprovalWorkspace"
import EventsManage from "../screens/organizer/EventsManage"
import Participants from "../screens/organizer/Participants"
import { ManagementLayout } from "../screens/management/ManagementLayout"
import EventForm from "../screens/organizer/EventForm"

const noop = () => {}
function card(overrides = {}) {
  return { ma_su_kien: 900, ten_su_kien: "Independent consolidated event", id: "900", title: "Independent consolidated event",
    trang_thai: "COMPLETED", ma_don_vi_to_chuc: 9, ten_don_vi_host: "Audit Host", organizer: "Audit Host",
    thoi_gian_bat_dau: "2026-12-01T09:00:00+07:00", thoi_gian_ket_thuc: "2026-12-01T11:00:00+07:00",
    date: "2026-12-01", time: "09:00", endTime: "11:00", so_luong_toi_da: 10, so_ve_con_lai: 9,
    capacity: 10, registered: 1, co_so: "CoSo1", topic: "academic", dien_gia: "Audit Speaker", speaker: "Audit Speaker",
    ten_phong: "Audit room", da_chot_drl: false, khong_gioi_han_slot: false, ...overrides }
}
function participant() {
  return { ma_dang_ky: 9001, ho_ten: "Independent participant", mssv: "29919999", trang_thai: "DaCheckOut",
    ti_le_drl: 0.5, thoi_gian_dang_ky: "2026-11-30T09:00:00+07:00", nghi_van_gian_lan: false }
}
function wrap(node: React.ReactNode, path = "/") {
  return render(<MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>)
}
function LocationProbe() { const location = useLocation(); return <output data-testid="audit-location">{location.pathname}</output> }
async function adminSelection() {
  wrap(<AdminParticipants />)
  fireEvent.click(await screen.findByRole("button", { name: /Xem người tham gia/ }))
  await waitFor(() => expect(m.participants).toHaveBeenCalled())
}
beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  m.realApproval = m.realTickets = m.realLayout = false
  m.identity = { authenticated: true, role: "admin", logout: noop,
    user: { studentId: "29919999", name: "Audit actor", email: "audit@example.test", ma_tai_khoan: 19, faculty: "Hệ thống Thông tin" } }
  m.app = { events: [card()], tickets: [], attendanceRecords: [], surveyResponses: [], certificates: [], notifications: [],
    approvalCases: [], refreshReviewQueue: vi.fn().mockResolvedValue(undefined), getStudentWaitlistEntries: () => [],
    getUserActiveTicket: () => undefined, getEvent: () => undefined, getStudentPermissions: () => [],
    getEventPermissions: () => [], refreshTickets: vi.fn(), computeStatus: () => "closed", refetch: vi.fn(),
    getCheckedInCount: () => 0, getActiveParticipants: () => [],
  }
  m.cohostInvitations.mockResolvedValue({ success: true, data: [], meta: { total: 0 } })
  m.publicList.mockResolvedValue({ success: true, data: [card()] })
  m.organizerList.mockResolvedValue({ success: true, data: [card()], meta: { last_page: 1 } })
  m.queue.mockResolvedValue({ success: true, data: [] })
  m.detail.mockResolvedValue({ success: true, data: { ...card(), drl_lock_status: { can_lock: false, reason: "Audit locked" } } })
  m.publicDetail.mockResolvedValue({ success: true, data: card() })
  m.participants.mockResolvedValue({ success: true, data: [participant()], meta: { last_page: 1 } })
  m.summary.mockResolvedValue({ success: true, data: { ma_su_kien: 900, registered: 3, checked_in: 2, checked_out: 1, can_check_in: true, can_check_out: false } })
  m.staff.mockResolvedValue({ success: true, data: [] })
  m.myStaff.mockResolvedValue({ success: true, data: [card()] })
  m.mine.mockResolvedValue({ success: true, data: [] })
  m.roomList.mockResolvedValue({ success: true, data: [{ ma_phong: 999, ten_phong: "Audit room", suc_chua_toi_da: 100, co_so: "CoSo1", trang_thai: "KhaDung" }] })
  m.schedule.mockResolvedValue({ success: true, data: [] })
  m.apiGet.mockResolvedValue({ success: true, data: [] })
  m.analytics.mockResolvedValue({ success: true, data: { ma_su_kien: 900, tong_so_phan_hoi: 0,
    du_nguong_hien_thi: false, nguong_hien_thi: 5, phan_hoi_an_danh: [],
    han_feedback_thong_thuong: "2026-12-07T11:00:00+07:00", cua_so_feedback_thong_thuong_mo: false,
    so_truong_hop_an_han_cho_hoan_tat: 2, da_chot_drl: false } })
  m.certVerify.mockRejectedValue(new ApiError(404))
  m.exportDrl.mockRejectedValue(new ApiError(409, { error: "DRL_NOT_READY" }))
  m.createDraft.mockResolvedValue({ success: true, data: { ma_su_kien: 9002 } })
  m.submitDraft.mockRejectedValue(new ApiError(409, { error: "ROOM_CONFLICT", message: "Phòng đã được sử dụng",
    details: { su_kien_trung: { ten_su_kien: "Conflicting source event", thoi_gian_bat_dau: "2027-03-15T09:00:00+07:00" } } }))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

describe("CORE24 approved behavior regressions", () => {
  for (const status of [404, 500, "offline"]) {
    it(`R01: API failure never confirms a seeded certificate: ${status}`, async () => {
      m.realApproval = true
      m.identity.authenticated = false
      m.certVerify.mockRejectedValue(typeof status === "number" ? new ApiError(status) : new TypeError("offline"))
      wrap(<ApprovalDataProvider><PublicCertificateVerify onBack={noop} initialCode="CEH-2026-AI-7K9P2" /></ApprovalDataProvider>)
      await screen.findByText(status === 404 ? /Không tìm thấy mã chứng nhận/ : /Không thể kết nối đến máy chủ xác thực/)
      expect(screen.queryByText(/Chứng nhận hợp lệ/)).toBeNull()
      expect(screen.queryByText(/Mã mẫu thử nghiệm/)).toBeNull()
      expect(m.certVerify).toHaveBeenCalledWith("CEH-2026-AI-7K9P2")
    })
  }
  it("R12: real provider replaces approvals with successful empty API", async () => {
    m.organizerList.mockResolvedValue({ success: true, data: [], meta: { total: 0 } })
    function Cases() { const { approvalCases } = useApprovalData(); return <div>{approvalCases.map(c => <p key={c.id}>{c.id}</p>)}</div> }
    wrap(<ApprovalDataProvider><Cases /></ApprovalDataProvider>)
    await waitFor(() => expect(m.organizerList).toHaveBeenCalled())
    expect(screen.queryByText("HS-2026-009")).toBeNull()
  })
  for (const [status, raw, badge] of [["checked_in", "DaCheckIn", "Đã check-in"], ["checked_out", "DaCheckOut", "Đã check-out"]]) {
    it(`R08: ${raw} remains upcoming before COMPLETED and has its true badge`, async () => {
      m.app.tickets = [{ ...TICKETS[0], studentId: "29919999", status, trang_thai: raw,
        trang_thai_su_kien: "HAPPENING", eventTitle: "Active attendance event", checkinTime: "2026-12-05T08:40:00+07:00" }]
      wrap(<MyTickets onNavigate={noop} onSelectEvent={noop} />)
      expect(screen.getByText("Active attendance event")).toBeInTheDocument()
      expect(screen.getByText(badge)).toBeInTheDocument()
      fireEvent.click(screen.getByRole("button", { name: /Lịch sử tham dự/ }))
      expect(screen.queryByText("Active attendance event")).toBeNull()
    })
  }
  for (const count of [0, 1, 4, 5, 28]) {
    it(`R09/D02/D03: Admin reports true total ${count}, respecting privacy`, async () => {
      m.analytics.mockResolvedValue({ success: true, data: { tong_so_phan_hoi: count,
        du_nguong_hien_thi: count >= 5, nguong_hien_thi: 5,
        diem_noi_dung_tb: count >= 5 ? 4.2 : null, diem_dien_gia_tb: count >= 5 ? 3.8 : null,
        diem_to_chuc_tb: count >= 5 ? 4.6 : null, phan_hoi_an_danh: [], tong_so_gop_y: 0,
        han_feedback_thong_thuong: "2026-12-07T11:00:00+07:00", so_truong_hop_an_han_cho_hoan_tat: 2 } })
      await adminSelection()
      fireEvent.click(screen.getByRole("button", { name: /Khảo sát Feedback/ }))
      await screen.findByText(count === 0 ? /Chưa có bài khảo sát/ : count < 5 ? /Chưa đủ ngưỡng/ : /Không có góp ý bằng chữ/)
      expect(m.analytics).toHaveBeenCalledWith("900")
      expect(screen.queryByText("98% Sinh viên")).toBeNull()
      expect(screen.queryByText(/Nội dung thực chiến/)).toBeNull()
      if (count >= 5) expect(screen.getByText("4.2 / 5")).toBeInTheDocument()
      else expect(screen.queryByText("4.2 / 5")).toBeNull()
      expect(screen.getByText("Số phản hồi đã nhận").nextElementSibling).toHaveTextContent(String(count))
    })
  }
  it("R17/D06: Admin opens the event from query and reload context", async () => {
    wrap(<AdminParticipants />, "/admin/participants?eventId=900")
    await waitFor(() => expect(m.participants).toHaveBeenCalledWith("900", { page: 1, limit: 100 }))
    expect(m.detail).toHaveBeenCalledWith("900")
    expect(screen.queryByText("Chọn sự kiện để xem chi tiết người tham dự")).toBeNull()
  })
  it("R17/D06: invalid IDs never request or select a different event", async () => {
    wrap(<AdminParticipants />, "/admin/participants?eventId=abc900")
    await screen.findByRole("alert")
    expect(m.participants).not.toHaveBeenCalled()
    expect(m.detail).not.toHaveBeenCalled()
  })
  it("R18: export is disabled with its reason before completion", async () => {
    m.organizerList.mockResolvedValue({ success: true, data: [card({ trang_thai: "PUBLISHED" })] })
    m.detail.mockResolvedValue({ success: true, data: card({ trang_thai: "PUBLISHED" }) })
    await adminSelection()
    const button = screen.getByRole("button", { name: /Xuất Excel ĐRL/ })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(m.exportDrl).not.toHaveBeenCalled()
    expect(screen.getByText(/Chưa thể xuất ĐRL/)).toBeInTheDocument()
  })
  it("R19: validates the reason then commits through the API and refetches", async () => {
    m.manual.mockResolvedValue({ success: true, data: {} })
    await adminSelection()
    fireEvent.click(screen.getByRole("button", { name: "Can thiệp" }))
    const reason = screen.getByPlaceholderText(/Nhập căn cứ xử lý/)
    fireEvent.change(reason, { target: { value: "abcde" } })
    expect(screen.getByRole("button", { name: "Lưu can thiệp" })).toBeDisabled()
    expect(m.manual).not.toHaveBeenCalled()
    fireEvent.change(reason, { target: { value: "Đối soát minh chứng hợp lệ" } })
    fireEvent.click(screen.getByRole("button", { name: "Lưu can thiệp" }))
    await waitFor(() => expect(m.manual).toHaveBeenCalledWith({ ma_dang_ky: 9001,
      trang_thai_moi: "DaCheckOut", ti_le_drl_moi: 0.5, ly_do: "Đối soát minh chứng hợp lệ" }))
    await waitFor(() => expect(m.participants).toHaveBeenCalledTimes(2))
    expect(m.toast).toHaveBeenCalledWith(expect.stringContaining("Đã lưu điều chỉnh"), "success")
  })
  it("R19: failed commit preserves input and never reports success", async () => {
    m.manual.mockRejectedValue(new ApiError(409, { error: "DRL_LOCKED" }))
    await adminSelection()
    fireEvent.click(screen.getByRole("button", { name: "Can thiệp" }))
    fireEvent.change(screen.getByPlaceholderText(/Nhập căn cứ xử lý/), { target: { value: "Đối soát minh chứng hợp lệ" } })
    fireEvent.click(screen.getByRole("button", { name: "Lưu can thiệp" }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.any(String), "error"))
    expect(m.toast).not.toHaveBeenCalledWith(expect.any(String), "success")
    expect(screen.getByPlaceholderText(/Nhập căn cứ xử lý/)).toHaveValue("Đối soát minh chứng hợp lệ")
  })
  it("R13: Staff uses every HOST page and surfaces staff permission errors", async () => {
    m.publicList.mockResolvedValue({ success: true, data: [card({ ma_su_kien: 777 })] })
    m.organizerList.mockImplementation(({page}: any) => Promise.resolve({ success: true,
      data: [card({ ma_su_kien: page === 1 ? 900 : 901 })], meta: { last_page: 2 } }))
    m.staff.mockRejectedValue(new ApiError(403))
    wrap(<Staff onNavigate={noop} onLogout={noop} />)
    await screen.findByRole("alert")
    expect(m.publicList).not.toHaveBeenCalled()
    expect(m.organizerList).toHaveBeenCalledWith({ vai_tro_don_vi: "HOST", page: 2, limit: 100 })
    expect(m.staff).toHaveBeenCalledWith(900, { page: 1, limit: 100 })
  })
  it("R24: staff identity uses API name and MSSV with no invented contact/activity", async () => {
    m.staff.mockResolvedValue({ success: true, data: [{ id: 7, ma_su_kien: 900, ma_tai_khoan: 197,
      ho_ten: "Nguyễn Văn Thật", mssv: "29928009" }] })
    wrap(<Staff onNavigate={noop} onLogout={noop} />)
    await screen.findAllByText("Nguyễn Văn Thật")
    expect(screen.queryByText("staff197@gm.uit.edu.vn")).toBeNull()
    expect(screen.getAllByText("29928009").length).toBeGreaterThan(0)
    expect(screen.queryByText("Vừa xong")).toBeNull()
  })
  it("R22: Staff modal has named close, linked controls, Escape and focus return", async () => {
    wrap(<Staff onNavigate={noop} onLogout={noop} />)
    await waitFor(() => expect(m.staff).toHaveBeenCalled())
    const trigger = screen.getAllByRole("button", { name: /Thêm nhân viên/ })[0]
    trigger.focus()
    fireEvent.click(trigger)
    const modal = screen.getByRole("dialog", { name: "Thêm nhân viên" })
    expect(within(modal).getByRole("button", { name: "Đóng" })).toBeInTheDocument()
    expect(screen.getByLabelText(/MSSV Sinh viên được phân công/)).toBeInTheDocument()
    expect(document.body.style.overflow).toBe("hidden")
    fireEvent.keyDown(document, { key: "Escape" })
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
  it("R06: loading never confirms room availability", async () => {
    m.schedule.mockImplementation(() => new Promise(() => {}))
    wrap(<RoomManagement readOnly />)
    await screen.findByText("Đang tải lịch phòng...")
    expect(screen.queryByText(/Phòng hoàn toàn khả dụng/)).toBeNull()
    expect(screen.queryByText(/Không phát hiện trùng lịch/)).toBeNull()
  })
  it("R06: failed schedule request exposes source error and no availability result", async () => {
    m.schedule.mockRejectedValue(new ApiError(500, { message: "Audit schedule service unavailable" }))
    wrap(<RoomManagement readOnly />)
    await waitFor(() => expect(m.schedule).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByText("Đang tải lịch phòng...")).toBeNull())
    expect(screen.queryByText(/Phòng hoàn toàn khả dụng/)).toBeNull()
    expect(screen.getByRole("alert")).toHaveTextContent("Audit schedule service unavailable")
  })
  it("R14: server CANCELLED detail stays cancelled", async () => {
    m.detail.mockResolvedValue({ success: true, data: card({ trang_thai: "CANCELLED" }) })
    wrap(<ApprovalWorkspace role="student_affairs" selectedId="HS-900" onSelect={noop} onNavigate={noop} onLogout={noop} />)
    await waitFor(() => expect(m.detail).toHaveBeenCalledWith(900))
    await screen.findAllByText("Independent consolidated event")
    expect(screen.getByText("Đã hủy")).toBeInTheDocument()
  })
  it("R16: PUBLISHED lifecycle is distinguished from closed registration", async () => {
    m.organizerList.mockResolvedValue({ success: true, data: [card({ trang_thai: "PUBLISHED" })] })
    wrap(<EventsManage onNavigate={noop} onLogout={noop} />)
    await screen.findAllByText("Independent consolidated event")
    expect(screen.getAllByText("Đã công bố · Đã đóng đăng ký").length).toBeGreaterThan(0)
  })
  it("R10/D04: organizer uses API normal deadline and server-wide grace count", async () => {
    wrap(<Participants onNavigate={noop} onLogout={noop} />, "/organizer/participants?eventId=900")
    await waitFor(() => expect(m.participants).toHaveBeenCalled())
    fireEvent.click(screen.getByRole("button", { name: /Khảo sát/ }))
    await screen.findByText(/Chưa có bài khảo sát/)
    expect(m.analytics).toHaveBeenCalledWith("900")
    expect(screen.queryByText("17/10 · 11:30")).toBeNull()
    expect(screen.getByText(/Hạn khảo sát thông thường/)).toHaveTextContent("07/12/2026")
    expect(screen.getByText(/Trường hợp ân hạn còn cần hoàn tất/)).toHaveTextContent("2")
  })
  it("R07: organizer formats registration timestamp in Vietnam time", async () => {
    wrap(<Participants onNavigate={noop} onLogout={noop} />, "/organizer/participants?eventId=900")
    await screen.findAllByText("Independent participant")
    expect(screen.queryByText("2026-11-30T09:00:00+07:00")).toBeNull()
    expect(screen.getAllByText(/09:00.*30\/11\/2026|30\/11\/2026.*09:00/).length).toBeGreaterThan(0)
  })
  it("R15: scanner displays Vietnamese field-specific validation", async () => {
    m.scan.mockRejectedValue(new ApiError(422, { errors: { chuoi_qr_ve: ["Mã vé không đúng định dạng. Vui lòng quét lại mã QR trên vé."] } }))
    wrap(<QRScanner onLogout={noop} />)
    await waitFor(() => expect(m.myStaff).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByLabelText("Mã vé sinh viên")).toBeEnabled())
    fireEvent.change(screen.getByLabelText("Mã vé sinh viên"), { target: { value: "INVALID-TICKET-REVIEW" } })
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }))
    await screen.findAllByText(/Mã vé không đúng định dạng/)
  })
  it("R21: conflict preserves the draft/input, shows details and synchronizes URL", async () => {
    m.identity.role = "organizer"
    m.apiGet.mockImplementation((url: string) => Promise.resolve({ success: true, data: url.includes("topics") ? [{ ma_chuyen_de: 1, ten_chuyen_de: "Audit topic" }] : [] }))
    const view = wrap(<><EventForm onNavigate={noop} onLogout={noop} /><LocationProbe /></>, "/organizer/events/create")
    await screen.findByRole("option", { name: /Audit topic/ })
    const fill = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
    fill(/Tên sự kiện/, "Consolidated independent conflict")
    fill(/Chủ đề/, "1")
    fill(/Mô tả sự kiện/, "Independent conflict reproduction description")
    fill(/Ngày công bố/, "2027-03-10")
    fill(/Ngày tổ chức/, "2027-03-15")
    fill(/Giờ bắt đầu/, "09:00")
    fill(/Giờ kết thúc/, "11:00")
    fill(/Phòng \/ Hội trường/, "999")
    fill(/Số lượng tham gia tối đa/, "10")
    fireEvent.click(screen.getByRole("button", { name: "Gửi khoa duyệt" }))
    await waitFor(() => expect(m.submitDraft).toHaveBeenCalledWith(9002))
    expect(m.createDraft).toHaveBeenCalledTimes(1)
    expect(screen.getByDisplayValue("Consolidated independent conflict")).toBeInTheDocument()
    expect(screen.getByText(/Conflicting source event/)).toBeInTheDocument()
    expect(m.toast).toHaveBeenCalledWith("Phòng đã được sử dụng", "error")
    expect(view.container.textContent).toContain("Chỉnh sửa sự kiện")
    await waitFor(() => expect(screen.getByTestId("audit-location")).toHaveTextContent("/organizer/events/9002/edit"))
  })
  it("R23: completed guest page does not advertise registration", async () => {
    wrap(<EventDetail eventId="900" isGuest onBack={noop} onRegister={noop} onViewTicket={noop} />)
    await screen.findAllByText("Independent consolidated event")
    expect(screen.queryByText(/Còn 9 suất đăng ký/)).toBeNull()
    expect(screen.queryByText(/Nhấn để chuyển sang trang đăng nhập/)).toBeNull()
  })
  it("R04/D01: visible detail polls and applies changed server state within 20 seconds", async () => {
    m.identity.role = "student"
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-05T12:00:00+07:00"))
    m.publicDetail.mockResolvedValue({ success: true, data: card({ trang_thai: "PUBLISHED", thoi_gian_bat_dau: "2026-12-10T12:00:00+07:00", thoi_gian_ket_thuc: "2026-12-10T14:00:00+07:00" }) })
    wrap(<EventDetail eventId="900" onBack={noop} onRegister={noop} onViewTicket={noop} />)
    await act(async () => {})
    m.publicDetail.mockResolvedValue({ success: true, data: card({ trang_thai: "CANCELLED" }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(m.publicDetail).toHaveBeenCalledTimes(2)
    expect(screen.getByRole("button", { name: "Sự kiện đã bị hủy" })).toBeDisabled()
  })
  it("D01: hidden tabs pause polling, visibility/focus/online refresh without overlap", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-05T12:00:00+07:00"))
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
    m.publicDetail.mockResolvedValue({ success: true, data: card() })
    wrap(<EventDetail eventId="900" isGuest onBack={noop} onRegister={noop} onViewTicket={noop} />)
    await act(async () => {})
    expect(m.publicDetail).toHaveBeenCalledTimes(1)
    visibility.mockReturnValue("hidden")
    await act(async () => { await vi.advanceTimersByTimeAsync(45000) })
    expect(m.publicDetail).toHaveBeenCalledTimes(1)
    let complete: (value: unknown) => void = () => {}
    m.publicDetail.mockImplementation(() => new Promise(resolve => { complete = resolve }))
    visibility.mockReturnValue("visible")
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"))
      window.dispatchEvent(new Event("focus"))
      window.dispatchEvent(new Event("online"))
    })
    expect(m.publicDetail).toHaveBeenCalledTimes(2)
    await act(async () => { complete({ success: true, data: card() }) })
    visibility.mockRestore()
  })
  it("D01: five-second API latency publishes server changes by twenty seconds with two requests", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-05T12:00:00+07:00"))
    m.publicDetail.mockResolvedValueOnce({ success: true, data: card({ trang_thai: "PUBLISHED", thoi_gian_bat_dau: "2026-12-10T12:00:00+07:00", thoi_gian_ket_thuc: "2026-12-10T14:00:00+07:00" }) })
    m.publicDetail.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve({ success: true, data: card({ trang_thai: "CANCELLED" }) }), 5000)))
    wrap(<EventDetail eventId="900" isGuest onBack={noop} onRegister={noop} onViewTicket={noop} />)
    await act(async () => {})
    await act(async () => { await vi.advanceTimersByTimeAsync(19999) })
    expect(screen.queryByRole("button", { name: "Sự kiện đã bị hủy" })).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(screen.getByRole("button", { name: "Sự kiện đã bị hủy" })).toBeDisabled()
    expect(m.publicDetail).toHaveBeenCalledTimes(2)
  })
  it("D01: known cutoff closes at zero using synchronized server time, before polling", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-05T09:00:00+07:00"))
    m.identity.role = "student"
    m.publicDetail.mockResolvedValue({ success: true, server_time: "2026-12-05T12:00:00+07:00", data: card({ trang_thai: "PUBLISHED",
      thoi_gian_bat_dau: "2026-12-05T14:00:01+07:00", thoi_gian_ket_thuc: "2026-12-05T16:00:00+07:00",
      nut_bam_dieu_huong: { trang_thai_nut: "DANG_KY", thong_diep_nut: "Đăng ký tham gia ngay", cho_phep_bam: true } }) })
    wrap(<EventDetail eventId="900" onBack={noop} onRegister={noop} onViewTicket={noop} />)
    await act(async () => {})
    expect(screen.getByRole("button", { name: "Đăng ký tham gia ngay" })).toBeEnabled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(screen.getByRole("button", { name: "Đã đóng đăng ký" })).toBeDisabled()
    expect(m.publicDetail).toHaveBeenCalledTimes(1)
  })
  it("D01: obsolete event response never replaces the newly selected event", async () => {
    let oldResponse: (value: unknown) => void = () => {}
    m.publicDetail.mockImplementation((id: number) => id === 900 ? new Promise(resolve => { oldResponse = resolve }) : Promise.resolve({ success: true, data: card({ ma_su_kien: 901, ten_su_kien: "New event", title: "New event" }) }))
    const view = wrap(<EventDetail eventId="900" isGuest onBack={noop} onRegister={noop} onViewTicket={noop} />)
    view.rerender(<MemoryRouter><EventDetail eventId="901" isGuest onBack={noop} onRegister={noop} onViewTicket={noop} /></MemoryRouter>)
    await screen.findAllByText("New event")
    await act(async () => { oldResponse({ success: true, data: card() }) })
    expect(screen.queryByText("Independent consolidated event")).toBeNull()
    expect(screen.getAllByText("New event").length).toBeGreaterThan(0)
  })
  it("D01: failed precheck cannot open confirmation from local cached permissions", async () => {
    m.identity.role = "student"
    m.publicDetail.mockResolvedValue({ success: true, data: card({ trang_thai: "PUBLISHED", thoi_gian_bat_dau: "2027-03-15T09:00:00+07:00", thoi_gian_ket_thuc: "2027-03-15T11:00:00+07:00" }) })
    m.apiGet.mockRejectedValue(new ApiError(500))
    wrap(<EventDetail eventId="900" onBack={noop} onRegister={noop} onViewTicket={noop} />)
    fireEvent.click(await screen.findByRole("button", { name: "Đăng ký tham gia ngay" }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith("Chưa xác minh được điều kiện đăng ký. Vui lòng thử lại.", "error"))
    expect(screen.getByRole("button", { name: "Đăng ký tham gia ngay" })).toBeEnabled()
  })
  it("R04 control: clicking the stale CTA still checks the server and rejects closed registration", async () => {
    m.identity.role = "student"
    m.publicDetail.mockResolvedValue({ success: true, data: card({ trang_thai: "PUBLISHED", thoi_gian_bat_dau: "2027-03-15T09:00:00+07:00", thoi_gian_ket_thuc: "2027-03-15T11:00:00+07:00" }) })
    m.apiGet.mockResolvedValue({ success: true, data: { co_the_dat: false, ly_do_chan: "REGISTRATION_CLOSED" } })
    const onRegister = vi.fn()
    wrap(<EventDetail eventId="900" onBack={noop} onRegister={onRegister} onViewTicket={noop} />)
    fireEvent.click(await screen.findByRole("button", { name: "Đăng ký tham gia ngay" }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith("Đã đóng đăng ký cho sự kiện này.", "warning"))
    expect(m.apiGet).toHaveBeenCalledWith("/events/900/booking-check")
    expect(onRegister).not.toHaveBeenCalled()
  })
  it("R02/R05: scanner uses minimal event summary, not personal wallet or demo", async () => {
    m.realTickets = true
    m.identity.role = "student"
    wrap(<TicketDataProvider><QRScanner onLogout={noop} /></TicketDataProvider>)
    await waitFor(() => expect(m.summary).toHaveBeenCalledWith("900"))
    expect(screen.queryByRole("button", { name: /Vé SV:/ })).toBeNull()
    expect(screen.getByLabelText("Mã vé sinh viên")).toHaveAttribute("placeholder", "Quét hoặc dán mã QR trên vé")
    expect(m.participants).not.toHaveBeenCalled()
    expect(screen.getByText((_, el) => el?.tagName === "P" && !!el.textContent?.startsWith("Đã điểm danh:")))
      .toHaveTextContent(/2\s*\/\s*3.*Đã ra: 1/)
  })
  it("R11: cohost badge reflects pending invitations and refreshes after response", async () => {
    m.realLayout = true
    m.identity.role = "faculty_manager"

    m.cohostInvitations.mockResolvedValue({
      success: true,
      data: [],
      meta: { total: 3 },
    })

    wrap(
      <ManagementLayout
        role="faculty_manager"
        current="faculty-inbox"
        onNavigate={noop}
        onLogout={noop}
      >
        <p>Faculty audit</p>
      </ManagementLayout>
    )

    await waitFor(() => {
      const buttons = screen.getAllByRole("button", {
        name: /Lời mời đồng tổ chức/,
      })
      buttons.forEach(button =>
        expect(within(button).getByText("3")).toBeInTheDocument()
      )
    })

    expect(m.cohostInvitations).toHaveBeenCalledWith({
      trang_thai_xac_nhan: "CHO_XAC_NHAN",
      limit: 1,
    })

    m.cohostInvitations.mockResolvedValue({
      success: true,
      data: [],
      meta: { total: 0 },
    })

    await act(async () => {
      window.dispatchEvent(new Event("ceh:cohost-updated"))
    })

    await waitFor(() => {
      const buttons = screen.getAllByRole("button", {
        name: /Lời mời đồng tổ chức/,
      })
      buttons.forEach(button =>
        expect(within(button).queryByText("3")).toBeNull()
      )
    })
  })

  it("R11: faculty navigation exposes cohost invitations", () => {
    m.realLayout = true
    m.identity.role = "faculty_manager"
    wrap(<ManagementLayout role="faculty_manager" current="faculty-inbox" onNavigate={noop} onLogout={noop}><p>Faculty audit</p></ManagementLayout>)
    expect(screen.getAllByRole("button", { name: /Hồ sơ chờ thẩm định/ }).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Lời mời đồng tổ chức/).length).toBeGreaterThan(0)
  })
})

// The management detail lock flag must survive normalization.
import { mapContractEventToLiveEvent } from "../context/EventDataContext"
it("R19: normalization preserves the server DRL lock for Admin actions", () => {
  expect(mapContractEventToLiveEvent(card({ da_chot_drl: true }) as any).da_chot_drl).toBe(true)
  expect(mapContractEventToLiveEvent(card({ da_chot_drl: false }) as any).da_chot_drl).toBe(false)
})

it("R12: an old role response cannot repopulate a student queue", async () => {
  let finish: (value: any) => void = () => {}
  m.organizerList.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  function Cases() { const { approvalCases } = useApprovalData(); return <output>{approvalCases.map(c => c.title).join(",")}</output> }
  const view = wrap(<ApprovalDataProvider><Cases /></ApprovalDataProvider>)
  await waitFor(() => expect(m.organizerList).toHaveBeenCalled())
  m.identity = { ...m.identity, role: "student" }
  view.rerender(<MemoryRouter><ApprovalDataProvider><Cases /></ApprovalDataProvider></MemoryRouter>)
  await act(async () => { finish({ success: true, data: [card({ trang_thai: "PENDING_FACULTY" })] }) })
  expect(screen.queryByText("Independent consolidated event")).toBeNull()
})
for (const deadline of [null, "2026-12-05T12:00:01+07:00"]) {
  it(`D01: Offer deadline ${deadline} is closed at zero without another request`, async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-05T12:00:00+07:00")); m.identity.role = "student"
    m.publicDetail.mockResolvedValue({ success: true, server_time: "2026-12-05T12:00:00+07:00", data: card({ trang_thai: "PUBLISHED", thoi_gian_bat_dau: "2026-12-06T14:00:00+07:00", thoi_gian_ket_thuc: "2026-12-06T16:00:00+07:00", nut_bam_dieu_huong: { trang_thai_nut: "CO_OFFER_WAITLIST", thong_diep_nut: "Offer", cho_phep_bam: true, han_chot_offer: deadline } }) })
    wrap(<EventDetail eventId="900" onBack={noop} onRegister={noop} onViewTicket={noop} />)
    await act(async () => {}); await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(screen.getByRole("button", { name: "Suất chờ đã hết hạn, vui lòng tải lại trạng thái" })).toBeDisabled()
    expect(m.publicDetail).toHaveBeenCalledTimes(1)
  })
}

describe("CORE18 remediation source and scope regressions", () => {
  it("N06: legacy demo student IDs cannot bypass wallet ownership filtering", () => {
    m.app.tickets = [
      { ...TICKETS[0], id: "old-account", studentId: "22521001", eventTitle: "Other account ticket", trang_thai_su_kien: "COMPLETED" },
      { ...TICKETS[0], id: "current-account", studentId: m.identity.user.studentId, eventTitle: "My current ticket", trang_thai_su_kien: "COMPLETED" },
    ]
    wrap(<MyTickets initialTab="history" onNavigate={noop} onSelectEvent={noop} />)
    expect(screen.getByText("My current ticket")).toBeInTheDocument()
    expect(screen.queryByText("Other account ticket")).toBeNull()
  })
  it("N01: missing room location/equipment stays unknown and floor zero is preserved", async () => {
    m.roomList.mockResolvedValue({ data: [{ ma_phong: 999, ten_phong: "Source room", suc_chua_toi_da: 0, co_so: "CoSo1", trang_thiet_bi: {}, trang_thai: "KhaDung", vi_tri_tang: 0 }] })
    wrap(<RoomManagement readOnly />)
    await screen.findByRole("heading", { name: "Source room" })
    expect(screen.queryByText(/Tòa A/)).toBeNull()
    expect(screen.getByText(/Tầng 0/)).toBeInTheDocument()
    expect(screen.getByText(/Chưa có thiết bị được xác nhận/)).toBeInTheDocument()
    expect(screen.getAllByText(/0 chỗ/).length).toBeGreaterThan(0)
  })
  for (const failure of [new ApiError(500, { message: "Room source unavailable" }), new TypeError("offline"), new DOMException("timeout", "AbortError")]) {
    it("N02: room list failure " + failure.name + " is durable and retry recovers without cached rooms", async () => {
      localStorage.setItem("ceh_demo_admin_rooms", JSON.stringify([{ ma_phong: 1, ten_phong: "Old cached room" }]))
      m.roomList.mockRejectedValueOnce(failure)
      wrap(<RoomManagement readOnly />)
      await screen.findByRole("alert")
      expect(screen.queryByText("Old cached room")).toBeNull()
      expect(screen.queryByText("Khả dụng", { exact: true })).toBeNull()
      expect(m.schedule).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole("button", { name: "Thử lại" }))
      await screen.findByRole("heading", { name: "Audit room" })
      await waitFor(() => expect(m.schedule).toHaveBeenCalledTimes(1))
    })
  }
  it("N02: successful empty list is empty, without an availability panel", async () => {
    m.roomList.mockResolvedValue({ data: [] })
    wrap(<RoomManagement readOnly />)
    await screen.findByText("Chưa có phòng trong danh mục.")
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.queryByText("Khả dụng", { exact: true })).toBeNull()
  })
  it("N04: loads all catalog pages and filters duplicate names by ID, including cohost", async () => {
    m.apiGet.mockImplementation((_path: string, options: any) => Promise.resolve({ data: [{ ma_don_vi_to_chuc: options.query.page === 1 ? 39 : 40, ten_don_vi: "Đơn vị trùng tên" }], meta: { last_page: 2 } }))
    m.organizerList.mockResolvedValue({ data: [card({ ma_don_vi_to_chuc: 39 }), card({ ma_su_kien: 901, ma_don_vi_to_chuc: 40, ten_su_kien: "Other host", danh_sach_ma_dong_to_chuc: [39] })] })
    wrap(<AdminParticipants />)
    await screen.findByRole("option", { name: "Đơn vị trùng tên · #40" })
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "40" } })
    await waitFor(() => expect(screen.getAllByRole("button", { name: /Xem người tham gia/ })).toHaveLength(1))
    expect(screen.getByText("Other host")).toBeInTheDocument()
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "39" } })
    expect(screen.getAllByRole("button", { name: /Xem người tham gia/ })).toHaveLength(2)
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "all" } })
    expect(screen.getAllByRole("button", { name: /Xem người tham gia/ })).toHaveLength(2)
  })
  for (const facultyId of [38, 99]) {
    it("N08: arbitrary/duplicate names cannot change faculty scope " + facultyId, async () => {
      m.identity.role = "faculty_manager"
      m.identity.user.ma_don_vi_to_chuc = facultyId
      m.identity.user.faculty = "Khoa tên tùy biến"
      m.detail.mockResolvedValue({ data: { ...card({ trang_thai: "PENDING_FACULTY", ma_khoa_quan_ly: 38 }), don_vi_host: { ma_don_vi_to_chuc: 39, ten_don_vi: "Host tên tùy biến" } } })
      wrap(<ApprovalWorkspace role="faculty_manager" selectedId="HS-900" onSelect={noop} onNavigate={noop} onLogout={noop} />)
      if (facultyId === 38) await screen.findByRole("button", { name: "Duyệt & chuyển CTSV" })
      else await screen.findByText("Bạn không có quyền duyệt hồ sơ này")
    })
  }
})
