import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MemoryRouter } from "react-router"
import { ApiError } from "../api/errors"

const mocks = vi.hoisted(() => ({
  role: "admin" as "admin" | "faculty_manager" | "student_affairs" | "organizer" | "student",
  liveEvents: [] as any[],
  adminMacro: vi.fn(),
  users: vi.fn(),
  orgs: vi.fn(),
  topics: vi.fn(),
  organizerList: vi.fn(),
  publicList: vi.fn(),
  publicTopics: vi.fn(),
  publicOrgs: vi.fn(),
  drlRecords: vi.fn(),
  cohostInvitations: vi.fn(),
  toast: vi.fn(),
}))

vi.mock("../api/config", async (original) => {
  const real = await original<typeof import("../api/config")>()
  return { ...real, isApiMode: () => true }
})

const emptyArray: never[] = []

vi.mock("../context/UserContext", () => ({
  useUser: () => ({
    role: mocks.role,
    user: {
      ho_ten: "QA User",
      email: "qa@uit.edu.vn",
      studentId: "22520001",
      ma_don_vi_to_chuc: 1,
      don_vi: { ten_don_vi: "Khoa HTTT" },
    },
  }),
}))

vi.mock("../context/AppContext", async (original) => {
  const real = await original<typeof import("../context/AppContext")>()
  return {
    ...real,
    useApp: () => ({
      events: mocks.liveEvents,
      tickets: emptyArray,
      certificates: emptyArray,
      attendanceRecords: emptyArray,
      notifications: emptyArray,
      approvalCases: emptyArray,
      getStudentWaitlistEntries: () => emptyArray,
      getUserActiveTicket: () => undefined,
      computeStatus: () => "full",
    }),
  }
})

vi.mock("../components/Toast", () => ({
  useToast: () => ({ showToast: mocks.toast }),
}))

vi.mock("../screens/admin/AdminLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock("../screens/organizer/OrgLayout", () => ({
  OrgLayout: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="org-layout">{children}</div>
  ),
}))

vi.mock("../components/BiAssistantDrawer", () => ({
  BiAssistantDrawer: () => null,
}))

vi.mock("../api/services/reports.service", () => ({
  reportsService: {
    adminMacro: mocks.adminMacro,
    organizerAnalytics: vi.fn().mockResolvedValue({ success: true, data: null }),
  },
}))

vi.mock("../api/services/admin.service", () => ({
  adminService: {
    users: mocks.users,
    organizations: mocks.orgs,
    topics: mocks.topics,
    noShowViolations: vi.fn().mockResolvedValue({ success: true, data: [] }),
  },
}))

vi.mock("../api/services/events.service", () => ({
  eventsService: {
    organizerList: mocks.organizerList,
    organizerDetail: vi.fn().mockResolvedValue({ success: true, data: { da_chot_drl: false } }),
    listPublic: mocks.publicList,
    getEvents: mocks.publicList,
    getCohostInvitations: mocks.cohostInvitations,
  },
}))

vi.mock("../api/services/organizations.service", () => ({
  organizationsService: {
    topics: mocks.publicTopics,
    publicList: mocks.publicOrgs,
  },
}))

vi.mock("../api/services/drl.service", () => ({
  drlService: {
    list: mocks.drlRecords,
    records: mocks.drlRecords,
    export: vi.fn(),
    lock: vi.fn(),
    unlock: vi.fn(),
  },
}))

vi.mock("../api/services/attendance.service", () => ({
  attendanceService: {
    staff: vi.fn().mockResolvedValue({ success: true, data: [] }),
    participants: vi.fn().mockResolvedValue({ success: true, data: [] }),
  },
}))

vi.mock("../api/services/feedback.service", () => ({
  feedbackService: {
    adminList: vi.fn().mockResolvedValue({ success: true, data: [] }),
  },
}))

vi.mock("../api/services/certificates.service", () => ({
  certificatesService: {
    adminList: vi.fn().mockResolvedValue({ success: true, data: [] }),
  },
}))

import AdminPortal from "../screens/admin/AdminPortal"
import Staff from "../screens/organizer/Staff"
import Results from "../screens/management/AffairsOperations"
import EventList from "../screens/student/EventList"
import { ManagementLayout } from "../screens/management/ManagementLayout"

