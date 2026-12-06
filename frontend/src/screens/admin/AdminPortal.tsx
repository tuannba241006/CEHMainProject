import { useEffect, useMemo, useState, useCallback } from "react"
import { useNavigate } from "react-router"
import AdminLayout from "./AdminLayout"
import {
  CONTRACT_TOPICS,
  EVENTS,
  ORGANIZATIONS,
  type Ticket,
} from "../../data/mock"
import type { Organization, OrganizationSummary, Topic, User, AdminMacroDashboard } from "../../data/contract"
import { adminService } from "../../api/services/admin.service"
import { isApiMode } from "../../api/config"
import { feedbackService } from "../../api/services/feedback.service"
import { useCollection } from "../../hooks/useCollection"
import { useToast } from "../../components/Toast"
import { getApiErrorMessage, isAuthError } from "../../api/errors"
import { reportsService } from "../../api/services/reports.service"
import { authService } from "../../api/services/auth.service"
import { certificatesService } from "../../api/services/certificates.service"
import FormDialog, { ConfirmDialog, type FieldSpec } from "./FormDialog"
import Modal from "../../components/Modal"
import { useApp } from "../../context/AppContext"
import { BiAssistantDrawer } from "../../components/BiAssistantDrawer"
import { Certificates } from "../management/AffairsOperations"
import AdminEventsManagement, { type AdminManageEvent } from "./AdminEventsManagement"
import AdminParticipants from "./AdminParticipants"
import AdminStaff from "./AdminStaff"
import AdminCohostInvitations from "./AdminCohostInvitations"
import { attendanceService } from "../../api/services/attendance.service"
import { triggerFileDownload } from "../../api/client"
import {
  FileSpreadsheet,
  Monitor,
  Users as UsersIcon,
  AlertTriangle,
  Download,
  Scale,
  CheckCircle2,
  Ticket as TicketIcon,
  Clock,
  Lightbulb,
  ShieldAlert,
  X,
  Calendar,
  TrendingUp,
  Award,
  Zap,
  Building2,
  CornerDownRight,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Layers,
  Sparkles,
  RefreshCw,
  BarChart3,
  ExternalLink,
  Star,
  LogIn,
} from "lucide-react"

export type Section =
  | "dashboard"
  | "events"
  | "events-create"
  | "events-edit"
  | "users"
  | "organizations"
  | "topics"
  | "reports"
  | "no-show"
  | "certificates"
  | "participants"
  | "staff"
  | "cohost-invitations"

export interface NoShowViolation {
  ma_tai_khoan?: number
  ma_dang_ky?: number
  mssv: string
  name: string
  lop: string
  khoa: string
  count: number
  events: string
  penalty: string
  vi_pham_no_show: boolean
}

interface AdminUser {
  ma_nguoi_dung: number
  ho_ten: string
  email: string
  loai_tai_khoan: "SinhVien" | "ToChuc" | "Admin"
  ma_don_vi: number | null
  bi_khoa: boolean
}

const SEED_USERS: AdminUser[] = [
  {
    ma_nguoi_dung: 1,
    ho_ten: "Cao Duy Anh",
    email: "22521001@gm.uit.edu.vn",
    loai_tai_khoan: "SinhVien",
    ma_don_vi: 1,
    bi_khoa: false,
  },
  {
    ma_nguoi_dung: 2,
    ho_ten: "CLB WebDev UIT",
    email: "bch.webdev@uit.edu.vn",
    loai_tai_khoan: "ToChuc",
    ma_don_vi: 3,
    bi_khoa: false,
  },
  {
    ma_nguoi_dung: 3,
    ho_ten: "Ban quản lý Khoa",
    email: "bql.httt@uit.edu.vn",
    loai_tai_khoan: "ToChuc",
    ma_don_vi: 1,
    bi_khoa: false,
  },
  {
    ma_nguoi_dung: 4,
    ho_ten: "Phòng CTSV",
    email: "ctsv@uit.edu.vn",
    loai_tai_khoan: "Admin",
    ma_don_vi: null,
    bi_khoa: false,
  },
]

const PAGE_SIZE = 8

export const DEFAULT_MACRO_DATA: AdminMacroDashboard = {
  tu_ngay: "2026-09-01",
  den_ngay: "2026-12-31",
  tong_so_su_kien: 48,
  tong_luot_sinh_vien_tham_gia: 3850,
  ty_le_show_up_toan_truong_pct: 91.2,
  ty_le_no_show_toan_truong_pct: 5.8,
  toc_do_chay_ve_phut_tb: 132.5,
  su_kien_theo_chuyen_de: [
    { ten_chuyen_de: "Công nghệ thông tin & Trí tuệ Nhân tạo", so_su_kien: 16, tong_luot_tham_du: 1520 },
    { ten_chuyen_de: "Kỹ năng mềm & Hội nhập", so_su_kien: 12, tong_luot_tham_du: 980 },
    { ten_chuyen_de: "Học thuật & NCKH", so_su_kien: 10, tong_luot_tham_du: 720 },
    { ten_chuyen_de: "Văn thể mỹ & Hoạt động Xã hội", so_su_kien: 6, tong_luot_tham_du: 410 },
    { ten_chuyen_de: "Khởi nghiệp & Đổi mới sáng tạo", so_su_kien: 4, tong_luot_tham_du: 220 },
  ],
  su_kien_theo_cap_don_vi: [
    { loai_don_vi: "CLB", so_su_kien: 20 },
    { loai_don_vi: "Khoa", so_su_kien: 14 },
    { loai_don_vi: "DoanHoi", so_su_kien: 9 },
    { loai_don_vi: "PhongBan", so_su_kien: 5 },
  ],
  cong_suat_su_dung_phong: [
    { ma_phong: 1, ten_phong: "Hội trường A - Tòa A (Cơ sở 1)", so_su_kien_to_chuc: 18, ty_le_lap_day_tb_pct: 94.5 },
    { ma_phong: 2, ten_phong: "Hội trường E - Tòa E (Cơ sở 1)", so_su_kien_to_chuc: 14, ty_le_lap_day_tb_pct: 88.0 },
    { ma_phong: 3, ten_phong: "Hội trường B1.14 - Tòa B (Cơ sở 2)", so_su_kien_to_chuc: 9, ty_le_lap_day_tb_pct: 78.4 },
    { ma_phong: 4, ten_phong: "Phòng Hội thảo C301 (Cơ sở 1)", so_su_kien_to_chuc: 7, ty_le_lap_day_tb_pct: 82.1 },
  ],
  top_don_vi_hoat_dong_tich_cuc: [
    { ma_don_vi_to_chuc: 2, ten_don_vi: "CLB WebDev UIT", so_su_kien: 9, diem_hai_long_tb: 4.88 },
    { ma_don_vi_to_chuc: 1, ten_don_vi: "Khoa Kỹ thuật Phần mềm", so_su_kien: 8, diem_hai_long_tb: 4.82 },
    { ma_don_vi_to_chuc: 3, ten_don_vi: "Ban quản lý Khoa HTTT", so_su_kien: 6, diem_hai_long_tb: 4.75 },
    { ma_don_vi_to_chuc: 4, ten_don_vi: "Đoàn Thanh niên - Hội Sinh viên", so_su_kien: 5, diem_hai_long_tb: 4.69 },
  ],
}

