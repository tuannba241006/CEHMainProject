import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MemoryRouter, useNavigate } from "react-router"

const io = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn(), publicDetail: vi.fn(), participants: vi.fn(), override: vi.fn(), toast: vi.fn() }))
vi.mock("../api/services/events.service", () => ({ eventsService: { organizerList: io.list, organizerDetail: io.detail, publicDetail: io.publicDetail } }))
vi.mock("../api/services/attendance.service", () => ({ attendanceService: { participants: io.participants, manualOverride: io.override } }))
vi.mock("../api/services/admin.service", () => ({ adminService: { organizations: () => Promise.resolve({ data: [] }) } }))
vi.mock("../components/Toast", () => ({ useToast: () => ({ showToast: io.toast }) }))
vi.mock("../context/UserContext", () => ({ useUser: () => ({ role: "student", user: { studentId: "29949001" } }) }))
vi.mock("../context/AppContext", async original => ({
  ...await original<typeof import("../context/AppContext")>(),
  useApp: () => ({ getEvent: () => undefined, getUserActiveTicket: () => undefined,
    getStudentWaitlistEntries: () => [], registerEvent: vi.fn(), joinWaitlist: vi.fn(),
    claimWaitlistOffer: vi.fn(), declineWaitlistOffer: vi.fn() }),
}))

import AdminParticipants from "../screens/admin/AdminParticipants"
import EventDetail from "../screens/student/EventDetail"

function event(id: number) {
  return { ma_su_kien: id, ten_su_kien: `Independent event ${id === 900 ? "A" : "B"}`,
    trang_thai: "COMPLETED", ma_don_vi_to_chuc: 9, ten_don_vi_host: "Audit Host", ma_chuyen_de: 1,
    thoi_gian_bat_dau: "2026-12-01T09:00:00+07:00", thoi_gian_ket_thuc: "2026-12-01T11:00:00+07:00",
    so_luong_toi_da: 10, so_ve_con_lai: 9, khong_gioi_han_slot: false, da_chot_drl: false,
    ten_phong: "Audit room", co_so: "CoSo1", dieu_khoan_drl: "Dieu3", diem_drl_du_kien: 5 }
}
function student(id: string) {
  return { ma_dang_ky: id === "900" ? 9001 : 9011, ho_ten: id === "900" ? "Student A" : "Student B",
    mssv: id === "900" ? "29949001" : "29949002", trang_thai: "DaCheckOut", ti_le_drl: 0.5,
    thoi_gian_dang_ky: "2026-11-30T09:00:00+07:00", da_feedback: true, du_dieu_kien_drl: true }
}
function SwitchEvent() {
  const navigate = useNavigate()
  return <><button onClick={() => navigate("/admin/participants?eventId=901")}>Simulate browser navigation to B</button><button onClick={() => navigate("/admin/participants?eventId=900")}>Return to A</button></>
}
let rejectPending: (reason: unknown) => void
beforeEach(() => {
  vi.clearAllMocks()
  io.list.mockResolvedValue({ success: true, data: [event(900), event(901)], meta: { last_page: 1 } })
  io.detail.mockImplementation((id: string) => Promise.resolve({ success: true, data: event(Number(id)) }))
  io.participants.mockImplementation((id: string) => Promise.resolve({ success: true, data: [student(String(id))], meta: { last_page: 1 } }))
})
afterEach(() => { cleanup(); vi.useRealTimers() })

