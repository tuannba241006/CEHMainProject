import Modal from "../../components/Modal"
import SurveyQualityReport from "../../components/SurveyQualityReport"
import { useState, useMemo, useCallback, useEffect, useRef } from "react"
import { useNavigate, useSearchParams } from "react-router"
import type { LiveEvent } from "../../context/EventDataContext"
import { mapContractEventToLiveEvent } from "../../context/EventDataContext"
import { eventsService } from "../../api/services/events.service"
import { formatVietnamDateTime } from "../../utils/date"
import { useToast } from "../../components/Toast"
import { drlService } from "../../api/services/drl.service"
import { feedbackService } from "../../api/services/feedback.service"
import { attendanceService } from "../../api/services/attendance.service"
import { triggerFileDownload } from "../../api/client"
import { getApiErrorMessage } from "../../api/errors"
import { adminService } from "../../api/services/admin.service"
import type { Organization } from "../../data/contract"
import type { Ticket } from "../../data/mock"
import {
  Building2,
  Users,
  MapPin,
  Download,
  Monitor,
  BarChart3,
  ClipboardList,
  MessageSquare,
  Scale,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  Search,
  Clock,
} from "lucide-react"

export default function AdminParticipants() {
  const navigate = useNavigate()
  const [events, setEvents] = useState<LiveEvent[]>([])
  const tickets: Ticket[] = []
  const [eventListError, setEventListError] = useState("")
  const [eventListLoading, setEventListLoading] = useState(true)
  useEffect(() => {
    let active = true
    async function load() {
      const result: LiveEvent[] = []
      let last = 1
      for (let page = 1; page <= last; page++) {
        const res = await eventsService.organizerList({ page, limit: 100 })
        if (!active) return
        result.push(...res.data.map(mapContractEventToLiveEvent))
        last = res.meta?.last_page ?? res.meta?.tong_so_trang ?? 1
      }
      if (active) setEvents(result)
    }
    void load().catch((error: unknown) => { if (active) setEventListError(getApiErrorMessage(error)) })
      .finally(() => { if (active) setEventListLoading(false) })
    return () => { active = false }
  }, [])
  const { showToast } = useToast()

  // Unit Selector state (Admin university-wide dropdown)
  const [selectedUnit, setSelectedUnit] = useState<string>("all")
  const [units, setUnits] = useState<Organization[]>([])
  const [unitError, setUnitError] = useState("")
  useEffect(() => {
    let active = true
    async function load() {
      const rows: Organization[] = []
      let last = 1
      for (let page = 1; page <= last; page++) {
        const res = await adminService.organizations({ page, limit: 100 })
        if (!active) return
        rows.push(...res.data)
        last = res.meta?.last_page ?? res.meta?.tong_so_trang ?? 1
      }
      if (active) setUnits(rows)
    }
    void load().catch((error: unknown) => { if (active) setUnitError(getApiErrorMessage(error)) })
    return () => { active = false }
  }, [])
  const [searchParams, setSearchParams] = useSearchParams()
  const rawEventId = searchParams.get("eventId")
  const invalidEventId = rawEventId !== null && !/^[1-9]\d*$/.test(rawEventId)
  const selectedEventId = invalidEventId ? null : rawEventId
  const setSelectedEventId = (id: string | number | null) => {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous)
      if (id === null) next.delete("eventId")
      else next.set("eventId", String(id))
      return next
    })
  }
  const [eventDetail, setEventDetail] = useState<{ id: string; data?: LiveEvent; error?: string } | null>(null)
  const selectionEpoch = useRef(0)
  useEffect(() => {
    selectionEpoch.current++
    let active = true
    setEventDetail(null)
    setOverrideTicket(null)
    setGraceTicket(null)
    overrideInFlight.current = false
    setSubmittingOverride(false)
    setSubmittingGrace(false)
    if (!selectedEventId) return
    void eventsService.organizerDetail(selectedEventId).then(({ data }) => {
      if (active) setEventDetail({ id: selectedEventId, data: mapContractEventToLiveEvent(data) })
    }).catch((error: unknown) => { if (active) setEventDetail({ id: selectedEventId, error: getApiErrorMessage(error) }) })
    return () => { active = false; selectionEpoch.current++ }
  }, [selectedEventId])
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [currentTab, setCurrentTab] = useState<"participants" | "survey">("participants")

  // Modals
  const [graceTicket, setGraceTicket] = useState<Ticket | null>(null)
  const [graceReason, setGraceReason] = useState("")
  const [submittingGrace, setSubmittingGrace] = useState(false)

  // Reconciliation / Manual Override Modal
  const [overrideTicket, setOverrideTicket] = useState<Ticket | null>(null)
  const [overrideStatus, setOverrideStatus] = useState<"DaCheckIn" | "DaCheckOut">("DaCheckOut")
  const [overrideRate, setOverrideRate] = useState<number>(1.0)
  const [overrideReason, setOverrideReason] = useState("")

  const [submittingOverride, setSubmittingOverride] = useState(false)
  const overrideInFlight = useRef(false)

  // Filter events by selected unit
  const filteredEvents = useMemo(() => {
    if (selectedUnit === "all") return events
    const id = Number(selectedUnit)
    return events.filter(e => e.ma_don_vi_to_chuc === id || e.danh_sach_ma_dong_to_chuc?.includes(id))
  }, [events, selectedUnit])

  const currentEvent = eventDetail?.id === selectedEventId ? eventDetail.data ?? null : null

  const [apiTickets, setApiTickets] = useState<Ticket[]>([])

  const participantRequest = useRef(0)
  const [participantError, setParticipantError] = useState("")
  const fetchParticipants = useCallback(async () => {
    const request = ++participantRequest.current
    if (!selectedEventId || !currentEvent) {
      setApiTickets([])
      return
    }
    const numericId = String(selectedEventId).replace(/\D/g, "")
    if (!numericId) return
    setParticipantError("")
    try {
      const payload = []
      let lastPage = 1
      for (let page = 1; page <= lastPage; page++) {
        const res = await attendanceService.participants(numericId, { page, limit: 100 })
        if (request !== participantRequest.current) return
        payload.push(...res.data)
        lastPage = res.meta?.last_page ?? res.meta?.tong_so_trang ?? 1
      }
        const mapped: Ticket[] = payload.map((p: any) => ({
          id: `TKT-${p.ma_dang_ky}`,
          ma_dang_ky: p.ma_dang_ky,
          eventId: String(selectedEventId),
          ma_su_kien: Number(numericId),
          eventTitle: currentEvent?.title || "",
          eventDate: "",
          eventTime: "",
          eventLocation: "",
          faculty: p.khoa || "",
          qrCode: "",
          registeredAt: p.thoi_gian_dang_ky || "",
          studentName: p.ho_ten || "",
          studentId: p.mssv || "",
          ticketCode: `TKT-${p.ma_dang_ky}`,
          status: p.trang_thai === "DaCheckOut" || p.trang_thai === "DaCheckIn" ? "attended" : (p.trang_thai === "DaHuy" ? "cancelled" : "pending"),
          trang_thai: p.trang_thai,
          ti_le_drl: p.ti_le_drl != null ? Number(p.ti_le_drl) : 0,
          da_feedback: Boolean(p.da_feedback),
          du_dieu_kien_drl: Boolean(p.du_dieu_kien_drl),
          han_an_han_feedback: p.han_an_han_feedback,
          nghi_van_gian_lan: Boolean(p.nghi_van_gian_lan),
          checkinTime: p.thoi_gian_check_in,
          checkoutTime: p.thoi_gian_check_out,
          userEmail: "",
          department: p.khoa || "",
        } as unknown as Ticket))
        setApiTickets(mapped)
    } catch (error) {
      if (request === participantRequest.current) { setApiTickets([]); setParticipantError(getApiErrorMessage(error)) }
    }
  }, [selectedEventId, currentEvent])

  useEffect(() => {
    setApiTickets([])
    void fetchParticipants()
    return () => { participantRequest.current++ }
  }, [fetchParticipants])

  const eventTickets = apiTickets

  // Filtered tickets based on search & status
  const displayedTickets = useMemo(() => {
    return eventTickets.filter((t) => {
      const matchSearch =
        !search.trim() ||
        t.studentName.toLowerCase().includes(search.toLowerCase()) ||
        t.studentId.toLowerCase().includes(search.toLowerCase()) ||
        (Boolean(t.ticketCode) && String(t.ticketCode).toLowerCase().includes(search.toLowerCase()))

      const matchStatus =
        statusFilter === "all" ||
        (statusFilter === "attended" && t.status === "attended") ||
        (statusFilter === "pending" && t.status === "pending") ||
        (statusFilter === "cancelled" && t.status === "cancelled") ||
        (statusFilter === "flagged" && t.nghi_van_gian_lan)

      return matchSearch && matchStatus
    })
  }, [eventTickets, search, statusFilter])

  // Statistics for current event
  const stats = useMemo(() => {
    const total = eventTickets.filter((t) => t.status !== "cancelled").length
    const attended = eventTickets.filter((t) => t.status === "attended").length
    const flagged = eventTickets.filter((t) => t.nghi_van_gian_lan).length
    const cancelled = eventTickets.filter((t) => t.status === "cancelled").length
    const rate = total > 0 ? Math.round((attended / total) * 100) : 0
    return { total, attended, flagged, cancelled, rate }
  }, [eventTickets])

  // Handle granting feedback grace
  async function handleGrantGrace() {
    if (!graceTicket) return
    if (!graceReason.trim() || graceReason.trim().length < 5) {
      showToast("Vui lòng nhập lý do cứu xét cấp ân hạn (tối thiểu 5 ký tự).", "error")
      return
    }
    setSubmittingGrace(true)
    const epoch = selectionEpoch.current
    try {
      await feedbackService.grantGrace(graceTicket.ma_dang_ky || Number(String(graceTicket.id).replace(/\D/g, "")), graceReason.trim())
      if (epoch !== selectionEpoch.current) return
      showToast(
        `Đã cấp ân hạn 24h nộp bài khảo sát cho sinh viên ${graceTicket.studentName} (${graceTicket.studentId}) - UC-FEED-01.`,
        "success",
      )
      setGraceTicket(null)
      setGraceReason("")
      fetchParticipants()
    } catch (err) {
      if (epoch !== selectionEpoch.current) return
      showToast(getApiErrorMessage(err), "error")
    } finally {
      if (epoch === selectionEpoch.current) setSubmittingGrace(false)
    }
  }

  // The API commits the attendance change and its audit atomically.
  async function handleSaveOverride() {
    if (!overrideTicket || overrideInFlight.current) return
    if (currentEvent?.da_chot_drl) {
      showToast("Danh sách đã khóa chốt. Admin cần mở khóa có lý do trước khi cứu xét.", "error")
      return
    }
    if (overrideReason.trim().length < 10) {
      showToast("Vui lòng nhập lý do can thiệp kiểm toán (tối thiểu 10 ký tự).", "error")
      return
    }
    overrideInFlight.current = true
    setSubmittingOverride(true)
    const epoch = selectionEpoch.current
    try {
      await attendanceService.manualOverride({
        ma_dang_ky: overrideTicket.ma_dang_ky || Number(String(overrideTicket.id).replace(/\D/g, "")),
        trang_thai_moi: overrideStatus,
        ti_le_drl_moi: overrideStatus === "DaCheckIn" ? 0 : overrideRate,
        ly_do: overrideReason.trim(),
      })
      if (epoch !== selectionEpoch.current) return
      showToast("Đã lưu điều chỉnh điểm danh và nhật ký kiểm toán.", "success")
      setOverrideTicket(null)
      setOverrideReason("")
      await fetchParticipants()
    } catch (error) {
      if (epoch !== selectionEpoch.current) return
      showToast(getApiErrorMessage(error), "error")
      await fetchParticipants()
    } finally {
      if (epoch === selectionEpoch.current) {
        overrideInFlight.current = false
        setSubmittingOverride(false)
      }
    }
  }

  return (
    <div className="space-y-6">
      {invalidEventId && <p role="alert">Mã sự kiện trong liên kết không hợp lệ.</p>}
      {!selectedEventId && eventListLoading && <p role="status">Đang tải danh sách sự kiện...</p>}
      {unitError && <p role="alert">Không thể tải danh mục đơn vị: {unitError}</p>}
      {eventListError && <p role="alert">{eventListError}</p>}
      {selectedEventId && !eventDetail && <p role="status">Đang xác minh sự kiện...</p>}
      {selectedEventId && eventDetail?.error && <p role="alert">{eventDetail.error}</p>}
      {participantError && <p role="alert">{participantError}</p>}
      {/* Top Header & Unit Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-100 shadow-xs">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 uppercase tracking-wide">
              Quản trị Vận hành Toàn trường
            </span>
          </div>
          <h1 className="font-display font-bold text-xl sm:text-2xl text-navy">
            Quản trị Người tham gia & Đối soát Điểm danh
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Admin có thẩm quyền giám sát người tham gia của toàn trường, giải tỏa nghi vấn gian lận và cấp ân hạn khảo sát 24h.
          </p>
        </div>

        {/* Dropdown chọn Đơn vị Tổ chức (Đặc quyền Admin) */}
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto min-w-0 self-start lg:self-center">
          <div className="flex items-center gap-2 max-w-full min-w-0 bg-slate-50 px-3.5 py-2 rounded-2xl border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
              <Building2 className="w-3.5 h-3.5 text-slate-400" />
              <span>Phạm vi Đơn vị:</span>
            </span>
            <select
              value={selectedUnit}
              onChange={(e) => {
                setSelectedUnit(e.target.value)
                setSelectedEventId(null)
              }}
              className="min-w-0 flex-1 text-xs font-bold text-navy bg-transparent border-0 focus:outline-none cursor-pointer"
            >
              <option value="all">Toàn trường (Tất cả đơn vị)</option>
              {units.map(unit => {
                const id = unit.ma_don_vi_to_chuc ?? unit.ma_don_vi
                return <option key={id} value={id}>{unit.ten_don_vi} · #{id}</option>
              })}
            </select>
          </div>

          {selectedEventId && (
            <button
              onClick={() => setSelectedEventId(null)}
              className="px-3 py-2 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
            >
              ← Chọn sự kiện khác
            </button>
          )}
        </div>
      </div>

      {/* EVENT SELECTION GRID (WHEN NO EVENT IS SELECTED) */}
      {!selectedEventId ? (
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display font-bold text-base text-navy flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-indigo-600" /> Danh sách sự kiện thuộc phạm vi ({filteredEvents.length})
            </h2>
            <span className="text-xs text-slate-400">Chọn sự kiện để xem chi tiết người tham dự</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredEvents.map((evt) => {
              const eventId = evt.id || evt.ma_su_kien
              const ticketsForEvt = tickets.filter(
                (t) => t.eventId === eventId || String(t.ma_su_kien) === String(eventId),
              )
              const contextTotal = ticketsForEvt.filter((t) => t.status !== "cancelled").length
              const apiRegistered =
                typeof evt.registered === "number"
                  ? evt.registered
                  : evt.so_luong_toi_da != null && evt.so_ve_con_lai != null
                    ? Math.max(0, evt.so_luong_toi_da - evt.so_ve_con_lai)
                    : 0
              const total = Math.max(contextTotal, apiRegistered)
              const attended = ticketsForEvt.filter((t) => t.status === "attended").length
              const organizer = evt.ten_don_vi_host || evt.organizer || "P.CTSV"

              return (
                <div
                  key={eventId}
                  className="bg-white rounded-3xl border border-slate-100 shadow-xs hover:shadow-md transition-all overflow-hidden flex flex-col justify-between"
                >
                  <div className="relative h-32 overflow-hidden bg-slate-100">
                    <img
                      src={evt.banner || evt.anh_bia || "https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=800&h=400&fit=crop"}
                      alt={evt.title || evt.ten_su_kien}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                    <div className="absolute top-3 left-3">
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-white/90 text-navy backdrop-blur-xs">
                        {organizer}
                      </span>
                    </div>
                    <div className="absolute bottom-2.5 left-3 right-3">
                      <p className="text-white font-display font-bold text-sm leading-snug line-clamp-1">
                        {evt.title || evt.ten_su_kien}
                      </p>
                      <p className="text-slate-200 text-[11px] mt-0.5 flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-slate-300" />
                        <span>{evt.room || evt.ten_phong || "Hội trường A"} · {evt.date || "2026"}</span>
                      </p>
                    </div>
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between">
                    <div className="grid grid-cols-3 gap-2 py-2 mb-3 bg-slate-50 rounded-2xl text-center">
                      <div>
                        <p className="text-[10px] text-slate-400 font-semibold uppercase">Đăng ký</p>
                        <p className="text-sm font-bold text-navy">{total}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400 font-semibold uppercase">Điểm danh</p>
                        <p className="text-sm font-bold text-emerald-600">{attended}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-slate-400 font-semibold uppercase">Tỷ lệ</p>
                        <p className="text-sm font-bold text-indigo">
                          {total > 0 ? `${Math.round((attended / total) * 100)}%` : "0%"}
                        </p>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        onClick={() => setSelectedEventId(eventId)}
                        className="flex-1 py-2.5 rounded-xl bg-indigo hover:bg-indigo-700 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer text-center"
                      >
                        <span className="flex items-center justify-center gap-1.5"><Users className="w-3.5 h-3.5" /> Xem người tham gia</span>
                      </button>
                      <button
                        onClick={() => navigate(`/kiosk/${eventId}`)}
                        className="px-3 py-2.5 rounded-xl bg-cyan-50 text-cyan-800 hover:bg-cyan-100 text-xs font-semibold border border-cyan-200 transition-colors cursor-pointer"
                        title="Mở Kiosk điểm danh"
                      >
                        <Monitor className="w-4 h-4 mx-auto" />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {filteredEvents.length === 0 && (
            <div className="p-12 text-center bg-white rounded-3xl border border-slate-100">
              <p className="text-slate-400 text-sm">Không tìm thấy sự kiện nào thuộc đơn vị đã chọn.</p>
            </div>
          )}
        </div>
      ) : currentEvent ? (
        /* PARTICIPANT DETAIL VIEW */
        <div className="space-y-5">
          {/* Summary Banner for Current Event */}
          <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold bg-purple-50 text-purple-700">
                  {currentEvent?.ten_don_vi_host || currentEvent?.organizer || "Đơn vị tổ chức"}
                </span>
                <span className="text-xs text-slate-400">·</span>
                <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-slate-400" />
                  <span>{currentEvent?.room || currentEvent?.ten_phong} · {currentEvent?.date}</span>
                </span>
              </div>
              <h2 className="font-display font-bold text-xl text-navy">
                {currentEvent?.title || currentEvent?.ten_su_kien}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                disabled={currentEvent?.trang_thai !== "COMPLETED"}
                title={currentEvent?.trang_thai !== "COMPLETED" ? "Chỉ được xuất sau khi sự kiện hoàn tất." : "Xuất kết quả CEH để đối soát"}
                onClick={async () => {
                  showToast(
                    "Đang kết xuất danh sách sinh viên chuẩn CTSV (12 cột)...",
                    "info",
                  )
                  try {
                    const data = await drlService.export(selectedEventId)
                    triggerFileDownload(
                      data,
                      `Danh_Sach_DRL_Su_Kien_${selectedEventId}.xlsx`,
                    )
                    showToast(
                      "Đã tải xuống danh sách điểm rèn luyện (12 cột) thành công.",
                      "success",
                    )
                  } catch (err) {
                    showToast(getApiErrorMessage(err), "error")
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Xuất Excel ĐRL (12 cột)</span>
              </button>
              <button
                onClick={() => navigate(`/kiosk/${selectedEventId}`)}
                className="px-3.5 py-2 rounded-xl bg-cyan-50 text-cyan-800 hover:bg-cyan-100 border border-cyan-200 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Monitor className="w-4 h-4" />
                <span>Kiosk điểm danh</span>
              </button>
            </div>
          </div>

          {currentEvent?.trang_thai !== "COMPLETED" && <p className="text-xs text-slate-600">Chưa thể xuất ĐRL: chỉ được xuất sau khi sự kiện hoàn tất. Thao tác xuất không tự khóa chốt.</p>}
          {/* TAB NAVIGATION: PARTICIPANTS VS FEEDBACK SURVEY REPORT */}
          <div className="flex gap-2 border-b border-slate-200 pb-2">
            <button
              onClick={() => setCurrentTab("participants")}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                currentTab === "participants"
                  ? "bg-navy text-white shadow-2xs"
                  : "bg-white text-slate-600 hover:bg-slate-50 border border-slate-200"
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Người tham gia & Đối soát ({stats.total})</span>
            </button>
            <button
              onClick={() => setCurrentTab("survey")}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                currentTab === "survey"
                  ? "bg-purple-600 text-white shadow-2xs"
                  : "bg-white text-purple-700 hover:bg-purple-50 border border-purple-200"
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Khảo sát Feedback (Hạn 48h & Giám sát chất lượng)</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                currentTab === "survey" ? "bg-white/25 text-white" : "bg-purple-100 text-purple-800"
              }`}>
                API
              </span>
            </button>
          </div>

          {currentTab === "survey" ? (
            <SurveyQualityReport eventId={selectedEventId!} />
          ) : (
            /* PARTICIPANTS TABLE VIEW */
            <div className="space-y-4">
              {/* Stat Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-2xs">
                  <p className="text-[11px] font-bold text-slate-400 uppercase">Tổng lượt đăng ký</p>
                  <p className="text-2xl font-bold text-navy mt-1">{stats.total}</p>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-2xs">
                  <p className="text-[11px] font-bold text-emerald-600 uppercase">Đã điểm danh</p>
                  <p className="text-2xl font-bold text-emerald-600 mt-1">{stats.attended}</p>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-2xs">
                  <p className="text-[11px] font-bold text-rose-600 uppercase">Nghi vấn gian lận</p>
                  <p className="text-2xl font-bold text-rose-600 mt-1">{stats.flagged}</p>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-2xs">
                  <p className="text-[11px] font-bold text-indigo uppercase">Tỷ lệ tham gia</p>
                  <p className="text-2xl font-bold text-indigo mt-1">{stats.rate}%</p>
                </div>
              </div>

              {/* Filter Bar */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-100">
                <div className="relative w-full sm:w-72">
                  <input
                    type="text"
                    placeholder="Tìm MSSV, họ tên, mã vé..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs focus:outline-none focus:border-indigo"
                  />
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                </div>

                <div className="flex gap-1.5 overflow-x-auto w-full sm:w-auto">
                  {[
                    ["all", "Tất cả"],
                    ["attended", "Đã điểm danh"],
                    ["pending", "Chưa điểm danh"],
                    ["flagged", "Nghi vấn gian lận"],
                    ["cancelled", "Đã hủy vé"],
                  ].map(([val, label]) => (
                    <button
                      key={val}
                      onClick={() => setStatusFilter(val)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        statusFilter === val
                          ? "bg-navy text-white shadow-2xs"
                          : "bg-slate-50 text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Participants Table */}
              <div className="bg-white rounded-3xl border border-slate-100 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50/80 text-[11px] uppercase font-bold text-slate-400 border-b border-slate-100">
                      <tr>
                        <th className="p-3.5 pl-5">Sinh viên (MSSV)</th>
                        <th className="p-3.5">Khoa / Lớp</th>
                        <th className="p-3.5">Mã vé</th>
                        <th className="p-3.5">Check-in / Out</th>
                        <th className="p-3.5">Tỷ lệ ĐRL</th>
                        <th className="p-3.5">Khảo sát Feedback</th>
                        <th className="p-3.5">Trạng thái</th>
                        <th className="p-3.5 pr-5 text-right">Thao tác Admin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {displayedTickets.map((t) => {
                        const isAttended = t.status === "attended"
                        const isCancelled = t.status === "cancelled"

                        return (
                          <tr key={t.id || t.ma_dang_ky} className="hover:bg-slate-50/60 transition-colors">
                            <td className="p-3.5 pl-5">
                              <div className="font-semibold text-slate-800">{t.studentName}</div>
                              <div className="text-[11px] font-mono text-slate-400">{t.studentId}</div>
                            </td>
                            <td className="p-3.5 text-slate-600">
                              {t.faculty || "Công nghệ Thông tin"}
                            </td>
                            <td className="p-3.5 font-mono text-[11px] text-slate-500">
                              {t.ticketCode || `TICK-${t.id || t.ma_dang_ky}`}
                            </td>
                            <td className="p-3.5">
                              <div className="font-mono text-slate-700">
                                {t.checkinTime ? `IN: ${formatVietnamDateTime(t.checkinTime)}` : "—"}
                              </div>
                              {t.checkoutTime && (
                                <div className="font-mono text-[10px] text-slate-400">OUT: {formatVietnamDateTime(t.checkoutTime)}</div>
                              )}
                            </td>
                            <td className="p-3.5">
                              <span className="font-bold text-indigo">
                                {Math.round((t.ti_le_drl ?? (isAttended ? 1.0 : 0)) * 100)}%
                              </span>
                            </td>
                            <td className="p-3.5">
                              {t.da_feedback ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                  <CheckCircle2 className="w-3 h-3 text-purple-700 shrink-0" />
                                  <span>Đã nộp (48h)</span>
                                </span>
                              ) : t.han_an_han_feedback ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 animate-pulse">
                                  <Clock className="w-3 h-3 text-amber-700 shrink-0" />
                                  <span>Đã ân hạn 24h</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-500">
                                  Chưa nộp
                                </span>
                              )}
                            </td>
                            <td className="p-3.5">
                              {t.nghi_van_gian_lan ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 animate-pulse">
                                  <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                                  <span>Nghi vấn gian lận</span>
                                </span>
                              ) : isAttended ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
                                  <span>Đã điểm danh</span>
                                </span>
                              ) : isCancelled ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">
                                  Đã hủy
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  Chưa điểm danh
                                </span>
                              )}
                            </td>
                            <td className="p-3.5 pr-5 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {/* Cấp ân hạn khảo sát 24h (UC-FEED-01) */}
                                <button
                                  onClick={() => {
                                    setGraceTicket(t)
                                    setGraceReason("")
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 border border-purple-200 text-xs font-semibold cursor-pointer transition-colors shadow-2xs"
                                  title="Cấp ân hạn 24h nộp bài khảo sát sau khi hết hạn 48h"
                                >
                                  <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> Ân hạn 24h</span>
                                </button>

                                {/* Can thiệp đối soát thủ công */}
                                <button
                                  onClick={() => {
                                    setOverrideTicket(t)
                                    setOverrideStatus(currentEvent?.trang_thai === "COMPLETED" || t.trang_thai === "DaCheckOut" ? "DaCheckOut" : "DaCheckIn")
                                    setOverrideRate(t.ti_le_drl === 0.5 ? 0.5 : 1)
                                    setOverrideReason("")
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 text-xs font-semibold cursor-pointer transition-colors shadow-2xs"
                                  disabled={Boolean(currentEvent?.da_chot_drl) || t.trang_thai === "DaHuy"}
                                  title={currentEvent?.da_chot_drl ? "Danh sách đã khóa chốt, cần Admin mở khóa trước." : "Điều chỉnh điểm danh có kiểm toán"}
                                >
                                  <span className="flex items-center gap-1"><Scale className="w-3.5 h-3.5" /> Can thiệp</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {displayedTickets.length === 0 && (
                  <div className="p-10 text-center text-slate-400 text-xs">
                    Không tìm thấy người tham gia nào phù hợp.
                  </div>
                )}
            </div>
        </div>
      )}
        </div>
      ) : null}

      {/* FEEDBACK GRACE MODAL */}
      {graceTicket && (
        <Modal open title="Cấp Ân hạn Khảo sát 24h" onClose={() => { if (!submittingGrace) setGraceTicket(null) }}>
            <p className="text-xs text-slate-500 mt-1 mb-4 leading-relaxed">
              Mở ân hạn bổ sung thêm 24 giờ cho sinh viên{" "}
              <b>{graceTicket.studentName}</b> ({graceTicket.studentId}) nộp bù khảo sát chất lượng sau khi đã hết khung giờ 48 giờ tiêu chuẩn.
            </p>

            <div className="mb-4">
              <label htmlFor="grace-reason" className="block text-xs font-semibold text-slate-700 mb-1">
                Lý do cấp ân hạn (Bắt buộc kiểm toán Audit Log) *
              </label>
              <textarea id="grace-reason"
                rows={3}
                value={graceReason}
                onChange={(e) => setGraceReason(e.target.value)}
                placeholder="Nhập lý do sinh viên khiếu nại (ví dụ: Sự cố kết nối hoặc đơn xin phép nộp muộn có duyệt)..."
                className="w-full p-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-purple-500"
              />
            </div>

            <div className="flex gap-2.5">
              <button
                disabled={submittingGrace}
                onClick={() => setGraceTicket(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                onClick={handleGrantGrace}
                disabled={submittingGrace || graceReason.trim().length < 5}
                className="flex-1 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer shadow-xs"
              >
                {submittingGrace ? "Đang xử lý..." : "Xác nhận cấp ân hạn"}
              </button>
            </div>
        </Modal>
      )}

      {/* MANUAL OVERRIDE MODAL */}
      {overrideTicket && (
        <Modal open title="Can thiệp Đối soát & Cứu xét ĐRL" onClose={() => { if (!submittingOverride) setOverrideTicket(null) }}>
            <p className="text-xs text-slate-500 mt-1 mb-4 leading-relaxed">
              Giải tỏa nghi vấn gian lận và điều chỉnh kết quả điểm danh cho sinh viên{" "}
              <b>{overrideTicket.studentName}</b> ({overrideTicket.studentId}).
            </p>

            {currentEvent?.trang_thai === "COMPLETED" && <p className="mb-3 text-xs text-amber-800">Sự kiện đã kết thúc. Nên chọn Đã ra (Check-out) để sinh viên đủ điều kiện làm khảo sát; chỉ Check-in nhận tỷ lệ ĐRL 0%.</p>}
            {overrideStatus === "DaCheckIn" && <p className="mb-3 text-xs text-slate-600">Chỉ Check-in: tỷ lệ hưởng ĐRL là 0%.</p>}
            <div className="space-y-3 mb-4">
              <div>
                <label htmlFor="override-status" className="block text-xs font-semibold text-slate-700 mb-1">
                  Trạng thái điểm danh mới
                </label>
                <select id="override-status"
                  value={overrideStatus}
                  onChange={(e) => setOverrideStatus(e.target.value as "DaCheckIn" | "DaCheckOut")}
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-indigo bg-white"
                >
                  <option value="DaCheckIn">Đã vào (Check-in)</option>
                  <option value="DaCheckOut">Đã ra (Check-out)</option>
                </select>
              </div>

              <div>
                <label htmlFor="override-rate" className="block text-xs font-semibold text-slate-700 mb-1">
                  Phân bậc tỷ lệ ĐRL công nhận
                </label>
                <select id="override-rate"
                  disabled={overrideStatus === "DaCheckIn"}
                  value={overrideStatus === "DaCheckIn" ? 0 : overrideRate}
                  onChange={(e) => setOverrideRate(Number(e.target.value))}
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-indigo bg-white"
                >
                  {overrideStatus === "DaCheckIn" && <option value={0}>0% (Chỉ Check-in)</option>}
                  <option value={1.0}>100% (Thời lượng &gt;= 60%) - Nhận trọn vẹn điểm</option>
                  <option value={0.5}>50% (Thời lượng từ 30% đến dưới 60%) - Nhận nửa số điểm</option>
                  
                </select>
              </div>

              <div>
                <label htmlFor="override-reason" className="block text-xs font-semibold text-slate-700 mb-1">
                  Lý do can thiệp bắt buộc *
                </label>
                <textarea id="override-reason"
                  rows={2}
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Nhập căn cứ xử lý (Biên bản đối soát thủ công, minh chứng có mặt...)"
                  className="w-full p-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-indigo"
                />
              </div>
            </div>

            <div className="flex gap-2.5">
              <button
                disabled={submittingOverride}
                onClick={() => setOverrideTicket(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Đóng
              </button>
              <button
                onClick={handleSaveOverride}
                disabled={submittingOverride || overrideReason.trim().length < 10 || Boolean(currentEvent?.da_chot_drl)}
                className="flex-1 py-2.5 rounded-xl bg-indigo hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer shadow-xs"
              >
                {submittingOverride ? "Đang lưu..." : "Lưu can thiệp"}
              </button>
            </div>
        </Modal>
      )}
    </div>
  )
}
