import type { Role } from "../App"

export interface DemoAccount {
  role: Role
  roles?: Role[]
  label: string
  email: string
  password: string
  desc: string
  initials: string
}

// Demo authentication is handled entirely by the offline adapter.
const DEMO_PASSWORD = "demo-fixture-only"

export const demoAccounts: DemoAccount[] = [
  // --- SINH VIÊN / CTV ---
  {
    role: "student",
    label: "Sinh viên mẫu (22520001)",
    email: "22520001@gm.uit.edu.vn",
    password: DEMO_PASSWORD,
    desc: "Tài khoản sinh viên UIT · Khám phá sự kiện, đăng ký vé, DRL",
    initials: "SV",
  },
  {
    role: "student",
    label: "Sinh viên · CTV soát vé (22521999)",
    email: "22521999@gm.uit.edu.vn",
    password: DEMO_PASSWORD,
    desc: "Tài khoản CTV có quyền soát vé và điểm danh qua QR Scanner",
    initials: "CTV",
  },

  // --- BAN TỔ CHỨC ---
  {
    role: "organizer",
    label: "CLB WebDev UIT (webdev@uit.edu.vn)",
    email: "webdev@uit.edu.vn",
    password: DEMO_PASSWORD,
    desc: "Ban Chủ nhiệm CLB WebDev UIT · Quản lý sự kiện, vé, kiosk điểm danh",
    initials: "WD",
  },
  {
    role: "faculty_manager",
    label: "Khoa Hệ thống Thông tin (httt@uit.edu.vn)",
    email: "httt@uit.edu.vn",
    password: DEMO_PASSWORD,
    desc: "Ban Tổ chức cấp Khoa · Thẩm định bước 1 sự kiện CLB & tổ chức cấp Khoa",
    initials: "HT",
  },
  {
    role: "organizer",
    label: "Cán bộ KTPM mới cấp (canbo.ktpm@uit.edu.vn)",
    email: "canbo.ktpm@uit.edu.vn",
    password: DEMO_PASSWORD,
    desc: "Cán bộ Ban Tổ chức vừa cấp · Yêu cầu đổi mật khẩu lần đầu",
    initials: "CB",
  },

  // --- QUẢN TRỊ VIÊN ---
  {
    role: "admin",
    label: "Quản trị viên Hệ thống (admin@uit.edu.vn)",
    email: "admin@uit.edu.vn",
    password: DEMO_PASSWORD,
    desc: "Quản trị viên cấp Trường (P.CTSV / BGH) · Toàn quyền quản trị hệ thống",
    initials: "AD",
  },
  {
    role: "admin",
    label: "Cán bộ P.CTSV (pctsv@uit.edu.vn)",
    email: "pctsv@uit.edu.vn",
    password: DEMO_PASSWORD,
    desc: "Cán bộ Phòng Công tác Sinh viên UIT · Phê duyệt sự kiện & ĐRL",
    initials: "CT",
  },
]