describe("Independent CORE24 verification: pending mutation and event navigation", () => {
  async function pendingOverride() {
    let complete!: (value: unknown) => void
    io.override.mockImplementation(() => new Promise((resolve, reject) => { complete = resolve; rejectPending = reject }))
    render(<MemoryRouter initialEntries={["/admin/participants?eventId=900"]}><SwitchEvent /><AdminParticipants /></MemoryRouter>)
    await screen.findByText("Student A", { exact: true })
    fireEvent.click(screen.getByRole("button", { name: "Can thiệp" }))
    fireEvent.change(screen.getByPlaceholderText(/Nhập căn cứ xử lý/), { target: { value: "Independent review valid reason for adjustment" } })
    fireEvent.click(screen.getByRole("button", { name: "Lưu can thiệp" }))
    await waitFor(() => expect(io.override).toHaveBeenCalledTimes(1))
    return complete
  }
  it("keeps B participants after A override response arrives following navigation", async () => {
    const complete = await pendingOverride()
    fireEvent.click(screen.getByRole("button", { name: "Simulate browser navigation to B" }))
    await screen.findByText("Student B", { exact: true })
    expect(screen.queryByText("Student A", { exact: true })).toBeNull()
    await act(async () => { complete({ success: true, data: {} }) })
    expect(screen.getByText("Independent event B", { exact: true })).toBeInTheDocument()
    expect(screen.getByText("Student B", { exact: true })).toBeInTheDocument()
    expect(screen.queryByText("Student A", { exact: true })).toBeNull()
  })
  it("control: staying on A refetches A after a successful override", async () => {
    const complete = await pendingOverride()
    await act(async () => { complete({ success: true, data: {} }) })
    await waitFor(() => expect(io.participants.mock.calls.filter(([id]) => id === "900").length).toBeGreaterThan(1))
    expect(screen.getByText("Student A", { exact: true })).toBeInTheDocument()
    expect(screen.queryByText("Student B", { exact: true })).toBeNull()
  })
  it("ignores delayed A failure while B's modal is open", async () => {
    await pendingOverride()
    fireEvent.click(screen.getByRole("button", { name: "Simulate browser navigation to B" }))
    await screen.findByText("Student B", { exact: true })
    fireEvent.click(screen.getByRole("button", { name: "Can thiệp" }))
    fireEvent.change(screen.getByPlaceholderText(/Nhập căn cứ xử lý/), { target: { value: "B current reason" } })
    io.toast.mockClear()
    await act(async () => { rejectPending(new Error("Delayed A failure")) })
    expect(io.toast).not.toHaveBeenCalled()
    expect(screen.getByPlaceholderText(/Nhập căn cứ xử lý/)).toHaveValue("B current reason")
    expect(screen.getAllByText("Student B", { exact: true }).length).toBeGreaterThan(0)
  })
  it("A to B to A starts a new context and keeps the new modal", async () => {
    const complete = await pendingOverride()
    fireEvent.click(screen.getByRole("button", { name: "Simulate browser navigation to B" }))
    await screen.findByText("Student B", { exact: true })
    fireEvent.click(screen.getByRole("button", { name: "Return to A" }))
    await screen.findByText("Student A", { exact: true })
    fireEvent.click(screen.getByRole("button", { name: "Can thiệp" }))
    await act(async () => { complete({ success: true, data: {} }) })
    expect(screen.getByRole("button", { name: "Lưu can thiệp" })).toBeInTheDocument()
  })
  it("does not toast or refetch after unmount", async () => {
    const complete = await pendingOverride()
    cleanup()
    io.toast.mockClear()
    const calls = io.participants.mock.calls.length
    await act(async () => { complete({ success: true, data: {} }) })
    expect(io.toast).not.toHaveBeenCalled()
    expect(io.participants).toHaveBeenCalledTimes(calls)
  })
})

describe("Independent CORE24 verification: server time and event status label", () => {
  for (const skewHours of [0, 6]) {
    it(`uses server state for the status badge when the client clock is ${skewHours}h ahead`, async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(`2026-12-05T${String(12 + skewHours).padStart(2, "0")}:00:00+07:00`))
      io.publicDetail.mockResolvedValue({ success: true, server_time: "2026-12-05T12:00:00+07:00",
        data: { ...event(900), trang_thai: "PUBLISHED", thoi_gian_bat_dau: "2026-12-05T16:00:00+07:00",
          thoi_gian_ket_thuc: "2026-12-05T17:00:00+07:00",
          nut_bam_dieu_huong: { trang_thai_nut: "DANG_KY", thong_diep_nut: "Đăng ký tham gia ngay", cho_phep_bam: true } } })
      render(<MemoryRouter><EventDetail eventId="900" onBack={() => {}} onRegister={() => {}} onViewTicket={() => {}} /></MemoryRouter>)
      await act(async () => {})
      expect(screen.getByRole("button", { name: "Đăng ký tham gia ngay" })).toBeEnabled()
      expect(screen.queryByText("Đã kết thúc", { exact: true })).toBeNull()
    })
  }
})