beforeEach(() => {
  vi.clearAllMocks()
  mocks.role = "admin"
  mocks.liveEvents = [
    {
      id: "961",
      ma_su_kien: 961,
      title: "Live Event 1",
      ten_su_kien: "Live Event 1",
      trang_thai: "PUBLISHED",
      don_vi_host: { ma_don_vi: 1, ten_don_vi: "Khoa HTTT" },
      ten_don_vi_host: "Khoa HTTT",
      capacity: 100,
      registered: 10,
      dieu_khoan_drl: "Dieu3",
      diem_drl_du_kien: 5,
      date: "2026-12-10",
      time: "08:30",
      endTime: "11:30",
    },
    {
      id: "962",
      ma_su_kien: 962,
      title: "Live Event 2",
      ten_su_kien: "Live Event 2",
      trang_thai: "PUBLISHED",
      don_vi_host: { ma_don_vi: 1, ten_don_vi: "Khoa HTTT" },
      ten_don_vi_host: "Khoa HTTT",
      capacity: 100,
      registered: 10,
      dieu_khoan_drl: "Dieu3",
      diem_drl_du_kien: 5,
      date: "2026-12-12",
      time: "14:00",
      endTime: "17:00",
    },
    {
      id: "963",
      ma_su_kien: 963,
      title: "Live Event 3",
      ten_su_kien: "Live Event 3",
      trang_thai: "PUBLISHED",
      don_vi_host: { ma_don_vi: 2, ten_don_vi: "CLB WebDev UIT" },
      ten_don_vi_host: "CLB WebDev UIT",
      capacity: 100,
      registered: 100,
      dieu_khoan_drl: "Dieu4",
      diem_drl_du_kien: 4,
      date: "2026-12-14",
      time: "09:00",
      endTime: "11:30",
    },
  ]
  mocks.adminMacro.mockRejectedValue(
    new ApiError(401, { error: "UNAUTHENTICATED", message: "Phiên làm việc không hợp lệ" }),
  )
  mocks.users.mockResolvedValue({ data: [] })
  mocks.orgs.mockResolvedValue({ data: [] })
  mocks.topics.mockResolvedValue({ data: [] })
  mocks.organizerList.mockResolvedValue({ success: true, data: [], meta: { last_page: 1 } })
  mocks.publicList.mockResolvedValue({
    success: true,
    data: [
      {
        ma_su_kien: 963,
        ten_su_kien: "Sự kiện hết vé",
        trang_thai: "PUBLISHED",
        ten_don_vi_host: "Phòng CTSV",
        ten_phong: "Hội trường A",
        co_so: "CoSo1",
        thoi_gian_bat_dau: "2026-12-14T09:00:00+07:00",
        thoi_gian_ket_thuc: "2026-12-14T11:30:00+07:00",
        so_luong_toi_da: 100,
        so_ve_con_lai: 0,
        khong_gioi_han_slot: false,
        dieu_khoan_drl: "Dieu4",
        diem_drl_du_kien: 4,
      },
    ],
    meta: { tong_so_ban_ghi: 1, trang_hien_tai: 1, tong_so_trang: 1 },
  })
  mocks.publicTopics.mockResolvedValue({ success: true, data: [] })
  mocks.publicOrgs.mockResolvedValue({ success: true, data: [] })
  mocks.drlRecords.mockResolvedValue({ success: true, data: [] })
  mocks.cohostInvitations.mockResolvedValue({ success: true, data: [], meta: { total: 0 } })
})

afterEach(() => {
  cleanup()
})

describe("UI/UX QA regression fixes", () => {
  it("AdminPortal dashboard never shows fake 48/3850 fallback and renders proportional unit bars", async () => {
    const { container } = render(
      <MemoryRouter>
        <AdminPortal section="dashboard" />
      </MemoryRouter>,
    )

    await waitFor(() => expect(mocks.adminMacro).toHaveBeenCalled())
    expect(screen.queryByText("48")).toBeNull()
    expect(screen.queryByText("3850")).toBeNull()
    expect(screen.getByText("Phiên làm việc không hợp lệ")).toBeInTheDocument()

    // Live events grouped: Khoa HTTT (2 -> 100%), CLB WebDev UIT (1 -> 50%)
    const bars = Array.from(container.querySelectorAll("div.bg-indigo.rounded-full"))
      .map((el) => (el as HTMLElement).style.width)
    expect(bars).toEqual(["100%", "50%"])
  })

  it("Staff disables all Add Staff buttons when no events are available", async () => {
    mocks.role = "faculty_manager"
    render(
      <MemoryRouter>
        <Staff onNavigate={vi.fn()} onLogout={vi.fn()} />
      </MemoryRouter>,
    )

    await waitFor(() => expect(mocks.organizerList).toHaveBeenCalled())
    const addButtons = screen.getAllByRole("button", { name: /Thêm nhân viên/ })
    expect(addButtons.length).toBeGreaterThanOrEqual(2)
    addButtons.forEach((btn) => expect(btn).toBeDisabled())
  })

  it("AffairsOperations Results humanizes event statuses in dropdown", async () => {
    render(
      <MemoryRouter>
        <Results mode="results" onNavigate={vi.fn()} onLogout={vi.fn()} />
      </MemoryRouter>,
    )

    await waitFor(() => expect(mocks.drlRecords).toHaveBeenCalled())
    expect(screen.getByText(/Live Event 1 \(Đang mở đăng ký\)/)).toBeInTheDocument()
    expect(screen.queryByText(/\(PUBLISHED\)/)).toBeNull()
  })

  it("EventList uses Nhóm 3/4 and Danh sách chờ instead of Điều 3/4 or FIFO", async () => {
    render(
      <MemoryRouter>
        <EventList
          isGuest
          onNavigate={vi.fn()}
          onSelectEvent={vi.fn()}
          onOpenLogin={vi.fn()}
          onOpenRegister={vi.fn()}
        />
      </MemoryRouter>,
    )

    await screen.findByText("Sự kiện hết vé")
    expect(screen.queryByText(/FIFO/)).toBeNull()
    expect(screen.queryByText(/Điều 3|Điều 4/)).toBeNull()
    expect(screen.getByText(/Hết vé · Đăng ký danh sách chờ/)).toBeInTheDocument()
    expect(screen.getByText(/\+4 ĐRL · Nhóm 4/)).toBeInTheDocument()
  })

  it("ManagementLayout does not violate Rules of Hooks when role changes", () => {
    mocks.role = "faculty_manager"
    const { rerender } = render(
      <MemoryRouter>
        <ManagementLayout
          role="faculty_manager"
          current="faculty-inbox"
          onNavigate={vi.fn()}
          onLogout={vi.fn()}
        >
          <span>Content</span>
        </ManagementLayout>
      </MemoryRouter>,
    )
    expect(screen.getByTestId("org-layout")).toBeInTheDocument()

    mocks.role = "student_affairs"
    rerender(
      <MemoryRouter>
        <ManagementLayout
          role="student_affairs"
          current="affairs-inbox"
          onNavigate={vi.fn()}
          onLogout={vi.fn()}
        >
          <span>Content</span>
        </ManagementLayout>
      </MemoryRouter>,
    )
    expect(screen.getByText("Content")).toBeInTheDocument()
  })
})
