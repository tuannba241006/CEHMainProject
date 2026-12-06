import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
const m = vi.hoisted(() => ({ identity: {} as any, organizer: vi.fn(), publicList: vi.fn(), tickets: vi.fn(), waitlist: vi.fn() }))
vi.mock("../context/UserContext", () => ({ useUser: () => m.identity }))
vi.mock("../api/services/events.service", () => ({ eventsService: { organizerList: m.organizer, listPublic: m.publicList } }))
vi.mock("../api/services/tickets.service", () => ({ ticketsService: { mine: m.tickets } }))
vi.mock("../api/services/waitlist.service", () => ({ waitlistService: { mine: m.waitlist } }))
import { TicketDataProvider, useTicketData } from "../context/TicketDataContext"
import { EventDataProvider, useEventData, computeEventStatus, mapContractEventToLiveEvent } from "../context/EventDataContext"
import { syncServerTime, serverNow } from "../lib/serverTime"
let capturedRefetch: () => Promise<void>
function Probe() { const data = useEventData(); capturedRefetch = data.refetch; return <output>{data.events.map(e => e.title).join(",")}</output> }
beforeEach(() => {
  vi.resetAllMocks()
  m.identity = { authenticated: true, role: "student", user: { ma_tai_khoan: 1 } }
  m.publicList.mockResolvedValue({ data: [] })
  m.organizer.mockResolvedValue({ data: [] })
  m.tickets.mockResolvedValue({ data: [] })
  m.waitlist.mockResolvedValue({ data: [] })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
for (const role of ["student", "organizer", "faculty_manager", "admin", "student_affairs"]) {
  it("N06: requests organizer data only for capable role " + role, async () => {
    m.identity.role = role
    render(<EventDataProvider><Probe /></EventDataProvider>)
    await waitFor(() => expect(m.publicList).toHaveBeenCalledTimes(2))
    expect(m.organizer).toHaveBeenCalledTimes(role === "student" ? 0 : 1)
  })
}
it("N06: old actor responses cannot restore private events after account switch/logout", async () => {
  let release!: (value: unknown) => void
  m.identity.role = "organizer"
  m.organizer.mockImplementation(() => new Promise(resolve => { release = resolve }))
  const view = render(<EventDataProvider><Probe /></EventDataProvider>)
  await waitFor(() => expect(m.organizer).toHaveBeenCalledTimes(1))
  const previousActorRefetch = capturedRefetch
  m.identity = { authenticated: false, role: null, user: { ma_tai_khoan: 2 } }
  view.rerender(<EventDataProvider><Probe /></EventDataProvider>)
  await act(async () => { release({ data: [{ ma_su_kien: 1, ten_su_kien: "Previous private event" }] }) })
  await act(async () => { await previousActorRefetch() })
  expect(m.organizer).toHaveBeenCalledTimes(1)
  expect(screen.queryByText("Previous private event")).toBeNull()
})
for (const skew of [-6, 0, 6]) {
  it("N05: cutoff and lifecycle use advancing server time with client skew " + skew, () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-05T12:00:00+07:00") + skew * 3600000)
    let monotonic = 0
    vi.spyOn(performance, "now").mockImplementation(() => monotonic)
    syncServerTime("2026-12-05T12:00:00+07:00")
    const event = mapContractEventToLiveEvent({ ma_su_kien: 1, ten_su_kien: "Clock source", trang_thai: "PUBLISHED", thoi_gian_bat_dau: "2026-12-05T16:00:00+07:00", thoi_gian_ket_thuc: "2026-12-05T17:00:00+07:00", so_luong_toi_da: 10, so_ve_con_lai: 10 } as any)
    expect(computeEventStatus(event)).toBe("open")
    monotonic = 7200000 - 1
    expect(computeEventStatus(event)).toBe("open")
    monotonic++
    expect(computeEventStatus(event)).toBe("closed")
    monotonic = 4 * 3600000
    expect(computeEventStatus(event)).toBe("happening")
    monotonic = 5 * 3600000
    expect(computeEventStatus(event)).toBe("ended")
    expect(serverNow()).toBe(Date.parse("2026-12-05T17:00:00+07:00"))
  })
}
it("N05: a delayed response cannot rewind a newer server clock sample", () => {
  let monotonic = 0
  vi.spyOn(performance, "now").mockImplementation(() => monotonic)
  syncServerTime("2026-12-06T12:00:00+07:00")
  monotonic = 60000
  syncServerTime("2026-12-06T12:00:30+07:00")
  expect(serverNow()).toBe(Date.parse("2026-12-06T12:01:00+07:00"))
  syncServerTime("2026-12-06T12:01:30+07:00")
  expect(serverNow()).toBe(Date.parse("2026-12-06T12:01:30+07:00"))
})
let capturedTicketRefresh: () => Promise<void>
function TicketProbe() { const data = useTicketData(); capturedTicketRefresh = data.refreshTickets; return <output>{data.tickets.map(t => t.eventTitle).join(",")}</output> }
it("N06: wallet responses and callbacks from a previous student cannot replace the current wallet", async () => {
  let release!: (value: unknown) => void
  m.identity.user = { ma_tai_khoan: 1, studentId: "old-student" }
  m.tickets.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
  const wallet = <EventDataProvider><TicketDataProvider><TicketProbe /></TicketDataProvider></EventDataProvider>
  const view = render(wallet)
  await waitFor(() => expect(m.tickets).toHaveBeenCalledTimes(2))
  const oldRefresh = capturedTicketRefresh
  m.identity = { authenticated: true, role: "student", user: { ma_tai_khoan: 2, studentId: "current-student" } }
  m.tickets.mockResolvedValue({ data: [{ ma_dang_ky: 99999, ma_su_kien: 99999, ten_su_kien: "Current wallet", trang_thai: "DaDangKy" }] })
  view.rerender(<EventDataProvider><TicketDataProvider><TicketProbe /></TicketDataProvider></EventDataProvider>)
  await screen.findByText(/Current wallet/)
  await act(async () => { release({ data: [] }); await oldRefresh() })
  expect(screen.getByText(/Current wallet/)).toBeInTheDocument()
  expect(m.tickets).toHaveBeenCalledTimes(4)
})
