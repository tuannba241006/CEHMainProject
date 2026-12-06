import { useState, useEffect, useRef } from "react"
import Modal from "../../components/Modal"
import { formatVietnamDateTime } from "../../utils/date"
import { OrgLayout } from "./OrgLayout"
import { useUser } from "../../context/UserContext"
import { useToast } from "../../components/Toast"
import { eventsService } from "../../api/services/events.service"
import { attendanceService } from "../../api/services/attendance.service"
import { getApiErrorMessage } from "../../api/errors"
import type { EventCard, StaffAssignment } from "../../data/contract"
import { Camera, AlertTriangle, UserCheck, Users } from "lucide-react"

interface Props {
  onNavigate: (screen: string) => void
  onLogout: () => void
}

interface StaffRow {
  id: string; userId: number; name: string; studentId: string; assignedEvent: string
  permission: string; accountStatus: "assigned"; lastActive: string
}
const ACCOUNT_STATUS = { assigned: { bg: "#dcfce7", text: "#15803d", label: "Đã phân công" } }

export default function Staff({ onNavigate, onLogout }: Props) {
  const { user, role } = useUser()
  const { showToast } = useToast()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [apiEvents, setApiEvents] = useState<EventCard[]>([])
  const [staffItems, setStaffItems] = useState<StaffRow[]>([])
  const [selectedEventId, setSelectedEventId] = useState<number | string>("")
  const [newStaffMssv, setNewStaffMssv] = useState("")
  const [eventSearch, setEventSearch] = useState("")
  const [submittingStaff, setSubmittingStaff] = useState(false)
  const [showModal, setShowModal] = useState(false)
  const [revision, setRevision] = useState(0)
  const mutationInFlight = useRef(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    setApiEvents([])
    setSelectedEventId("")
    async function loadEvents() {
      const rows: EventCard[] = []
      let lastPage = 1
      for (let page = 1; page <= lastPage; page++) {
        const res = await eventsService.organizerList({ vai_tro_don_vi: "HOST", page, limit: 100 })
        rows.push(...res.data)
        lastPage = res.meta?.last_page ?? 1
        if (!active) return
      }
      setApiEvents(rows)
      setSelectedEventId(rows[0]?.ma_su_kien ?? "")
    }
    void loadEvents().catch((err: unknown) => { if (active) setError(getApiErrorMessage(err)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [user.ma_tai_khoan, role])

  useEffect(() => {
    let active = true
    setStaffItems([])
    if (!selectedEventId) return
    setLoading(true)
    setError(null)
    async function loadStaff() {
      const rows: StaffAssignment[] = []
      let lastPage = 1
      for (let page = 1; page <= lastPage; page++) {
        const res = await attendanceService.staff(selectedEventId, { page, limit: 100 })
        rows.push(...res.data)
        lastPage = res.meta?.last_page ?? 1
        if (!active) return
      }
      setStaffItems(rows.map(item => ({
        id: String(item.id), userId: item.ma_tai_khoan,
        name: item.ho_ten || "Chưa có họ tên", studentId: item.mssv || "",
        assignedEvent: apiEvents.find(e => e.ma_su_kien === item.ma_su_kien)?.ten_su_kien || "Chưa có tên sự kiện",
        permission: "Soát vé vào / ra", accountStatus: "assigned" as const,
        lastActive: formatVietnamDateTime(item.thoi_gian_phan_cong),
      })))
    }
    void loadStaff().catch((err: unknown) => { if (active) setError(getApiErrorMessage(err)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [selectedEventId, apiEvents, revision])

  async function handleAssignStaff() {
    if (mutationInFlight.current || !selectedEventId || !/^\d{8}$/.test(newStaffMssv.trim())) {
      if (!mutationInFlight.current) showToast("Vui lòng chọn sự kiện và nhập MSSV 8 chữ số.", "error")
      return
    }
    mutationInFlight.current = true
    setSubmittingStaff(true)
    try {
      const res = await attendanceService.assignStaff(selectedEventId, [newStaffMssv.trim()])
      if (res.data.loi.length) {
        showToast(res.data.loi[0].ly_do, "error")
        return
      }
      showToast("Đã phân công quyền soát vé cho sinh viên.", "success")
      setShowModal(false)
      setNewStaffMssv("")
      setRevision(v => v + 1)
    } catch (err) {
      showToast(getApiErrorMessage(err), "error")
      setRevision(v => v + 1)
    } finally {
      mutationInFlight.current = false
      setSubmittingStaff(false)
    }
  }

  async function handleRevokeStaff(_staffId: string, userId?: number) {
    if (!selectedEventId || !userId || mutationInFlight.current) return
    mutationInFlight.current = true
    try {
      await attendanceService.revokeStaff(selectedEventId, userId)
      showToast("Đã thu hồi quyền nhân viên soát vé.", "success")
    } catch (err) {
      showToast(getApiErrorMessage(err), "error")
    } finally {
      mutationInFlight.current = false
      setRevision(v => v + 1)
    }
  }

  const scopedStaff = staffItems
  const selectableEvents = apiEvents.filter(e => !eventSearch.trim() || e.ten_su_kien.toLocaleLowerCase("vi").includes(eventSearch.trim().toLocaleLowerCase("vi")))

  return (
    <OrgLayout current="org-staff" onNavigate={onNavigate} onLogout={onLogout}>
      <div className="p-6 lg:p-8 max-w-screen-xl">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h1
              className="font-display font-bold text-2xl"
              style={{ color: "#1a1a2e" }}
            >
              Quản lý nhân viên
            </h1>
            <p className="text-sm mt-1" style={{ color: "#64748b" }}>
              {role === "admin" || role === "student_affairs"
                ? "Phân quyền và quản lý tài khoản nhân viên / CTV điểm danh trực thuộc Phòng Công tác Sinh viên (P.CTSV)"
                : `Phân quyền nhân viên điểm danh cho các sự kiện thuộc đơn vị: ${user.don_vi?.ten_don_vi || "Ban tổ chức"}`}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => onNavigate("staff-scanner")}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors"
              title="Mở giao diện máy quét camera trên điện thoại để tự soát vé cho sự kiện"
            >
              <Camera className="w-4 h-4" />
              <span>Mở máy quét soát vé (Camera)</span>
            </button>
            <button
              disabled={loading || apiEvents.length === 0 || Boolean(error)}
              onClick={() => setShowModal(true)}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ background: "#4f46e5" }}
            >
              <svg
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 4.5v15m7.5-7.5h-15"
                />
              </svg>
              Thêm nhân viên
            </button>
          </div>
        </div>

        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Tìm sự kiện<input value={eventSearch} onChange={e => setEventSearch(e.target.value)} className="mt-1 w-full rounded-xl border bg-white p-3" /></label>
          <label className="text-sm">Sự kiện đang quản lý<select value={selectedEventId} disabled={submittingStaff} onChange={e => setSelectedEventId(Number(e.target.value))} className="mt-1 w-full rounded-xl border bg-white p-3">
            <option value="">Chọn sự kiện</option>
            {selectableEvents.map(e => <option key={e.ma_su_kien} value={e.ma_su_kien}>{e.ten_su_kien}</option>)}
          </select></label>
        </div>
        {!loading && apiEvents.length === 0 && !error && <p className="mb-4 text-sm">Không có sự kiện thuộc quyền phân công.</p>}
        {error && (
          <div role="alert" className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-2xl flex items-center gap-2.5 text-sm">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Desktop table */}
        <div
          className="hidden md:block bg-white rounded-2xl shadow-sm overflow-hidden border"
          style={{ borderColor: "#f1f5f9" }}
        >
          <table className="w-full text-sm">
            <thead>
              <tr
                style={{
                  background: "#f8fafc",
                  borderBottom: "2px solid #f1f5f9",
                }}
              >
                {[
                  "Nhân viên",
                  "MSSV",
                  "Sự kiện phụ trách",
                  "Quyền",
                  "Trạng thái",
                  "Hoạt động gần nhất",
                  "Thao tác",
                ].map((h) => (
                  <th
                    key={h}
                    className="px-4 py-3.5 text-left font-semibold text-xs uppercase tracking-wide whitespace-nowrap"
                    style={{ color: "#94a3b8" }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={`skel-staff-${idx}`} className="animate-pulse border-b border-slate-100">
                    <td className="px-4 py-4"><div className="h-4 bg-slate-200 rounded w-28" /></td>
                    <td className="px-4 py-4"><div className="h-4 bg-slate-200 rounded w-32" /></td>
                    <td className="px-4 py-4"><div className="h-4 bg-slate-200 rounded w-36" /></td>
                    <td className="px-4 py-4"><div className="h-4 bg-slate-200 rounded w-20" /></td>
                    <td className="px-4 py-4"><div className="h-4 bg-slate-200 rounded w-20" /></td>
                    <td className="px-4 py-4"><div className="h-4 bg-slate-200 rounded w-24" /></td>
                    <td className="px-4 py-4"><div className="h-4 bg-slate-200 rounded w-16" /></td>
                  </tr>
                ))
              ) : scopedStaff.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center">
                    <div className="flex flex-col items-center justify-center text-slate-400">
                      <UserCheck className="w-12 h-12 text-slate-300 mb-3" />
                      <p className="text-base font-semibold text-slate-700">
                        Chưa có nhân viên nào
                      </p>
                      <p className="text-xs text-slate-400 mt-1 max-w-sm">
                        Đơn vị của bạn hiện chưa phân quyền nhân sự điểm danh cho sự kiện nào. Bấm "Thêm nhân viên" để bắt đầu gán quyền!
                      </p>
                      <button
                        disabled={loading || apiEvents.length === 0 || Boolean(error)}
                        onClick={() => setShowModal(true)}
                        className="mt-4 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        + Thêm nhân viên
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                scopedStaff.map((s) => {
                const ss = ACCOUNT_STATUS[s.accountStatus]
                return (
                  <tr
                    key={s.id}
                    className="border-b last:border-0 hover:bg-slate-50 transition-colors"
                    style={{ borderColor: "#f8fafc" }}
                  >
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0"
                          style={{ background: "#4f46e5" }}
                        >
                          {s.name.split(" ").slice(-1)[0][0].toUpperCase()}
                        </div>
                        <span
                          className="font-medium"
                          style={{ color: "#1a1a2e" }}
                        >
                          {s.name}
                        </span>
                      </div>
                    </td>
                    <td
                      className="px-4 py-4 text-xs"
                      style={{ color: "#64748b" }}
                    >
                      {s.studentId || "Chưa có MSSV"}
                    </td>
                    <td
                      className="px-4 py-4 text-xs"
                      style={{ color: "#475569", maxWidth: 160 }}
                    >
                      {s.assignedEvent}
                    </td>
                    <td
                      className="px-4 py-4 text-xs"
                      style={{ color: "#475569" }}
                    >
                      {s.permission}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className="px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap"
                        style={{ background: ss.bg, color: ss.text }}
                      >
                        {ss.label}
                      </span>
                    </td>
                    <td
                      className="px-4 py-4 text-xs"
                      style={{
                        color: "#94a3b8",
                        fontFamily: "var(--font-mono)",
                      }}
                    >
                      {s.lastActive}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-1">
                        <button
                          className="p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
                          title="Chỉnh sửa"
                        >
                          <svg
                            className="w-4 h-4"
                            style={{ color: "#64748b" }}
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={1.5}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125"
                            />
                          </svg>
                        </button>
                        <button
                          onClick={() => handleRevokeStaff(s.id, (s as unknown as { userId?: number }).userId)}
                          className="p-1.5 rounded-lg hover:bg-red-50 transition-colors"
                          title="Thu hồi quyền nhân viên"
                        >
                          <svg
                            className="w-4 h-4"
                            style={{ color: "#dc2626" }}
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={1.5}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636"
                            />
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              }))}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="md:hidden space-y-3">
          {scopedStaff.length === 0 ? (
            <div className="bg-white rounded-2xl p-8 text-center border border-slate-100 shadow-sm flex flex-col items-center">
              <UserCheck className="w-8 h-8 text-slate-300 mb-2" />
              <p className="text-sm font-semibold text-slate-700">Chưa có nhân viên nào</p>
              <p className="text-xs text-slate-400 mt-1">Đơn vị chưa phân quyền nhân sự điểm danh.</p>
              <button
                disabled={loading || apiEvents.length === 0 || Boolean(error)}
                onClick={() => setShowModal(true)}
                className="mt-3 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                + Thêm nhân viên
              </button>
            </div>
          ) : (
            scopedStaff.map((s) => {
            const ss = ACCOUNT_STATUS[s.accountStatus]
            return (
              <div
                key={s.id}
                className="bg-white rounded-2xl p-4 shadow-sm border"
                style={{ borderColor: "#f1f5f9" }}
              >
                <div className="flex justify-between items-start gap-2 mb-2">
                  <div className="flex items-center gap-3">
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white text-sm font-bold"
                      style={{ background: "#4f46e5" }}
                    >
                      {s.name.split(" ").slice(-1)[0][0].toUpperCase()}
                    </div>
                    <div>
                      <p
                        className="font-semibold text-sm"
                        style={{ color: "#1a1a2e" }}
                      >
                        {s.name}
                      </p>
                      <p className="text-xs" style={{ color: "#94a3b8" }}>
                        {s.studentId || "Chưa có MSSV"}
                      </p>
                    </div>
                  </div>
                  <span
                    className="px-2.5 py-1 rounded-full text-xs font-semibold"
                    style={{ background: ss.bg, color: ss.text }}
                  >
                    {ss.label}
                  </span>
                </div>
                <p className="text-xs" style={{ color: "#64748b" }}>
                  Phụ trách: {s.assignedEvent}
                </p>
              </div>
            )
          }))}
        </div>
      </div>

      <Modal open={showModal} title="Thêm nhân viên" onClose={() => { if (!submittingStaff) setShowModal(false) }}>
        <button aria-label="Đóng" disabled={submittingStaff} onClick={() => setShowModal(false)} className="absolute right-6 top-5 rounded-lg px-2 py-1">×</button>
        <label className="block text-sm font-medium">
          MSSV Sinh viên được phân công *
          <input value={newStaffMssv} onChange={e => setNewStaffMssv(e.target.value)} inputMode="numeric" maxLength={8}
            className="mt-2 w-full rounded-xl border p-3" placeholder="MSSV 8 chữ số" />
        </label>
        <label className="mt-3 block text-sm font-medium">
          Sự kiện được phân công *
          <select value={selectedEventId} onChange={e => setSelectedEventId(Number(e.target.value))} className="mt-2 w-full rounded-xl border p-3">
            <option value="">Chọn sự kiện thuộc quyền phân công</option>
            {apiEvents.map(e => <option key={e.ma_su_kien} value={e.ma_su_kien}>{e.ten_su_kien}</option>)}
          </select>
        </label>
        <p className="mt-3 text-xs text-slate-500">Sinh viên dùng tài khoản hiện có để soát vé vào / ra cho sự kiện được phân công.</p>
        <div className="mt-5 flex gap-3">
          <button disabled={submittingStaff} onClick={() => setShowModal(false)} className="flex-1 rounded-xl border p-3">Hủy bỏ</button>
          <button onClick={() => void handleAssignStaff()} disabled={submittingStaff || !selectedEventId || !/^\d{8}$/.test(newStaffMssv.trim())}
            className="flex-1 rounded-xl bg-indigo-600 p-3 text-white disabled:opacity-50">{submittingStaff ? "Đang phân công..." : "Phân công quyền Staff"}</button>
        </div>
      </Modal>
    </OrgLayout>
  )
}