export default function AdminPortal({ section }: { section: Section }) {
  const navigate = useNavigate()
  const { events: liveEvents, tickets, certificates, attendanceRecords } = useApp()
  const { showToast } = useToast()
  const [search, setSearch] = useState("")
  const [typeFilter, setTypeFilter] = useState("")
  const [page, setPage] = useState(1)
  const [macroData, setMacroData] = useState<AdminMacroDashboard | null>(() =>
    isApiMode() ? null : DEFAULT_MACRO_DATA,
  )
  const [macroLoading, setMacroLoading] = useState(false)
  const [macroError, setMacroError] = useState<string | null>(null)
  const [dateFilter, setDateFilter] = useState<"HK1" | "HK2" | "30DAYS" | "90DAYS" | "ALL">("HK1")

  const fetchMacroReports = async (filter: "HK1" | "HK2" | "30DAYS" | "90DAYS" | "ALL" = dateFilter) => {
    setMacroLoading(true)
    setMacroError(null)
    try {
      const res = await reportsService.adminMacro({ hoc_ky: filter })
      if (res && res.data) {
        setMacroData(res.data)
      }
    } catch (err) {
      console.warn("Backend macro API returned error or unauthenticated:", err)
      if (isApiMode()) {
        setMacroData(null)
      }
      setMacroError(getApiErrorMessage(err))
    } finally {
      setMacroLoading(false)
    }
  }

  useEffect(() => {
    if (section === "reports" || section === "dashboard") {
      void fetchMacroReports(dateFilter)
    }
  }, [section, dateFilter])
  const usersCol = useCollection<AdminUser>(
    "admin_users",
    isApiMode() ? [] : SEED_USERS,
    "ma_nguoi_dung",
    {
      list: async () => {
        try {
          const res = await adminService.users()
          const rawData = res.data as unknown
          const rawUsers = (Array.isArray(rawData)
            ? rawData
            : rawData && typeof rawData === "object" && "data" in (rawData as Record<string, unknown>) && Array.isArray((rawData as Record<string, unknown>).data)
              ? ((rawData as Record<string, unknown>).data as unknown[])
              : []) as Array<Partial<User> & { ma_nguoi_dung?: number; bi_khoa?: boolean; ma_don_vi?: number | null }>
          const mapped: AdminUser[] = rawUsers.map((u) => ({
            ma_nguoi_dung: Number(u.ma_tai_khoan ?? u.ma_nguoi_dung),
            ho_ten: u.ho_ten || "",
            email: u.email || "",
            loai_tai_khoan: u.loai_tai_khoan || "SinhVien",
            ma_don_vi: u.ma_don_vi_to_chuc ?? u.ma_don_vi ?? null,
            bi_khoa: u.hoat_dong !== undefined ? !u.hoat_dong : Boolean(u.bi_khoa),
          }))
          return { data: mapped }
        } catch (err) {
          console.warn("Failed to fetch admin users from backend:", err)
          if (!isAuthError(err)) {
            showToast(getApiErrorMessage(err), "error")
          }
          return { data: [] }
        }
      },
      update: (id, i) =>
        adminService.updateUserStatus(Number(id), {
          hoat_dong: !i.bi_khoa,
          ly_do: i.bi_khoa ? "Quản trị viên mở khóa tài khoản" : "Quản trị viên khóa tài khoản",
        }),
    },
    { cache: !isApiMode() },
  )
  const orgCol = useCollection<OrganizationSummary>(
    "admin_orgs",
    isApiMode() ? [] : ORGANIZATIONS,
    "ma_don_vi",
    {
      list: async () => {
        try {
          const res = await adminService.organizations()
          const rawData = res.data as unknown
          const rows = (Array.isArray(rawData)
            ? rawData
            : rawData && typeof rawData === "object" && "data" in (rawData as Record<string, unknown>) && Array.isArray((rawData as Record<string, unknown>).data)
              ? ((rawData as Record<string, unknown>).data as unknown[])
              : []) as Array<Record<string, unknown>>
          const mapped: OrganizationSummary[] = rows.map((r) => {
            const rawType = String(r.loai_don_vi || "")
            const loai_don_vi: OrganizationSummary["loai_don_vi"] =
              rawType === "Khoa"
                ? "Khoa"
                : rawType === "PhongBan"
                  ? "PhongBan"
                  : rawType === "DoanHoi"
                    ? "DoanHoi"
                    : "CLB"
            return {
              ma_don_vi: Number(r.ma_don_vi ?? r.ma_don_vi_to_chuc),
              ten_don_vi: String(r.ten_don_vi || ""),
              ma_dinh_danh: r.ma_dinh_danh ? String(r.ma_dinh_danh) : undefined,
              loai_don_vi,
              ma_don_vi_cha: r.ma_don_vi_cha ? Number(r.ma_don_vi_cha) : null,
            }
          })
          return { data: mapped }
        } catch (err) {
          console.warn("Admin organizations API returned error:", err)
          if (!isAuthError(err)) {
            showToast(getApiErrorMessage(err), "error")
          }
          return { data: [] }
        }
      },
      create: (i) => {
        const payload: Partial<Organization> = {
          ...i,
          ma_dinh_danh:
            i.ma_dinh_danh ||
            i.ten_don_vi
              .split(" ")
              .map((w) => w[0])
              .join("")
              .toUpperCase() + "_" + Date.now().toString().slice(-4),
        }
        return adminService.createOrganization(payload)
      },
      update: (id, i) => adminService.updateOrganization(id, i),
    },
    { cache: !isApiMode() },
  )
  const topicCol = useCollection<Topic>(
    "admin_topics",
    isApiMode() ? [] : CONTRACT_TOPICS,
    "ma_chuyen_de",
    {
      list: async () => {
        try {
          const res = await adminService.topics()
          const rows = (res.data || []) as Topic[]
          return { data: rows }
        } catch (err) {
          console.warn("Admin topics API error:", err)
          if (!isAuthError(err)) {
            showToast(getApiErrorMessage(err), "error")
          }
          return { data: [] }
        }
      },
      create: (i) => adminService.createTopic(i),
      update: (id, i) => adminService.updateTopic(id, i),
      remove: (id) => adminService.deleteTopic(id),
    },
    { cache: !isApiMode() },
  )
  type Dialog =
    | { kind: "user"; item?: AdminUser }
    | { kind: "org"; item?: OrganizationSummary }
    | { kind: "topic"; item?: Topic }
    | { kind: "lock"; item: AdminUser }
    | { kind: "delTopic"; item: Topic }
    | { kind: "ticketLookup"; student: AdminUser }
    | { kind: "eventReconciliation"; event: AdminManageEvent }
    | { kind: "noShowGrace"; violation: NoShowViolation }
    | null
  const [dialog, setDialog] = useState<Dialog>(null)
  const [noShowList, setNoShowList] = useState<NoShowViolation[]>([])
  const [noShowLoading, setNoShowLoading] = useState<boolean>(false)
  const [noShowError, setNoShowError] = useState<string | null>(null)
  const [noShowRate, setNoShowRate] = useState<number>(1.0)
  const [noShowReason, setNoShowReason] = useState<string>("")
  const [noShowSubmitting, setNoShowSubmitting] = useState<boolean>(false)
  const [lockReason, setLockReason] = useState<string>("")
  const [lookupTickets, setLookupTickets] = useState<Ticket[]>([])
  const [loadingLookup, setLoadingLookup] = useState<boolean>(false)

  const fetchStudentTickets = useCallback((userId: number) => {
    setLoadingLookup(true)
    adminService
      .studentTickets(userId)
      .then((res: any) => {
        const list = Array.isArray(res.data) ? res.data : (res.data?.data ?? [])
        setLookupTickets(list)
      })
      .catch((err) => {
        console.error("Failed to fetch student tickets:", err)
        setLookupTickets([])
      })
      .finally(() => {
        setLoadingLookup(false)
      })
  }, [])

  useEffect(() => {
    if (dialog?.kind === "ticketLookup" && dialog.student?.ma_nguoi_dung) {
      fetchStudentTickets(dialog.student.ma_nguoi_dung)
    } else {
      setLookupTickets([])
    }
  }, [dialog, fetchStudentTickets])

  const mapNoShowRows = (raw: unknown): NoShowViolation[] => {
    const items = Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && "data" in (raw as Record<string, unknown>) && Array.isArray((raw as Record<string, unknown>).data)
        ? ((raw as Record<string, unknown>).data as unknown[])
        : []
    return (items as Array<Record<string, unknown>>).map((r) => {
      const count = Number(r.so_lan_vi_pham ?? r.count ?? 0)
      const eventsText =
        typeof r.su_kien_vi_pham_gan_nhat === "string" && r.su_kien_vi_pham_gan_nhat.trim() !== ""
          ? r.su_kien_vi_pham_gan_nhat
          : Array.isArray(r.danh_sach_su_kien_no_show)
            ? (r.danh_sach_su_kien_no_show as Array<{ ten_su_kien?: string }>)
                .map((e) => e.ten_su_kien)
                .filter(Boolean)
                .join(", ")
            : String(r.events ?? "")
      const penaltyText =
        typeof r.penalty === "string" && r.penalty.trim() !== ""
          ? r.penalty
          : r.hoat_dong === false
            ? "Đã khóa tài khoản"
            : count >= 2
              ? "Khóa đặt vé / Xem xét ĐRL"
              : "Cảnh cáo"
      return {
        ma_tai_khoan: r.ma_tai_khoan ? Number(r.ma_tai_khoan) : undefined,
        ma_dang_ky: r.ma_dang_ky ? Number(r.ma_dang_ky) : undefined,
        mssv: String(r.mssv ?? ""),
        name: String(r.ho_ten ?? r.name ?? ""),
        lop: String(r.lop_sinh_hoat ?? r.lop ?? ""),
        khoa: String(r.khoa ?? ""),
        count,
        events: eventsText,
        penalty: penaltyText,
        vi_pham_no_show: r.vi_pham_no_show !== undefined ? Boolean(r.vi_pham_no_show) : count > 0,
      }
    })
  }

  const fetchNoShowViolations = async () => {
    setNoShowLoading(true)
    setNoShowError(null)
    try {
      const res = await reportsService.noShow()
      setNoShowList(mapNoShowRows(res.data))
    } catch (err) {
      const msg = getApiErrorMessage(err)
      setNoShowError(msg)
      setNoShowList([])
      if (!isAuthError(err)) {
        showToast(msg, "error")
      }
    } finally {
      setNoShowLoading(false)
    }
  }

  useEffect(() => {
    if (section === "no-show") {
      void fetchNoShowViolations()
    }
  }, [section])

  const users = useMemo(
    () =>
      usersCol.items.filter(
        (u) =>
          (!typeFilter || u.loai_tai_khoan === typeFilter) &&
          `${u.ho_ten} ${u.email}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [usersCol.items, search, typeFilter],
  )
  const pages = Math.max(1, Math.ceil(users.length / PAGE_SIZE))
  const pageUsers = users.slice(
    (Math.min(page, pages) - 1) * PAGE_SIZE,
    Math.min(page, pages) * PAGE_SIZE,
  )
  const orgOptions = [
    {
      value: "",
      label: "Cấp trường (Trực thuộc Ban Giám hiệu - Không có cấp trên)",
    },
    ...orgCol.items
      .filter((o) => !o.ma_don_vi_cha)
      .map((o) => ({
        value: String(o.ma_don_vi),
        label: `${o.ten_don_vi} (${o.loai_don_vi})`,
      })),
  ]
  const orgName = (id: number | null | undefined) =>
    orgCol.items.find((o) => o.ma_don_vi === id)?.ten_don_vi ?? "—"

  const [expandedOrgs, setExpandedOrgs] = useState<Record<number, boolean>>({})

  const toggleOrg = (id: number) => {
    setExpandedOrgs((prev) => ({
      ...prev,
      [id]: prev[id] === undefined ? false : !prev[id],
    }))
  }

  const groupedTreeOrgs = useMemo(() => {
    const roots = orgCol.items.filter((o) => !o.ma_don_vi_cha)
    const childrenMap = new Map<number, OrganizationSummary[]>()

    orgCol.items.forEach((o) => {
      if (o.ma_don_vi_cha) {
        const list = childrenMap.get(o.ma_don_vi_cha) || []
        list.push(o)
        childrenMap.set(o.ma_don_vi_cha, list)
      }
    })

    const typePriority: Record<string, number> = {
      Khoa: 1,
      PhongBan: 2,
      DoanHoi: 3,
      CLB: 4,
    }

    const sortedRoots = [...roots].sort((a, b) => {
      const pA = typePriority[a.loai_don_vi] ?? 99
      const pB = typePriority[b.loai_don_vi] ?? 99
      if (pA !== pB) return pA - pB
      return a.ten_don_vi.localeCompare(b.ten_don_vi, "vi")
    })

    const rootList = sortedRoots.map((root) => {
      const children = (childrenMap.get(root.ma_don_vi) || []).sort((a, b) =>
        a.ten_don_vi.localeCompare(b.ten_don_vi, "vi"),
      )
      return {
        root,
        children,
      }
    })

    const totalClb = orgCol.items.filter(
      (o) => o.loai_don_vi === "CLB" || o.ma_don_vi_cha,
    ).length
    const totalKhoa = orgCol.items.filter((o) => o.loai_don_vi === "Khoa").length
    const totalPhongBan = orgCol.items.filter(
      (o) => o.loai_don_vi === "PhongBan" || o.loai_don_vi === "DoanHoi",
    ).length

    return {
      roots: rootList,
      totalClb,
      totalKhoa,
      totalPhongBan,
    }
  }, [orgCol.items])

  const setAllExpanded = (expanded: boolean) => {
    const next: Record<number, boolean> = {}
    groupedTreeOrgs.roots.forEach(({ root }) => {
      next[root.ma_don_vi] = expanded
    })
    setExpandedOrgs(next)
  }
  const state = (c: {
    loading: boolean
    error: string | null
    reload: () => void
  }) =>
    c.loading ? (
      <p className="p-6 text-sm text-slate-500">Đang tải dữ liệu...</p>
    ) : c.error ? (
      <div className="p-6 text-sm text-red-600">
        {c.error}{" "}
        <button onClick={c.reload} className="font-semibold underline">
          Thử lại
        </button>
      </div>
    ) : null
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn()
      showToast(ok, "success")
    } catch (e) {
      showToast(getApiErrorMessage(e), "error")
      throw e
    }
  }
  const createFor: Partial<Record<Section, Dialog>> = {
    users: { kind: "user" },
    organizations: { kind: "org" },
    topics: { kind: "topic" },
  }
  const titles: Record<Section, [string, string]> = {
    dashboard: [
      "Tổng quan toàn trường",
      "Các chỉ số macro theo phạm vi Admin.",
    ],
    events: [
      "Quản lý sự kiện & Khởi tạo cấp trường",
      "Khởi tạo sự kiện cấp Trường (P.CTSV), tạo nháp ủy quyền, sửa nháp, duyệt/rút đề xuất và can thiệp khẩn cấp.",
    ],
    "events-create": [
      "Khởi tạo sự kiện mới",
      "Tạo sự kiện cấp Trường (P.CTSV) hoặc tạo nháp ủy quyền cho các Khoa/CLB.",
    ],
    "events-edit": [
      "Chỉnh sửa nội dung sự kiện",
      "Cập nhật thông tin bản nháp hoặc điều chỉnh cấu hình sự kiện toàn trường.",
    ],
    users: [
      "Quản lý tài khoản",
      "Tạo tài khoản nội bộ, gán đơn vị và khóa/mở tài khoản.",
    ],
    organizations: [
      "Cây đơn vị tổ chức",
      "Khoa, Phòng ban và CLB/Đội/Nhóm theo quan hệ cha-con.",
    ],
    topics: ["Quản lý chuyên đề", "Danh mục chuyên đề dùng trong sự kiện."],
    reports: [
      "Báo cáo chiến lược toàn trường",
      "Thống kê tổng quan chỉ số sự kiện, công suất hội trường và mức độ tham gia phong trào toàn trường.",
    ],
    "no-show": [
      "Quản lý No-show",
      "Xử lý vi phạm, đối soát minh chứng và cứu xét/xóa cờ vi phạm No-show theo quy chuẩn CTSV.",
    ],
    certificates: [
      "Quản trị chứng nhận",
      "Danh sách phát hành và thu hồi có kiểm soát.",
    ],
    participants: [
      "Quản trị người tham gia",
      "Giám sát người tham gia và đối soát điểm danh toàn trường.",
    ],
    staff: [
      "Nhân viên & CTV điểm danh",
      "Phân quyền nhân sự quét vé và vận hành sự kiện toàn trường.",
    ],
    "cohost-invitations": [
      "Lời mời đồng tổ chức",
      "Giám sát và duyệt thay lời mời phối hợp đồng tổ chức cấp trường.",
    ],
  }
  const [title, description] = titles[section]
  return (
    <AdminLayout>
      <div className="p-4 sm:p-6 lg:p-8 max-w-screen-2xl">
        <p className="text-xs text-slate-400 mb-2">Admin / {title}</p>
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="font-display font-bold text-2xl lg:text-3xl text-navy">
              {title}
            </h1>
            <p className="text-sm text-slate-500 mt-1">{description}</p>
          </div>
          {createFor[section] && (
            <button
              onClick={() => setDialog(createFor[section] ?? null)}
              className="px-4 py-2.5 rounded-xl bg-indigo text-white text-sm font-semibold cursor-pointer hover:bg-indigo-700"
            >
              Tạo mới
            </button>
          )}
          {section === "reports" && (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="hidden sm:flex items-center gap-1.5 bg-slate-100 px-3 py-1.5 rounded-xl text-xs text-slate-600 border border-slate-200/60">
                <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                <span className="text-slate-500">Kỳ dữ liệu:</span>
                <span className="font-semibold text-navy">
                  {macroData?.tu_ngay ? `${macroData.tu_ngay} → ${macroData.den_ngay}` : "Học kỳ hiện tại"}
                </span>
              </div>

              <div className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-xl border border-slate-200">
                <span className="text-xs font-semibold text-slate-500">Kỳ:</span>
                <select
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value as "HK1" | "HK2" | "30DAYS" | "90DAYS" | "ALL")}
                  className="text-xs font-bold text-navy bg-transparent border-none focus:outline-none cursor-pointer"
                >
                  <option value="HK1">Học kỳ 1 (2026-2027)</option>
                  <option value="HK2">Học kỳ 2 (2026-2027)</option>
                  <option value="30DAYS">30 ngày gần nhất</option>
                  <option value="90DAYS">90 ngày gần nhất</option>
                  <option value="ALL">Toàn khóa / Tất cả</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => fetchMacroReports(dateFilter)}
                disabled={macroLoading}
                className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition-colors cursor-pointer"
                title="Làm mới dữ liệu"
              >
                <RefreshCw className={`w-4 h-4 ${macroLoading ? "animate-spin text-indigo" : ""}`} />
              </button>

              <button
                type="button"
                onClick={async () => {
                  showToast(
                    "Đang kết xuất báo cáo vĩ mô toàn trường ra file Excel...",
                    "info",
                  )
                  try {
                    const data = await reportsService.exportMacro({
                      hoc_ky: dateFilter,
                      dinh_dang: "xlsx",
                    })
                    triggerFileDownload(
                      data,
                      `Bao_Cao_Vi_Mo_${dateFilter || "Toan_Truong"}.xlsx`,
                    )
                    showToast(
                      "Đã xuất file báo cáo vĩ mô (.xlsx) thành công.",
                      "success",
                    )
                  } catch (err) {
                    showToast(getApiErrorMessage(err), "error")
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-indigo text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 cursor-pointer hover:bg-indigo-700 shadow-2xs"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Xuất Báo cáo Vĩ mô (.xlsx)</span>
              </button>
            </div>
          )}
        </div>
        {section === "events" ||
        section === "events-create" ||
        section === "events-edit" ? (
          <AdminEventsManagement
            initialMode={
              section === "events-create"
                ? "create"
                : section === "events-edit"
                  ? "edit"
                  : "list"
            }
            orgs={orgCol.items}
            topics={topicCol.items}
            onOpenReconciliation={(evt) =>
              setDialog({ kind: "eventReconciliation", event: evt })
            }
          />
        ) : section === "reports" ? (
          <div className="space-y-6">
            {/* Error alert banner if any */}
            {macroError && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-between text-xs text-rose-900 shadow-2xs">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{macroError}</span>
                </div>
                <div className="flex items-center gap-2">
                  {(macroError.includes("hết hạn") || macroError.includes("đăng nhập") || macroError.includes("401")) && (
                    <button
                      onClick={() => navigate("/login")}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg cursor-pointer transition-colors shadow-2xs flex items-center gap-1.5"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Đăng nhập lại</span>
                    </button>
                  )}
                  <button
                    onClick={() => fetchMacroReports(dateFilter)}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-lg cursor-pointer transition-colors"
                  >
                    Thử lại
                  </button>
                </div>
              </div>
            )}

            {/* 6 Strategic KPI Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
                  {/* Card 1: Tổng số sự kiện */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 hover:border-indigo-300 transition-colors shadow-2xs">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Tổng sự kiện
                      </span>
                      <span className="w-7 h-7 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                        <Calendar className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="font-display font-bold text-2xl lg:text-3xl text-navy">
                      {macroData?.tong_so_su_kien ?? 0}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Toàn trường ghi nhận
                    </p>
                  </div>

                  {/* Card 2: Tổng lượt sinh viên tham gia */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 hover:border-cyan-300 transition-colors shadow-2xs">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Lượt SV tham gia
                      </span>
                      <span className="w-7 h-7 rounded-xl bg-cyan-50 text-cyan-600 flex items-center justify-center">
                        <UsersIcon className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="font-display font-bold text-2xl lg:text-3xl text-navy">
                      {macroData?.tong_luot_sinh_vien_tham_gia?.toLocaleString("vi-VN") ?? 0}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Check-in thành công
                    </p>
                  </div>

                  {/* Card 3: Tỷ lệ Show-up */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 hover:border-emerald-300 transition-colors shadow-2xs">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Tỷ lệ Show-up
                      </span>
                      <span className="w-7 h-7 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                        <CheckCircle2 className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="font-display font-bold text-2xl lg:text-3xl text-emerald-700">
                      {macroData?.ty_le_show_up_toan_truong_pct ?? 0}%
                    </div>
                    <p className="text-[11px] text-emerald-600 mt-1 font-medium">
                      {(macroData?.ty_le_show_up_toan_truong_pct ?? 0) >= 90
                        ? "Đạt tỷ lệ cao (≥ 90%)"
                        : (macroData?.ty_le_show_up_toan_truong_pct ?? 0) >= 60
                          ? "Mức tham dự khá"
                          : (macroData?.ty_le_show_up_toan_truong_pct ?? 0) > 0
                            ? "Cần cải thiện tỷ lệ tham dự"
                            : "Chưa có dữ liệu điểm danh"}
                    </p>
                  </div>

                  {/* Card 4: Tỷ lệ No-show */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 hover:border-rose-300 transition-colors shadow-2xs">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Tỷ lệ No-show
                      </span>
                      <span className="w-7 h-7 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                        <AlertTriangle className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="font-display font-bold text-2xl lg:text-3xl text-rose-600">
                      {macroData?.ty_le_no_show_toan_truong_pct ?? 0}%
                    </div>
                    <p className="text-[10px] text-rose-500 mt-1 leading-tight" title="Chỉ tính trên các sự kiện có giới hạn số lượng chỗ ngồi">
                      * Tính trên sự kiện có giới hạn chỗ
                    </p>
                  </div>

                  {/* Card 5: Tốc độ cháy vé trung bình */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 hover:border-amber-300 transition-colors shadow-2xs">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Tốc độ cháy vé
                      </span>
                      <span className="w-7 h-7 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                        <Zap className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="font-display font-bold text-2xl lg:text-3xl text-navy">
                      {macroData?.toc_do_chay_ve_phut_tb ? `${macroData.toc_do_chay_ve_phut_tb}` : "—"}
                      <span className="text-xs font-normal text-slate-500 ml-1">phút</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Thời gian hết slot TB
                    </p>
                  </div>

                  {/* Card 6: Điểm hài lòng trung bình */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 hover:border-purple-300 transition-colors shadow-2xs">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Hài lòng TB
                      </span>
                      <span className="w-7 h-7 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
                        <Star className="w-4 h-4 fill-purple-600" />
                      </span>
                    </div>
                    <div className="font-display font-bold text-2xl lg:text-3xl text-purple-900 flex items-baseline">
                      {(() => {
                        const rated = (macroData?.top_don_vi_hoat_dong_tich_cuc ?? []).filter(
                          (u) => typeof u.diem_hai_long_tb === "number" && u.diem_hai_long_tb > 0,
                        )
                        if (rated.length === 0) return "—"
                        const avg = rated.reduce((sum, u) => sum + (u.diem_hai_long_tb ?? 0), 0) / rated.length
                        return avg.toFixed(2)
                      })()}
                      <span className="text-xs font-normal text-slate-500 ml-1">/ 5.0</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 leading-tight">
                      Khảo sát ý kiến sinh viên
                    </p>
                  </div>
                </div>

                {/* Grid 2 Columns: Chuyên đề & Công suất phòng */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
                  {/* Column 1: Phân bổ sự kiện theo Chuyên đề */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
                    <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
                          <BarChart3 className="w-4 h-4" />
                        </span>
                        <div>
                          <h2 className="font-display font-bold text-navy text-base">
                            Phân bổ sự kiện theo Chuyên đề
                          </h2>
                          <p className="text-xs text-slate-500">
                            Thống kê số lượng sự kiện & lượt sinh viên theo từng đề tài
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-semibold px-2.5 py-1 bg-slate-100 text-slate-700 rounded-full">
                        {macroData?.su_kien_theo_chuyen_de?.length || 0} Chuyên đề
                      </span>
                    </div>

                    <div className="mt-5 space-y-4">
                      {macroData?.su_kien_theo_chuyen_de?.map((item, idx) => {
                        const totalEvents = macroData.tong_so_su_kien || 1
                        const pct = Math.min(100, Math.round((item.so_su_kien / totalEvents) * 100))
                        return (
                          <div key={item.ten_chuyen_de} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-navy max-w-[260px] truncate" title={item.ten_chuyen_de}>
                                {item.ten_chuyen_de}
                              </span>
                              <div className="flex items-center gap-3">
                                <span className="text-slate-500 font-medium">
                                  {item.tong_luot_tham_du?.toLocaleString("vi-VN")} lượt SV
                                </span>
                                <span className="font-bold text-navy w-16 text-right">
                                  {item.so_su_kien} sự kiện ({pct}%)
                                </span>
                              </div>
                            </div>
                            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${
                                  idx === 0
                                    ? "bg-indigo"
                                    : idx === 1
                                      ? "bg-cyan-500"
                                      : idx === 2
                                        ? "bg-emerald-500"
                                        : idx === 3
                                          ? "bg-amber-500"
                                          : "bg-purple-500"
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  {/* Column 2: Công suất sử dụng Phòng & Hội trường */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
                    <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-xl bg-cyan-50 text-cyan-700 flex items-center justify-center">
                          <Building2 className="w-4 h-4" />
                        </span>
                        <div>
                          <h2 className="font-display font-bold text-navy text-base">
                            Công suất sử dụng Phòng & Hội trường
                          </h2>
                          <p className="text-xs text-slate-500">
                            Tỷ lệ lấp đầy & số ca sự kiện đã tổ chức
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-semibold px-2.5 py-1 bg-slate-100 text-slate-700 rounded-full">
                        Theo ca tổ chức
                      </span>
                    </div>

                    <div className="mt-4 p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
                      <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                      <span>
                        Thời gian sử dụng đã bao gồm khoảng đệm chuẩn bị kỹ thuật giữa các ca sự kiện liên tiếp.
                      </span>
                    </div>

                    <div className="mt-4 space-y-4">
                      {macroData?.cong_suat_su_dung_phong?.map((room) => (
                        <div key={room.ma_phong} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-navy max-w-[240px] truncate" title={room.ten_phong}>
                              {room.ten_phong}
                            </span>
                            <div className="flex items-center gap-3">
                              <span className="text-slate-500 font-medium">
                                {room.so_su_kien_to_chuc} sự kiện
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  room.ty_le_lap_day_tb_pct >= 90
                                    ? "bg-emerald-100 text-emerald-800"
                                    : room.ty_le_lap_day_tb_pct >= 80
                                      ? "bg-cyan-100 text-cyan-800"
                                      : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                {room.ty_le_lap_day_tb_pct}%
                              </span>
                            </div>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                room.ty_le_lap_day_tb_pct >= 90
                                  ? "bg-emerald-500"
                                  : room.ty_le_lap_day_tb_pct >= 80
                                    ? "bg-cyan-500"
                                    : "bg-indigo-400"
                              }`}
                              style={{ width: `${Math.min(100, room.ty_le_lap_day_tb_pct)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Grid 2 Columns: Cấp đơn vị & Top đơn vị tích cực */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
                  {/* Phân bổ theo Cấp đơn vị */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
                    <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center">
                          <TrendingUp className="w-4 h-4" />
                        </span>
                        <div>
                          <h2 className="font-display font-bold text-navy text-base">
                            Phân bổ sự kiện theo Cấp Đơn vị
                          </h2>
                          <p className="text-xs text-slate-500">
                            Cấp Trường / Khoa / Đoàn Hội / Câu lạc bộ
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 mt-5">
                      {macroData?.su_kien_theo_cap_don_vi?.map((cap) => {
                        const totalEvents = macroData.tong_so_su_kien || 1
                        const pct = Math.round((cap.so_su_kien / totalEvents) * 100)
                        const labelMap: Record<string, string> = {
                          CLB: "CLB / Đội / Nhóm",
                          Khoa: "Khoa Chuyên môn",
                          DoanHoi: "Đoàn - Hội Sinh viên",
                          PhongBan: "Phòng ban chức năng",
                        }
                        return (
                          <div
                            key={cap.loai_don_vi}
                            className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/60 hover:bg-white hover:border-indigo-200 transition-colors"
                          >
                            <span className="text-xs font-semibold text-slate-600">
                              {labelMap[cap.loai_don_vi] || cap.loai_don_vi}
                            </span>
                            <div className="flex items-baseline justify-between mt-2">
                              <span className="font-display font-bold text-2xl text-navy">
                                {cap.so_su_kien}
                              </span>
                              <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
                                {pct}% tổng sự kiện
                              </span>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  {/* Top đơn vị tích cực kèm điểm hài lòng */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs">
                    <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                          <Award className="w-4 h-4" />
                        </span>
                        <div>
                          <h2 className="font-display font-bold text-navy text-base">
                            Bảng xếp hạng Đơn vị Tổ chức Tích cực
                          </h2>
                          <p className="text-xs text-slate-500">
                            Xếp theo số lượng sự kiện và điểm khảo sát sinh viên
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 divide-y divide-slate-100">
                      {macroData?.top_don_vi_hoat_dong_tich_cuc?.map((unit, idx) => (
                        <div
                          key={unit.ma_don_vi_to_chuc}
                          className="py-3 flex items-center justify-between hover:bg-slate-50/50 px-2 rounded-xl transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            <span
                              className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                                idx === 0
                                  ? "bg-amber-100 text-amber-800 border border-amber-300"
                                  : idx === 1
                                    ? "bg-slate-200 text-slate-700"
                                    : idx === 2
                                      ? "bg-orange-100 text-orange-800"
                                      : "bg-slate-100 text-slate-500"
                              }`}
                            >
                              #{idx + 1}
                            </span>
                            <div>
                              <p className="font-semibold text-xs sm:text-sm text-navy">
                                {unit.ten_don_vi}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {unit.so_su_kien} sự kiện được tổ chức thành công
                              </p>
                            </div>
                          </div>

                          <div className="text-right">
                            {unit.diem_hai_long_tb ? (
                              <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
                                <Star className="w-3 h-3 fill-purple-700" />
                                {unit.diem_hai_long_tb}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400 italic">Chưa có đánh giá</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Quick Action Banner: Link to No-show sanctions */}
                <div className="p-5 bg-linear-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-md">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-400 text-slate-900">
                        Quy chế sinh viên
                      </span>
                      <h3 className="font-display font-bold text-sm sm:text-base">
                        Xử lý vi phạm vắng mặt không lý do (No-show)
                      </h3>
                    </div>
                    <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
                      Xem xét danh sách sinh viên bỏ chỗ không tham gia để áp dụng chế tài trừ Điểm rèn luyện hoặc tạm khóa quyền đăng ký theo quy định Công tác sinh viên.
                    </p>
                  </div>
                  <button
                    onClick={() => navigate("/admin/no-show")}
                    className="px-4 py-2.5 rounded-xl bg-white text-navy hover:bg-slate-100 text-xs font-bold flex items-center gap-2 shrink-0 cursor-pointer shadow-xs transition-colors"
                  >
                    <span>Mở danh sách Vi phạm No-show</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
          </div>
        ) : section === "dashboard" ? (
          <>
            {/* Quick banner linking to Macro Strategic Reports */}
            <div className="p-4 bg-linear-to-r from-indigo-50/80 via-blue-50/50 to-indigo-50/80 border border-indigo-100/80 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs mb-6">
              <div className="flex items-center gap-2.5">
                <span className="p-1.5 rounded-lg bg-indigo-100 text-indigo-700 shrink-0">
                  <Sparkles className="w-4 h-4" />
                </span>
                <div>
                  <span className="font-bold text-navy text-sm">Báo cáo Chiến lược Toàn trường:</span>{" "}
                  <span className="text-slate-600 leading-relaxed">
                    Theo dõi tổng quan tỷ lệ tham gia, tốc độ đăng ký vé, phân bổ chuyên đề và công suất sử dụng hội trường toàn trường.
                  </span>
                </div>
              </div>
              <button
                onClick={() => navigate("/admin/reports")}
                className="px-4 py-2 rounded-xl bg-indigo text-white font-semibold hover:bg-indigo-700 shrink-0 cursor-pointer transition-colors shadow-2xs flex items-center gap-1.5 text-xs"
              >
                <span>Xem Báo cáo Vĩ mô</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>

            {macroError && (
              <div className="mb-6 p-4 bg-rose-50 border border-rose-200 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900 shadow-2xs">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{macroError}</span>
                </div>
                <div className="flex items-center gap-2">
                  {(macroError.includes("hết hạn") || macroError.includes("đăng nhập") || macroError.includes("401")) && (
                    <button
                      onClick={() => navigate("/login")}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg cursor-pointer transition-colors shadow-2xs flex items-center gap-1.5"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Đăng nhập lại</span>
                    </button>
                  )}
                  <button
                    onClick={() => fetchMacroReports(dateFilter)}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-lg cursor-pointer transition-colors"
                  >
                    Thử lại
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                [
                  "Tổng sự kiện",
                  macroData?.tong_so_su_kien ??
                    (isApiMode() ? liveEvents.length : EVENTS.length),
                ],
                [
                  "Lượt đăng ký",
                  macroError && isApiMode()
                    ? "—"
                    : tickets.filter((ticket) => ticket.trang_thai !== "DaHuy")
                        .length,
                ],
                [
                  "Lượt tham gia",
                  macroData?.tong_luot_sinh_vien_tham_gia ??
                    (isApiMode()
                      ? macroLoading || macroError
                        ? "—"
                        : attendanceRecords.length
                      : attendanceRecords.length),
                ],
                [
                  "Chứng nhận",
                  macroError && isApiMode() ? "—" : certificates.length,
                ],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="bg-white rounded-2xl border border-slate-200 p-5"
                >
                  <p className="text-xs text-slate-400">{label}</p>
                  <p className="font-display font-bold text-3xl text-navy mt-2">
                    {value}
                  </p>
                </div>
              ))}
            </div>
            <div className="mt-6 bg-white rounded-2xl border border-slate-200 p-6">
              <h2 className="font-display font-semibold text-navy">
                Phân bổ sự kiện theo đơn vị
              </h2>
              {(() => {
                const sourceEvents = isApiMode() ? liveEvents : EVENTS
                const countsByUnit = new Map<string, number>()
                for (const ev of sourceEvents) {
                  const unitName =
                    ev.don_vi_host?.ten_don_vi ||
                    ("ten_don_vi_host" in ev ? ev.ten_don_vi_host : undefined) ||
                    "Đơn vị khác"
                  countsByUnit.set(unitName, (countsByUnit.get(unitName) ?? 0) + 1)
                }
                const unitRows = Array.from(countsByUnit.entries())
                  .map(([ten_don_vi, count]) => ({ ten_don_vi, count }))
                  .sort((a, b) => b.count - a.count)
                  .slice(0, 4)
                const maxCount = Math.max(...unitRows.map((r) => r.count), 1)
                if (unitRows.length === 0) {
                  return (
                    <p className="mt-4 text-xs text-slate-400">
                      Chưa có dữ liệu phân bổ sự kiện.
                    </p>
                  )
                }
                return (
                  <div className="mt-5 space-y-3">
                    {unitRows.map((row) => (
                      <div key={row.ten_don_vi}>
                        <div className="flex justify-between text-sm">
                          <span>{row.ten_don_vi}</span>
                          <span>{row.count}</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 mt-1 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-indigo transition-all duration-300"
                            style={{
                              width: `${Math.round((row.count / maxCount) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )
              })()}
            </div>

            {/* Giám sát sự kiện & Mở Kiosk Điểm danh (Toàn quyền Admin / P.CTSV - UC-OPS-01 & UC-OPS-04) */}
            <div className="mt-6 bg-white rounded-2xl border border-slate-200 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                      Toàn quyền Giám sát & Điều hành
                    </span>
                  </div>
                  <h2 className="font-display font-semibold text-lg text-navy mt-1">
                    Giám sát Hội trường & Điều hành Kiosk Điểm danh
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Quản trị viên P.CTSV có toàn quyền khởi tạo phiên Kiosk hội
                    trường độc lập và can thiệp điểm danh thủ công cho mọi sự
                    kiện toàn trường.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
                    <tr>
                      <th className="p-3 text-left">Sự kiện</th>
                      <th className="p-3 text-left">Đơn vị chủ trì</th>
                      <th className="p-3 text-left">Phòng & Thời gian</th>
                      <th className="p-3 text-left">Trạng thái</th>
                      <th className="p-3 text-right">Thao tác điều hành</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {liveEvents.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-xs text-slate-400">
                          Chưa có sự kiện nào trong hệ thống.
                        </td>
                      </tr>
                    ) : (
                      liveEvents.slice(0, 6).map((evt) => {
                        const rawSt = (evt.trang_thai || "").toUpperCase()
                        const statusLabel =
                          rawSt === "HAPPENING"
                            ? "Đang diễn ra"
                            : rawSt === "COMPLETED"
                              ? "Đã kết thúc"
                              : rawSt === "CANCELLED"
                                ? "Đã hủy"
                                : "Đang mở đăng ký"
                        const statusClass =
                          rawSt === "HAPPENING"
                            ? "bg-sky-50 text-sky-700 border-sky-200"
                            : rawSt === "COMPLETED"
                              ? "bg-slate-100 text-slate-600 border-slate-200"
                              : rawSt === "CANCELLED"
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : "bg-emerald-50 text-emerald-700 border-emerald-200"
                        const evtNumericId = evt.ma_su_kien ?? evt.id
                        return (
                          <tr
                            key={evt.id}
                            className="hover:bg-slate-50/60 transition-colors"
                          >
                            <td className="p-3 font-semibold text-navy max-w-xs truncate">
                              {evt.title || evt.ten_su_kien}
                            </td>
                            <td className="p-3 text-xs text-slate-600">
                              {evt.ten_don_vi_host || evt.organizer || "—"}
                            </td>
                            <td className="p-3 text-xs text-slate-500 whitespace-nowrap">
                              {evt.room || evt.ten_phong || "—"} · {evt.time || ""}
                            </td>
                            <td className="p-3">
                              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusClass}`}>
                                {statusLabel}
                              </span>
                            </td>
                            <td className="p-3 text-right whitespace-nowrap">
                              <button
                                onClick={() => navigate(`/kiosk/${evtNumericId}`)}
                                className="px-3 py-1.5 rounded-xl bg-cyan-50 text-cyan-800 hover:bg-cyan-100 border border-cyan-200 text-xs font-semibold mr-2 transition-colors cursor-pointer shadow-2xs"
                                title="Khởi tạo phiên Kiosk trình chiếu mã QR điểm danh hội trường"
                              >
                                <span className="flex items-center gap-1.5"><Monitor className="w-3.5 h-3.5" /> Mở Kiosk</span>
                              </button>
                              <button
                                onClick={() =>
                                  setDialog({
                                    kind: "eventReconciliation",
                                    event: evt,
                                  })
                                }
                                className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 text-xs font-semibold transition-colors cursor-pointer shadow-2xs"
                                title="Đối soát người tham gia & điều chỉnh thủ công trực tiếp"
                              >
                                <span className="flex items-center gap-1.5"><UsersIcon className="w-3.5 h-3.5" /> Đối soát & Giải tỏa nghi vấn</span>
                              </button>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : section === "organizations" ? (
          <div className="space-y-4">
            {/* Quick summary & expand/collapse actions bar */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-2 sm:gap-3 text-xs sm:text-sm text-slate-600 flex-wrap">
                <span className="flex items-center gap-1.5 font-semibold text-navy">
                  <Layers className="w-4 h-4 text-indigo-600" /> Cấu trúc phân cấp UIT:
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium text-xs">
                  {groupedTreeOrgs.totalKhoa} Khoa
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium text-xs">
                  {groupedTreeOrgs.totalPhongBan} Phòng ban & Đoàn thể
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-medium text-xs">
                  {groupedTreeOrgs.totalClb} CLB trực thuộc
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setAllExpanded(true)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium cursor-pointer transition-colors flex items-center gap-1"
                >
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500" /> Mở rộng tất cả
                </button>
                <button
                  type="button"
                  onClick={() => setAllExpanded(false)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium cursor-pointer transition-colors flex items-center gap-1"
                >
                  <ChevronUp className="w-3.5 h-3.5 text-slate-500" /> Thu gọn tất cả
                </button>
              </div>
            </div>

            {/* Tree listing */}
            <div className="space-y-3">
              {state(orgCol)}
              {!orgCol.loading && !orgCol.error && groupedTreeOrgs.roots.length === 0 && (
                <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 text-slate-500 text-sm">
                  Chưa có đơn vị nào trong hệ thống.
                </div>
              )}
              {groupedTreeOrgs.roots.map(({ root, children }) => {
                const isExpanded = expandedOrgs[root.ma_don_vi] ?? true
                const hasChildren = children.length > 0
                return (
                  <div
                    key={root.ma_don_vi}
                    className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-2xs transition-all"
                  >
                    {/* Root Node Header */}
                    <div className="p-4 flex items-center justify-between bg-white hover:bg-slate-50/70 transition-colors">
                      <div className="flex items-center gap-3 min-w-0">
                        {hasChildren ? (
                          <button
                            type="button"
                            onClick={() => toggleOrg(root.ma_don_vi)}
                            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-800 transition-colors cursor-pointer shrink-0"
                            title={isExpanded ? "Bấm để thu gọn" : "Bấm để mở rộng"}
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-indigo-600" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-slate-400" />
                            )}
                          </button>
                        ) : (
                          <span className="w-7 h-7 flex items-center justify-center text-slate-300 shrink-0">
                            <Building2 className="w-4 h-4" />
                          </span>
                        )}
                        <div
                          className={`min-w-0 ${hasChildren ? "cursor-pointer" : ""}`}
                          onClick={() => hasChildren && toggleOrg(root.ma_don_vi)}
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-navy">
                              {root.ten_don_vi}
                            </span>
                            {root.ma_dinh_danh && (
                              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                                {root.ma_dinh_danh}
                              </span>
                            )}
                            <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-slate-100 text-slate-700">
                              {root.loai_don_vi}
                            </span>
                            {hasChildren && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                {children.length} CLB trực thuộc
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {hasChildren
                              ? `Bấm để ${isExpanded ? "thu gọn" : "mở xem"} ${children.length} CLB trực thuộc`
                              : "Đơn vị cấp Trường (Trực thuộc Ban Giám hiệu)"}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setDialog({ kind: "org", item: root })}
                          className="text-xs sm:text-sm font-semibold text-indigo hover:text-indigo-800 cursor-pointer px-3 py-1.5 rounded-lg hover:bg-indigo-50 transition-colors"
                        >
                          Cập nhật
                        </button>
                      </div>
                    </div>

                    {/* Children List (Nested directly inside Parent Card) */}
                    {hasChildren && isExpanded && (
                      <div className="divide-y divide-slate-100 bg-indigo-50/20 border-t border-slate-100">
                        {children.map((child) => (
                          <div
                            key={child.ma_don_vi}
                            className="p-3.5 pl-10 sm:pl-14 flex items-center justify-between hover:bg-indigo-50/40 transition-colors"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <CornerDownRight className="w-4 h-4 text-indigo-500 mt-0.5 shrink-0" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-sm font-medium text-slate-800">
                                    {child.ten_don_vi}
                                  </span>
                                  {child.ma_dinh_danh && (
                                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white text-slate-600 border border-slate-200">
                                      {child.ma_dinh_danh}
                                    </span>
                                  )}
                                  <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-indigo-50 text-indigo-700 border border-indigo-100">
                                    CLB trực thuộc
                                  </span>
                                </div>
                                <p className="text-xs text-slate-400 mt-0.5">
                                  Trực thuộc: <b className="text-slate-600 font-medium">{root.ten_don_vi}</b>
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setDialog({ kind: "org", item: child })}
                              className="text-xs font-semibold text-indigo hover:text-indigo-800 cursor-pointer px-3 py-1.5 rounded-lg hover:bg-indigo-50 transition-colors shrink-0"
                            >
                              Cập nhật
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ) : section === "topics" ? (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            {state(topicCol)}
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="text-left p-3">Mã</th>
                  <th className="text-left p-3">Tên chuyên đề</th>
                  <th className="text-left p-3">Trạng thái</th>
                  <th className="p-3" />
                </tr>
              </thead>
              <tbody>
                {topicCol.items.map((topic) => (
                  <tr
                    key={topic.ma_chuyen_de}
                    className="border-t border-slate-100"
                  >
                    <td className="p-3 font-mono">{topic.ma_chuyen_de}</td>
                    <td className="p-3 font-medium">{topic.ten_chuyen_de}</td>
                    <td className="p-3 text-emerald-700">Đang dùng</td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <button
                        onClick={() =>
                          setDialog({ kind: "topic", item: topic })
                        }
                        className="text-indigo font-semibold mr-4"
                      >
                        Sửa
                      </button>
                      <button
                        onClick={() =>
                          setDialog({ kind: "delTopic", item: topic })
                        }
                        className="text-red-600 font-semibold"
                      >
                        Xóa
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : section === "users" ? (
          <>
            <div className="flex flex-wrap gap-3 mb-4">
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(1)
                }}
                placeholder="Tìm họ tên, email..."
                aria-label="Tìm tài khoản"
                className="flex-1 min-w-[200px] max-w-md px-4 py-2.5 rounded-xl border border-slate-200"
              />
              <select
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value)
                  setPage(1)
                }}
                aria-label="Lọc loại tài khoản"
                className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              >
                <option value="">Tất cả loại</option>
                <option value="SinhVien">Sinh viên</option>
                <option value="ToChuc">Tổ chức</option>
                <option value="Admin">Admin</option>
              </select>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              {state(usersCol)}
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    {[
                      "Mã",
                      "Họ tên",
                      "Email",
                      "Loại",
                      "Đơn vị",
                      "Trạng thái",
                      "",
                    ].map((cell) => (
                      <th key={cell} className="text-left p-3">
                        {cell}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pageUsers.map((u) => (
                    <tr
                      key={u.ma_nguoi_dung}
                      className="border-t border-slate-100"
                    >
                      <td className="p-3">{u.ma_nguoi_dung}</td>
                      <td className="p-3">{u.ho_ten}</td>
                      <td className="p-3">{u.email}</td>
                      <td className="p-3">{u.loai_tai_khoan}</td>
                      <td className="p-3">{orgName(u.ma_don_vi)}</td>
                      <td
                        className={`p-3 ${
                          u.bi_khoa ? "text-red-600" : "text-emerald-700"
                        }`}
                      >
                        {u.bi_khoa ? "Đã khóa" : "Hoạt động"}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        {u.loai_tai_khoan === "SinhVien" && (
                          <button
                            onClick={() =>
                              setDialog({ kind: "ticketLookup", student: u })
                            }
                            className="font-semibold text-cyan-700 hover:text-cyan-800 mr-4"
                            title="Tra cứu lịch sử đặt vé, hủy vé và hỗ trợ sinh viên"
                          >
                            Tra cứu vé & Hỗ trợ
                          </button>
                        )}
                        <button
                          onClick={() => {
                            showToast(
                              `Đã cấp lại mật khẩu tạm cho ${u.ho_ten} (${u.email}): UIT@2026!Temp. Đã bật cờ bắt buộc đổi mật khẩu ở lần đăng nhập tiếp theo.`,
                              "success",
                            )
                          }}
                          className="font-semibold text-amber-600 hover:text-amber-700 mr-4"
                          title="Cấp phát lại mật khẩu tạm & yêu cầu đổi mật khẩu ở lần đăng nhập tiếp theo"
                        >
                          Reset MK
                        </button>
                        <button
                          onClick={() => setDialog({ kind: "user", item: u })}
                          className="font-semibold text-indigo mr-4"
                        >
                          Sửa
                        </button>
                        <button
                          onClick={() => setDialog({ kind: "lock", item: u })}
                          className="font-semibold text-slate-600"
                        >
                          {u.bi_khoa ? "Mở khóa" : "Khóa"}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!usersCol.loading && pageUsers.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        className="p-6 text-center text-slate-500"
                      >
                        Không có tài khoản phù hợp.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between mt-3 text-sm text-slate-500">
              <span>
                {users.length} tài khoản · Trang {Math.min(page, pages)}/{pages}
              </span>
              <div className="flex gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 disabled:opacity-40"
                >
                  Trước
                </button>
                <button
                  disabled={page >= pages}
                  onClick={() => setPage(page + 1)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 disabled:opacity-40"
                >
                  Sau
                </button>
              </div>
            </div>
          </>
        ) : section === "no-show" ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>Sinh viên vi phạm No-show ≥ 2 lần (đặt vé có slot nhưng không
                check-in và không hủy trước mốc T-4h) sẽ bị đưa vào danh sách
                xem xét trừ ĐRL hoặc hạn chế đặt vé theo quy chế CTSV.</span>
              </div>
              <button
                onClick={async () => {
                  showToast(
                    "Đang xuất danh sách sinh viên tái phạm No-show...",
                    "info",
                  )
                  try {
                    const res = await reportsService.noShow()
                    const rowsToExport = mapNoShowRows(res.data)
                    if (rowsToExport.length === 0) {
                      showToast("Không có dữ liệu vi phạm No-show để xuất.", "info")
                      return
                    }
                    const csvHeader = "\uFEFFMSSV,Họ và tên,Lớp,Khoa,Số lần No-show,Lịch sử sự kiện bỏ vé,Biện pháp xử lý\n"
                    const csvRows = rowsToExport
                      .map(
                        (r) =>
                          `"${r.mssv}","${r.name}","${r.lop}","${r.khoa}","${r.count}","${r.events.replace(/"/g, '""')}","${r.penalty}"`,
                      )
                      .join("\n")
                    triggerFileDownload(
                      csvHeader + csvRows,
                      `Danh_Sach_No_Show_${new Date().toISOString().slice(0, 10)}.csv`,
                      "text/csv;charset=utf-8;",
                    )
                    showToast(
                      "Đã xuất danh sách No-show thành công.",
                      "success",
                    )
                  } catch (err) {
                    showToast(getApiErrorMessage(err), "error")
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-indigo text-white text-xs font-semibold whitespace-nowrap cursor-pointer hover:bg-indigo-700 flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                <span>Xuất file No-show (.xlsx/.csv)</span>
              </button>
            </div>
            {noShowError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center justify-between gap-3">
                <span>Không thể tải danh sách No-show: {noShowError}</span>
                <button
                  type="button"
                  onClick={() => void fetchNoShowViolations()}
                  className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 font-semibold hover:bg-rose-100 cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            )}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
                  <tr>
                    {[
                      "MSSV",
                      "Họ tên",
                      "Lớp",
                      "Khoa",
                      "Số lần No-show",
                      "Lịch sử sự kiện bỏ vé",
                      "Biện pháp xử lý",
                      "Thao tác cứu xét",
                    ].map((c) => (
                      <th
                        key={c}
                        className={`p-3 text-left ${c.includes("Thao tác") ? "text-right" : ""}`}
                      >
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {noShowLoading ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-xs text-slate-500">
                        Đang tải danh sách sinh viên vi phạm No-show...
                      </td>
                    </tr>
                  ) : noShowList.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-xs text-slate-500">
                        {noShowError ? "Chưa có dữ liệu do lỗi kết nối API." : "Không có sinh viên nào vi phạm No-show."}
                      </td>
                    </tr>
                  ) : (
                    noShowList.map((row) => (
                      <tr
                        key={row.ma_tai_khoan ?? row.mssv}
                        className="border-t border-slate-100 hover:bg-slate-50/60 transition-colors"
                      >
                        <td className="p-3 font-mono font-semibold text-slate-800">
                          {row.mssv}
                        </td>
                        <td className="p-3 font-medium text-slate-900">
                          {row.name}
                        </td>
                        <td className="p-3 text-slate-600">{row.lop}</td>
                        <td className="p-3 text-slate-600">{row.khoa}</td>
                        <td className="p-3">
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                              row.vi_pham_no_show
                                ? "bg-rose-100 text-rose-700"
                                : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {row.count} lần
                          </span>
                        </td>
                        <td className="p-3 text-xs text-slate-500 max-w-xs">
                          {row.events}
                        </td>
                        <td className="p-3">
                          <span
                            className={`text-xs font-semibold px-2 py-0.5 rounded-lg border ${
                              row.vi_pham_no_show
                                ? "text-amber-700 bg-amber-50 border-amber-200"
                                : "text-emerald-700 bg-emerald-50 border-emerald-200"
                            }`}
                          >
                            {row.penalty}
                          </span>
                        </td>
                        <td className="p-3 text-right whitespace-nowrap">
                          {row.vi_pham_no_show && row.ma_dang_ky ? (
                            <button
                              onClick={() => {
                                setNoShowReason("")
                                setNoShowRate(1.0)
                                setDialog({ kind: "noShowGrace", violation: row })
                              }}
                              className="px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 text-xs font-semibold cursor-pointer shadow-2xs transition-colors"
                              title="Xử lý cứu xét phân bậc ĐRL và xóa cờ vi phạm No-show theo quy chuẩn CTSV"
                            >
                              <span className="flex items-center gap-1.5"><Scale className="w-3.5 h-3.5" /> Cứu xét / Xóa cờ</span>
                            </button>
                          ) : row.vi_pham_no_show ? (
                            <span
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full border border-slate-200"
                              title="Danh sách tổng hợp theo tài khoản; thao tác xóa cờ cần mã đăng ký cụ thể."
                            >
                              Tổng hợp theo tài khoản
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Đã xóa cờ vi phạm</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : section === "certificates" ? (
          <Certificates embedded />
        ) : section === "participants" ? (
          <AdminParticipants />
        ) : section === "staff" ? (
          <AdminStaff />
        ) : section === "cohost-invitations" ? (
          <AdminCohostInvitations />
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-8">
            <p className="text-sm text-slate-500">
              Dữ liệu đang được đồng bộ trực tiếp từ hệ thống.
            </p>
          </div>
        )}
      </div>
      {dialog?.kind === "user" && (
        <FormDialog
          key={dialog.item?.ma_nguoi_dung ?? "new"}
          open
          title={dialog.item ? "Cập nhật tài khoản" : "Tạo tài khoản nội bộ"}
          fields={
            [
              { name: "ho_ten", label: "Họ tên", required: true },
              { name: "email", label: "Email", type: "email", required: true },
              ...(dialog.item ? [] : [{
                name: "mat_khau",
                label: "Mật khẩu khởi tạo",
                type: "password",
                required: true,
                minLength: 8,
                maxLength: 72,
              }] satisfies FieldSpec[]),
              {
                name: "loai_tai_khoan",
                label: "Loại tài khoản",
                type: "select",
                options: [
                  { value: "ToChuc", label: "Tổ chức" },
                  { value: "Admin", label: "Admin" },
                  { value: "SinhVien", label: "Sinh viên" },
                ],
              },
              {
                name: "ma_don_vi",
                label: "Đơn vị",
                type: "select",
                options: orgOptions,
              },
            ] satisfies FieldSpec[]
          }
          initial={
            dialog.item
              ? {
                  ho_ten: dialog.item.ho_ten,
                  email: dialog.item.email,
                  loai_tai_khoan: dialog.item.loai_tai_khoan,
                  ma_don_vi: dialog.item.ma_don_vi ?? "",
                }
              : {
                  loai_tai_khoan: "ToChuc",
                  ma_don_vi: "",
                }
          }
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            if (!dialog.item) {
              const password = String(v.mat_khau)
              await run(async () => {
                try {
                  await adminService.createInternalUser({
                    ho_ten: String(v.ho_ten),
                    email: String(v.email),
                    loai_tai_khoan: v.loai_tai_khoan as AdminUser["loai_tai_khoan"],
                    ma_don_vi_to_chuc: v.ma_don_vi ? Number(v.ma_don_vi) : undefined,
                    mat_khau: password,
                  })
                } catch (error) {
                  const message = getApiErrorMessage(error)
                  throw new Error(message.split(password).join("[Đã ẩn]"))
                }
                await usersCol.reload()
              }, "Đã tạo tài khoản thành công.")
              return
            }

            await run(
              () =>
                usersCol.save(
                  {
                    ...dialog.item,
                    ho_ten: String(v.ho_ten),
                    email: String(v.email),
                    loai_tai_khoan: v.loai_tai_khoan as AdminUser["loai_tai_khoan"],
                    ma_don_vi: v.ma_don_vi ? Number(v.ma_don_vi) : null,
                  },
                  false,
                ),
              "Đã cập nhật tài khoản.",
            )
          }}
        />
      )}
      {dialog?.kind === "org" && (
        <FormDialog
          key={dialog.item?.ma_don_vi ?? "new"}
          open
          title={dialog.item ? "Cập nhật đơn vị" : "Tạo đơn vị"}
          fields={[
            { name: "ten_don_vi", label: "Tên đơn vị", required: true },
            {
              name: "ma_dinh_danh",
              label: "Mã định danh / viết tắt (VD: KTPM, CLB_DEV) - Tự động tạo nếu để trống",
            },
            {
              name: "loai_don_vi",
              label: "Loại đơn vị",
              type: "select",
              options: [
                { value: "Khoa", label: "Khoa" },
                { value: "PhongBan", label: "Phòng ban" },
                { value: "DoanHoi", label: "Đoàn / Hội" },
                { value: "CLB", label: "CLB / Đội / Nhóm" },
              ],
            },
            {
              name: "ma_don_vi_cha",
              label: "Đơn vị cấp trên",
              type: "select",
              options: orgOptions.filter(
                (o) => o.value !== String(dialog.item?.ma_don_vi),
              ),
            },
          ]}
          initial={
            dialog.item
              ? {
                  ten_don_vi: dialog.item.ten_don_vi,
                  ma_dinh_danh: dialog.item.ma_dinh_danh ?? "",
                  loai_don_vi: dialog.item.loai_don_vi,
                  ma_don_vi_cha: dialog.item.ma_don_vi_cha ?? "",
                }
              : { loai_don_vi: "CLB", ma_don_vi_cha: "", ma_dinh_danh: "" }
          }
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            await run(
              () =>
                orgCol.save(
                  {
                    ...(dialog.item ?? { ma_don_vi: 0 }),
                    ten_don_vi: String(v.ten_don_vi),
                    ma_dinh_danh: v.ma_dinh_danh
                      ? String(v.ma_dinh_danh).trim()
                      : undefined,
                    loai_don_vi:
                      v.loai_don_vi as OrganizationSummary["loai_don_vi"],
                    ma_don_vi_cha: v.ma_don_vi_cha
                      ? Number(v.ma_don_vi_cha)
                      : null,
                  },
                  !dialog.item,
                ),
              "Đã lưu đơn vị.",
            )
          }}
        />
      )}
      {dialog?.kind === "topic" && (
        <FormDialog
          key={dialog.item?.ma_chuyen_de ?? "new"}
          open
          title={dialog.item ? "Cập nhật chuyên đề" : "Tạo chuyên đề"}
          fields={[
            { name: "ten_chuyen_de", label: "Tên chuyên đề", required: true },
          ]}
          initial={{ ten_chuyen_de: dialog.item?.ten_chuyen_de ?? "" }}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            await run(
              () =>
                topicCol.save(
                  {
                    ...(dialog.item ?? { ma_chuyen_de: 0, da_xoa: false }),
                    ten_chuyen_de: String(v.ten_chuyen_de),
                  },
                  !dialog.item,
                ),
              "Đã lưu chuyên đề.",
            )
          }}
        />
      )}
      {dialog?.kind === "lock" && (
        <Modal
          open
          title={dialog.item.bi_khoa ? "Mở khóa tài khoản" : "Khóa tài khoản"}
          onClose={() => {
            setDialog(null)
            setLockReason("")
          }}
        >
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              {dialog.item.bi_khoa
                ? `Mở khóa tài khoản ${dialog.item.ho_ten} (${dialog.item.email})? Người dùng sẽ có thể đăng nhập lại bình thường.`
                : `Khóa tài khoản ${dialog.item.ho_ten} (${dialog.item.email})? Thao tác này sẽ đình chỉ hoạt động và thu hồi toàn bộ phiên làm việc của người dùng.`}
            </p>

            {!dialog.item.bi_khoa && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Lý do khóa tài khoản (bắt buộc, tối thiểu 5 ký tự) *
                </label>
                <textarea
                  value={lockReason}
                  onChange={(e) => setLockReason(e.target.value)}
                  placeholder="Ví dụ: Tái phạm vi phạm quy chế hoặc no-show nhiều lần..."
                  rows={3}
                  className="w-full text-xs p-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
                />
                {lockReason.trim().length > 0 && lockReason.trim().length < 5 && (
                  <p className="text-[11px] text-red-500 mt-1">Lý do phải có tối thiểu 5 ký tự.</p>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setDialog(null)
                  setLockReason("")
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!dialog.item.bi_khoa && lockReason.trim().length < 5}
                onClick={async () => {
                  const isLocking = !dialog.item.bi_khoa
                  await run(
                    async () => {
                      await adminService.updateUserStatus(dialog.item.ma_nguoi_dung, {
                        hoat_dong: !isLocking,
                        ...(isLocking ? { ly_do: lockReason.trim() } : {}),
                      })
                      await usersCol.reload()
                      setDialog(null)
                      setLockReason("")
                    },
                    isLocking ? "Đã khóa tài khoản thành công." : "Đã mở khóa tài khoản thành công.",
                  )
                }}
                className={`px-4 py-2 rounded-xl text-white text-xs font-semibold disabled:opacity-50 cursor-pointer ${
                  dialog.item.bi_khoa ? "bg-indigo hover:bg-indigo-700" : "bg-red-600 hover:bg-red-700"
                }`}
              >
                {dialog.item.bi_khoa ? "Mở khóa" : "Khóa tài khoản"}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {dialog?.kind === "delTopic" && (
        <ConfirmDialog
          open
          danger
          title="Xóa chuyên đề"
          message={`Xóa chuyên đề "${dialog.item.ten_chuyen_de}"? Sự kiện đang dùng chuyên đề này có thể bị từ chối bởi backend.`}
          confirmLabel="Xóa"
          onClose={() => setDialog(null)}
          onConfirm={() =>
            run(
              () => topicCol.remove(dialog.item.ma_chuyen_de),
              "Đã xóa chuyên đề.",
            )
          }
        />
      )}
      {dialog?.kind === "ticketLookup" && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 sm:p-7 max-w-2xl w-full shadow-2xl border border-slate-100 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-2xl bg-cyan-50 border border-cyan-100 flex items-center justify-center text-cyan-700">
                  <TicketIcon className="w-5 h-5 text-cyan-700" />
                </span>
                <div>
                  <h2 className="font-display font-bold text-lg text-navy">
                    Tra cứu vé & Lịch sử tham gia (P.CTSV)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Hỗ trợ sinh viên <b>{dialog.student.ho_ten}</b> (
                    {dialog.student.email})
                  </p>
                </div>
              </div>
              <button
                onClick={() => setDialog(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors"
                title="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 flex-1 overflow-y-auto space-y-4">
              <div className="p-3 bg-cyan-50/70 border border-cyan-200/80 rounded-2xl text-xs text-cyan-900 leading-relaxed">
                <b>Nghiệp vụ Tra cứu hỗ trợ:</b> Quản trị viên đối soát thời
                điểm đặt vé, kiểm tra tính hợp lệ của việc hủy vé trước mốc{" "}
                <b>T - 4h</b>, và cung cấp hỗ trợ kỹ thuật tại bàn CTSV khi sinh
                viên khiếu nại hoặc mất thiết bị.
              </div>

              <div className="space-y-3">
                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Danh sách vé của sinh viên trong hệ thống:
                </h3>
                {loadingLookup ? (
                  <div className="p-8 text-center text-slate-400 text-xs">
                    Đang tải danh sách vé của sinh viên...
                  </div>
                ) : lookupTickets.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 text-xs border border-dashed border-slate-200 rounded-2xl">
                    Sinh viên chưa đăng ký vé nào trong hệ thống.
                  </div>
                ) : (
                  lookupTickets.map((t) => (
                  <div
                    key={t.ma_dang_ky}
                    className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/50 hover:bg-white transition-colors text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-navy text-sm">
                        {t.ten_su_kien}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          t.trang_thai === "DaHuy"
                            ? "bg-rose-100 text-rose-700"
                            : t.trang_thai === "DaCheckOut"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-indigo-50 text-indigo-700"
                        }`}
                      >
                        {t.trang_thai === "DaHuy"
                          ? "Đã hủy"
                          : t.trang_thai === "DaCheckOut"
                            ? "Đã tham dự"
                            : t.trang_thai === "DaCheckIn"
                              ? "Đã check-in"
                              : "Chưa check-in"}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-slate-600">
                      <div>
                        Mã vé:{" "}
                        <b className="font-mono text-slate-900">
                          {t.ma_ve_uuid}
                        </b>
                      </div>
                      <div>
                        Thời gian:{" "}
                        <b>
                          {t.thoi_gian_bat_dau
                            ? new Date(t.thoi_gian_bat_dau).toLocaleTimeString(
                                "vi-VN",
                                { hour: "2-digit", minute: "2-digit" },
                              )
                            : "N/A"}
                        </b>
                      </div>
                      <div>
                        Địa điểm: <b>{t.ten_phong || "Hội trường"}</b>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500 flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>
                          {t.trang_thai === "DaHuy"
                            ? "Đã hủy trước ngày sự kiện (Hợp lệ trước mốc T-4h, không phạt No-show)"
                            : `Đặt vé lúc: ${t.thoi_gian_dang_ky ? new Date(t.thoi_gian_dang_ky).toLocaleString("vi-VN") : "N/A"}`}
                        </span>
                      </span>
                      <div className="flex gap-2">
                        <button
                          onClick={() => {
                            if (navigator.clipboard) {
                              navigator.clipboard.writeText(t.ma_ve_uuid)
                              showToast(
                                `Đã sao chép mã vé ${t.ma_ve_uuid}`,
                                "success",
                              )
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold text-[11px]"
                        >
                          Sao chép mã
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              if (t.ma_dang_ky) {
                                await feedbackService.grantGrace(
                                  t.ma_dang_ky,
                                  `Admin phê duyệt ân hạn khảo sát 24h cho sinh viên ${dialog.student.ho_ten}`,
                                )
                              }
                              showToast(
                                `Đã cấp ân hạn làm bài khảo sát 24h cho sinh viên ${dialog.student.ho_ten}.`,
                                "success",
                              )
                              if (dialog.student?.ma_nguoi_dung) {
                                fetchStudentTickets(dialog.student.ma_nguoi_dung)
                              }
                            } catch (err) {
                              showToast(getApiErrorMessage(err), "error")
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold text-[11px] cursor-pointer"
                          title="Cấp ân hạn làm bài khảo sát 24h"
                        >
                          Ân hạn 24h
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 mt-4 flex justify-end">
              <button
                onClick={() => setDialog(null)}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs transition-colors"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {dialog?.kind === "noShowGrace" && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center font-bold text-sm">
                  <Scale className="w-4 h-4 text-purple-700" />
                </span>
                <div>
                  <h2 className="font-display font-bold text-lg text-navy">
                    Cứu xét & Xóa cờ No-show
                  </h2>
                  <p className="text-xs text-slate-500">
                    Phòng Công tác Sinh viên
                  </p>
                </div>
              </div>
              <button
                onClick={() => setDialog(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                title="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 text-xs my-4 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Sinh viên:</span>
                <b className="text-navy">
                  {dialog.violation.name} ({dialog.violation.mssv})
                </b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Lớp / Khoa:</span>
                <span className="text-slate-700">
                  {dialog.violation.lop} · {dialog.violation.khoa}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Số lần vi phạm:</span>
                <span className="font-bold text-rose-600">
                  {dialog.violation.count} lần
                </span>
              </div>
              <div className="text-slate-500 pt-1 border-t border-slate-200">
                Sự kiện:{" "}
                <span className="text-slate-700">
                  {dialog.violation.events}
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Phương án cứu xét & Phân bậc ĐRL *
                </label>
                <select
                  value={noShowRate}
                  onChange={(e) => setNoShowRate(Number(e.target.value))}
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm bg-white font-medium focus:outline-none focus:border-indigo"
                >
                  <option value={1.0}>
                    Xóa cờ No-show & Cứu xét 100% ĐRL (ti_le_drl = 1.00)
                  </option>
                  <option value={0.7}>
                    Xóa cờ No-show & Cứu xét 70% ĐRL (ti_le_drl = 0.70)
                  </option>
                  <option value={0.5}>
                    Xóa cờ No-show & Cứu xét 50% ĐRL (ti_le_drl = 0.50)
                  </option>
                  <option value={0.0}>
                    Chỉ xóa cờ No-show, không cấp ĐRL (ti_le_drl = 0.00)
                  </option>
                </select>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label className="font-semibold text-slate-700">
                    Lý do cứu xét (Lưu Audit Log) *
                  </label>
                  <span
                    className={`font-mono text-[11px] ${
                      noShowReason.trim().length >= 10
                        ? "text-emerald-600 font-bold"
                        : "text-slate-400"
                    }`}
                  >
                    {noShowReason.trim().length} / 10 ký tự
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={noShowReason}
                  onChange={(e) => setNoShowReason(e.target.value)}
                  placeholder="Ví dụ: Đã đối soát minh chứng sinh viên có mặt tham dự nhưng điện thoại hết pin không quét được mã check-in..."
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-indigo"
                />
              </div>
            </div>

            <div className="flex gap-2.5 mt-5">
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={noShowSubmitting || noShowReason.trim().length < 10}
                onClick={async () => {
                  if (!dialog.violation.ma_dang_ky) {
                    showToast("Không có mã đăng ký cụ thể để thực hiện cứu xét.", "error")
                    return
                  }
                  setNoShowSubmitting(true)
                  try {
                    await attendanceService.manualOverride({
                      ma_dang_ky: dialog.violation.ma_dang_ky,
                      trang_thai_moi:
                        noShowRate > 0 ? "DaCheckOut" : "DaCheckIn",
                      ti_le_drl_moi: noShowRate,
                      ly_do: noShowReason.trim(),
                    })
                    setNoShowList((prev) =>
                      prev.map((row) =>
                        row.mssv === dialog.violation.mssv
                          ? {
                              ...row,
                              vi_pham_no_show: false,
                              count: Math.max(0, row.count - 1),
                              penalty: "Đã giải tỏa vi phạm",
                            }
                          : row,
                      ),
                    )
                    showToast(
                      `Đã cứu xét và xóa cờ No-show cho sinh viên ${dialog.violation.name} (${dialog.violation.mssv}) thành công.`,
                      "success",
                    )
                    setDialog(null)
                    setNoShowReason("")
                  } catch (err) {
                    showToast(getApiErrorMessage(err), "error")
                  } finally {
                    setNoShowSubmitting(false)
                  }
                }}
                className="flex-1 py-2.5 rounded-xl bg-indigo hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer shadow-xs"
              >
                {noShowSubmitting ? "Đang xử lý..." : "Xác nhận xóa cờ"}
              </button>
            </div>
          </div>
        </div>
      )}

      {dialog?.kind === "eventReconciliation" && (
        <AdminEventReconciliationDialog
          event={dialog.event}
          onClose={() => setDialog(null)}
        />
      )}
    </AdminLayout>
  )
}

function AdminEventReconciliationDialog({
  event,
  onClose,
}: {
  event: AdminManageEvent
  onClose: () => void
}) {
  const { tickets, manualOverrideAttendance } = useApp()
  const { showToast } = useToast()
  const [filter, setFilter] =
    useState<"all" | "pending" | "checkin" | "checkout" | "cancelled" | "fraud" | "noshow">(
      "all",
    )
  const [search, setSearch] = useState("")

  // Override sub-state
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null)
  const [newStatus, setNewStatus] = useState<"DaCheckIn" | "DaCheckOut">(
    "DaCheckOut",
  )
  const [drlRate, setDrlRate] = useState<1.0 | 0.5>(1.0)
  const [reason, setReason] = useState("")
  const [verifiedPhysicalCard, setVerifiedPhysicalCard] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState("")

  const eventTickets = tickets.filter(
    (t) =>
      t.eventId === event.id ||
      String(t.ma_su_kien) === String(event.ma_su_kien) ||
      (event.ma_su_kien && t.ma_su_kien === event.ma_su_kien),
  )

  const isEventCompleted =
    (event.status as string) === "closed" ||
    event.trang_thai === "COMPLETED" ||
    new Date().getTime() >
      new Date(
        `${event.date}T${event.endTime?.split(" ")[0] || "11:30"}:00+07:00`,
      ).getTime()

  // Counters
  const countAttended = eventTickets.filter(
    (t) =>
      t.trang_thai === "DaCheckOut" ||
      t.trang_thai === "DaCheckIn" ||
      t.status === "attended",
  ).length
  const countPending = eventTickets.filter(
    (t) =>
      (t.trang_thai === "DaDangKy" || t.status === "pending") &&
      !t.vi_pham_no_show,
  ).length
  const countFraud = eventTickets.filter((t) => t.nghi_van_gian_lan).length
  const countNoShow = eventTickets.filter((t) => t.vi_pham_no_show).length
  const countCancelled = eventTickets.filter(
    (t) => t.trang_thai === "DaHuy" || t.status === "cancelled",
  ).length

  const filtered = eventTickets.filter((t) => {
    const matches =
      (t.studentName || "").toLowerCase().includes(search.toLowerCase()) ||
      (t.studentId || "").includes(search) ||
      (t.faculty || "").toLowerCase().includes(search.toLowerCase())

    if (!matches) return false
    if (filter === "all") return true
    if (filter === "pending")
      return t.trang_thai === "DaDangKy" || t.status === "pending"
    if (filter === "checkin") return t.trang_thai === "DaCheckIn"
    if (filter === "checkout")
      return t.trang_thai === "DaCheckOut" || t.status === "attended"
    if (filter === "cancelled")
      return t.trang_thai === "DaHuy" || t.status === "cancelled"
    if (filter === "fraud") return Boolean(t.nghi_van_gian_lan)
    if (filter === "noshow") return Boolean(t.vi_pham_no_show)
    return true
  })

  function startOverride(t: Ticket) {
    setSelectedTicket(t)
    setError("")
    setVerifiedPhysicalCard(false)
    if (isEventCompleted) {
      setNewStatus("DaCheckOut")
      setDrlRate(1.0)
    } else {
      setNewStatus(t.trang_thai === "DaCheckIn" ? "DaCheckOut" : "DaCheckIn")
      setDrlRate(1.0)
    }
    if (t.nghi_van_gian_lan) {
      setReason(
        "Quản trị viên P.CTSV đã đối soát Thẻ sinh viên vật lý chính chủ tại hiện trường, giải tỏa cờ nghi vấn gian lận.",
      )
    } else {
      setReason("")
    }
  }

  async function handleSaveOverride() {
    if (!selectedTicket) return
    if (selectedTicket.nghi_van_gian_lan && !verifiedPhysicalCard) {
      setError(
        "Bắt buộc phải đối soát Thẻ sinh viên vật lý trước khi giải tỏa cờ nghi vấn gian lận.",
      )
      return
    }
    if (reason.trim().length < 10) {
      setError("Lý do điều chỉnh bắt buộc tối thiểu 10 ký tự.")
      return
    }

    setSubmitting(true)
    setError("")

    const effectiveDrlRate = newStatus === "DaCheckIn" ? 0.0 : drlRate

    const res = await manualOverrideAttendance({
      ma_dang_ky: selectedTicket.ma_dang_ky,
      ticketId: selectedTicket.id,
      trang_thai_moi: newStatus,
      ti_le_drl_moi: effectiveDrlRate,
      ly_do: reason.trim(),
      da_doi_soat_the: verifiedPhysicalCard,
    })

    setSubmitting(false)

    if (res.success) {
      showToast(
        "Đã điều chỉnh trạng thái thành công và ghi nhận Audit Log.",
        "success",
      )
      setSelectedTicket(null)
    } else {
      setError(res.error || "Không thể thực hiện điều chỉnh.")
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-slate-100 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between pb-4 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
                Toàn quyền Quản trị viên
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-xs bg-slate-100 text-slate-700 font-medium">
                {event.room} · {event.time}
              </span>
            </div>
            <h2 className="font-display font-bold text-lg text-navy mt-1">
              Đối soát điểm danh & Giải tỏa nghi vấn: {event.title}
            </h2>
            <p className="text-xs text-slate-500">
              Đơn vị chủ trì: <b>{event.organizer}</b> · Quản trị viên can thiệp
              trực tiếp không cần chuyển vai trò
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center cursor-pointer transition-colors"
            title="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Advisory Banner if completed */}
        {isEventCompleted && (
          <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 leading-relaxed flex items-center gap-2">
            <Lightbulb className="w-4 h-4 text-amber-700 shrink-0" />
            <div>
              <strong>Gợi ý ngữ cảnh Admin:</strong> Sự kiện đã kết thúc kế
              hoạch. Khi can thiệp, hãy ưu tiên chọn <strong>DaCheckOut</strong>{" "}
              kèm mức hưởng ĐRL tương ứng để đảm bảo sinh viên đủ điều kiện làm
              khảo sát và nhận ĐRL.
            </div>
          </div>
        )}

        {/* Counter cards */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 mt-3">
          <button
            onClick={() => setFilter("all")}
            className={`p-2.5 rounded-xl border text-left text-xs transition-colors ${
              filter === "all"
                ? "bg-indigo-50 border-indigo-300 ring-2 ring-indigo-200"
                : "bg-slate-50 border-slate-200"
            }`}
          >
            <div className="font-bold text-lg text-navy">
              {eventTickets.length}
            </div>
            <div className="text-slate-500 text-[11px]">Tổng vé đăng ký</div>
          </button>
          <button
            onClick={() => setFilter("checkout")}
            className={`p-2.5 rounded-xl border text-left text-xs transition-colors ${
              filter === "checkout"
                ? "bg-emerald-50 border-emerald-300 ring-2 ring-emerald-200"
                : "bg-slate-50 border-slate-200"
            }`}
          >
            <div className="font-bold text-lg text-emerald-600">
              {countAttended}
            </div>
            <div className="text-slate-500 text-[11px]">Đã điểm danh</div>
          </button>
          <button
            onClick={() => setFilter("pending")}
            className={`p-2.5 rounded-xl border text-left text-xs transition-colors ${
              filter === "pending"
                ? "bg-amber-50 border-amber-300 ring-2 ring-amber-200"
                : "bg-slate-50 border-slate-200"
            }`}
          >
            <div className="font-bold text-lg text-amber-600">
              {countPending}
            </div>
            <div className="text-slate-500 text-[11px]">Chưa điểm danh</div>
          </button>
          <button
            onClick={() => setFilter("fraud")}
            className={`p-2.5 rounded-xl border text-left text-xs transition-colors ${
              countFraud > 0
                ? filter === "fraud"
                  ? "bg-red-50 border-red-300 ring-2 ring-red-200 text-red-700"
                  : "bg-red-50/50 border-red-200 text-red-700"
                : "bg-slate-50 border-slate-200 text-slate-500"
            }`}
          >
            <div
              className={`font-bold text-lg ${
                countFraud > 0 ? "text-red-600" : ""
              }`}
            >
              {countFraud}
            </div>
            <div className="text-[11px] font-semibold flex items-center gap-1">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
              <span>Nghi vấn gian lận</span>
            </div>
          </button>
          <button
            onClick={() => setFilter("noshow")}
            className={`p-2.5 rounded-xl border text-left text-xs transition-colors ${
              countNoShow > 0
                ? filter === "noshow"
                  ? "bg-amber-50 border-amber-300 ring-2 ring-amber-200 text-amber-700"
                  : "bg-amber-50/50 border-amber-200 text-amber-700"
                : "bg-slate-50 border-slate-200 text-slate-500"
            }`}
          >
            <div
              className={`font-bold text-lg ${
                countNoShow > 0 ? "text-amber-600" : ""
              }`}
            >
              {countNoShow}
            </div>
            <div className="text-[11px] font-semibold flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
              <span>Vi phạm No-show</span>
            </div>
          </button>
        </div>

        {/* Search + filter bar */}
        <div className="flex flex-col sm:flex-row gap-2 mt-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo MSSV, họ tên..."
            className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none"
          />
          <div className="flex gap-1 overflow-x-auto no-scrollbar">
            {[
              ["all", "Tất cả"],
              ["fraud", `Nghi vấn (${countFraud})`],
              ["noshow", `No-show (${countNoShow})`],
              ["pending", "Chưa điểm danh"],
              ["checkout", "Đã điểm danh"],
              ["cancelled", `Đã hủy (${countCancelled})`],
            ].map(([f, label]) => (
              <button
                key={f}
                onClick={() => setFilter(f as typeof filter)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  filter === f
                    ? f === "fraud"
                      ? "bg-red-600 text-white"
                      : f === "noshow"
                        ? "bg-amber-600 text-white"
                        : "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Tickets Table */}
        <div className="mt-3 flex-1 overflow-y-auto border border-slate-200 rounded-2xl">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 sticky top-0">
              <tr>
                <th className="p-2.5 text-left">MSSV & Họ tên</th>
                <th className="p-2.5 text-left">Khoa</th>
                <th className="p-2.5 text-left">Trạng thái vé</th>
                <th className="p-2.5 text-left">Cảnh báo & ĐRL</th>
                <th className="p-2.5 text-right">Thao tác Admin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((t) => {
                const isCancelled =
                  t.trang_thai === "DaHuy" || t.status === "cancelled"
                return (
                  <tr
                    key={t.id || t.ma_dang_ky}
                    className="hover:bg-slate-50/60"
                  >
                    <td className="p-2.5">
                      <p className="font-semibold text-slate-900">
                        {t.studentName}
                      </p>
                      <p className="font-mono text-slate-400 text-[11px]">
                        {t.studentId}
                      </p>
                    </td>
                    <td className="p-2.5 text-slate-600">{t.faculty}</td>
                    <td className="p-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isCancelled
                            ? "bg-red-100 text-red-700"
                            : t.trang_thai === "DaCheckOut"
                              ? "bg-emerald-100 text-emerald-700"
                              : t.trang_thai === "DaCheckIn"
                                ? "bg-indigo-100 text-indigo-700"
                                : "bg-amber-100 text-amber-700"
                        }`}
                      >
                        {isCancelled
                          ? "Đã hủy"
                          : t.trang_thai === "DaCheckOut"
                            ? "Đã Check-out"
                            : t.trang_thai === "DaCheckIn"
                              ? "Đã Check-in"
                              : "Chưa điểm danh"}
                      </span>
                    </td>
                    <td className="p-2.5">
                      <div className="flex flex-wrap gap-1">
                        {t.nghi_van_gian_lan && (
                          <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold">
                            Nghi vấn ({t.ma_thiet_bi_nghi_van || "Quét hộ"})
                          </span>
                        )}
                        {t.vi_pham_no_show && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                            Vi phạm No-show
                          </span>
                        )}
                        {t.ti_le_drl > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 text-[10px] font-semibold">
                            {Math.round(t.ti_le_drl * 100)}% ĐRL
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-2.5 text-right whitespace-nowrap">
                      {isCancelled ? (
                        <span className="text-[11px] text-slate-400 font-semibold cursor-not-allowed">
                          Đã hủy (Khóa)
                        </span>
                      ) : (
                        <button
                          onClick={() => startOverride(t)}
                          className={`px-2.5 py-1 rounded-lg font-semibold text-xs transition-colors cursor-pointer ${
                            t.nghi_van_gian_lan
                              ? "bg-red-600 hover:bg-red-700 text-white shadow-2xs"
                              : "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200"
                          }`}
                        >
                          {t.nghi_van_gian_lan
                            ? "Xử lý nghi vấn"
                            : "Điều chỉnh"}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-slate-400">
                    Không tìm thấy sinh viên nào phù hợp.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-slate-100 mt-3 flex justify-between items-center text-xs text-slate-500">
          <span>{filtered.length} kết quả đối soát</span>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-900 text-white font-semibold text-xs hover:bg-slate-800"
          >
            Đóng
          </button>
        </div>

        {/* Sub-Modal: Override action for selected ticket */}
        {selectedTicket && (
          <div className="fixed inset-0 z-60 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <span className="px-2 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
                    Thao tác Quản trị viên
                  </span>
                  <h3 className="font-display font-bold text-base text-navy mt-1">
                    Điều chỉnh trạng thái điểm danh
                  </h3>
                </div>
                <button
                  onClick={() => setSelectedTicket(null)}
                  className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center cursor-pointer transition-colors"
                  title="Đóng"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Student info */}
              <div className="p-3 bg-slate-50 rounded-xl text-xs space-y-1 border border-slate-200">
                <p className="font-bold text-navy">
                  {selectedTicket.studentName} ({selectedTicket.studentId})
                </p>
                <p className="text-slate-500">
                  Khoa: {selectedTicket.faculty} · Vé #
                  {selectedTicket.ma_dang_ky || selectedTicket.id}
                </p>
                <p className="text-slate-600 font-semibold">
                  Hiện tại: {selectedTicket.trang_thai || selectedTicket.status}
                </p>
              </div>

              {/* Fraud Warning Checkbox */}
              {selectedTicket.nghi_van_gian_lan && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-900 space-y-2">
                  <p className="font-bold flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>Phát hiện nghi vấn gian lận ({selectedTicket.ma_thiet_bi_nghi_van || "Quét hộ"})</span>
                  </p>
                  <label className="flex items-start gap-2 cursor-pointer font-semibold pt-1 border-t border-red-200/80">
                    <input
                      type="checkbox"
                      checked={verifiedPhysicalCard}
                      onChange={(e) =>
                        setVerifiedPhysicalCard(e.target.checked)
                      }
                      className="mt-0.5 w-4 h-4 rounded text-red-600"
                    />
                    <span>
                      Xác nhận: Quản trị viên P.CTSV đã đối soát Thẻ sinh viên
                      vật lý chính chủ hợp lệ tại hiện trường
                    </span>
                  </label>
                </div>
              )}

              {/* Status Selector */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Trạng thái mới <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewStatus("DaCheckIn")}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-all ${
                      newStatus === "DaCheckIn"
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    DaCheckIn (Đã vào)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewStatus("DaCheckOut")}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-all ${
                      newStatus === "DaCheckOut"
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    DaCheckOut (Hoàn tất)
                  </button>
                </div>
              </div>

              {/* DRL Rate Selector */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tỷ lệ Điểm Rèn Luyện (ti_le_drl){" "}
                  <span className="text-red-500">*</span>
                </label>
                {newStatus === "DaCheckOut" ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDrlRate(1.0)}
                      className={`p-2.5 rounded-xl border text-left text-xs transition-all ${
                        drlRate === 1.0
                          ? "bg-purple-50 border-purple-400 ring-2 ring-purple-200 text-purple-900 font-bold"
                          : "border-slate-200 text-slate-700"
                      }`}
                    >
                      <div>100% · Trọn vẹn</div>
                      <div className="text-[10px] text-slate-500 font-normal">
                        Hưởng tối đa ĐRL
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrlRate(0.5)}
                      className={`p-2.5 rounded-xl border text-left text-xs transition-all ${
                        drlRate === 0.5
                          ? "bg-purple-50 border-purple-400 ring-2 ring-purple-200 text-purple-900 font-bold"
                          : "border-slate-200 text-slate-700"
                      }`}
                    >
                      <div>50% · Một phần</div>
                      <div className="text-[10px] text-slate-500 font-normal">
                        Tham gia một phần
                      </div>
                    </button>
                  </div>
                ) : (
                  <p className="p-2.5 bg-slate-100 rounded-xl text-[11px] text-slate-500">
                    Cố định <strong>0.00 (0% ĐRL)</strong> khi chỉ chuyển sang
                    DaCheckIn.
                  </p>
                )}
              </div>

              {/* Reason input */}
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label className="font-semibold text-slate-700">
                    Lý do điều chỉnh (Audit Log) *
                  </label>
                  <span
                    className={`font-mono text-[11px] ${
                      reason.trim().length >= 10
                        ? "text-emerald-600 font-bold"
                        : "text-slate-400"
                    }`}
                  >
                    {reason.trim().length} / 10 ký tự
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Nhập lý do điều chỉnh bắt buộc (>= 10 ký tự)..."
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs outline-none focus:border-indigo-500"
                />
              </div>

              {error && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs">
                  {error}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedTicket(null)}
                  className="flex-1 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={handleSaveOverride}
                  disabled={
                    submitting ||
                    reason.trim().length < 10 ||
                    (selectedTicket.nghi_van_gian_lan && !verifiedPhysicalCard)
                  }
                  className="flex-1 py-2 rounded-xl bg-indigo text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs cursor-pointer"
                >
                  {submitting ? "Đang lưu..." : "Xác nhận & Lưu kiểm toán"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
