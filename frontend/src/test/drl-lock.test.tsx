import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import DrlLockButton from "../components/DrlLockButton"
import { eventsService } from "../api/services/events.service"
import { drlService } from "../api/services/drl.service"
import type { EventManageDetail } from "../data/contract"

const status = { can_lock: true, reason: null as string | null, pending_feedback_count: 0, feedback_deadline: "2026-12-01T12:00:00+07:00", latest_grace_deadline: null as string | null }
function detail(overrides = {}) { return { da_chot_drl: false, drl_lock_status: { ...status, ...overrides } } as EventManageDetail }
describe("DRL locking with server eligibility", () => {
 beforeEach(() => {
   vi.spyOn(eventsService, "organizerDetail").mockResolvedValue({ success: true, data: detail() })
   vi.spyOn(drlService, "lock").mockResolvedValue({ success: true, data: { da_chot_drl: true } })
 })
 afterEach(() => { cleanup(); vi.restoreAllMocks() })
 it("requires confirmation and cancel does not mutate", async () => {
   const done = vi.fn()
   render(<DrlLockButton eventId={101} onLocked={done} />)
   await waitFor(() => expect((screen.getByRole("button", { name: "Khóa chốt ĐRL" }) as HTMLButtonElement).disabled).toBe(false))
   fireEvent.click(screen.getByRole("button", { name: "Khóa chốt ĐRL" }))
   expect(drlService.lock).not.toHaveBeenCalled()
   fireEvent.click(screen.getByRole("button", { name: "Hủy" }))
   expect(drlService.lock).not.toHaveBeenCalled()
   fireEvent.click(screen.getByRole("button", { name: "Khóa chốt ĐRL" }))
   fireEvent.click(screen.getByRole("button", { name: "Xác nhận khóa chốt" }))
   await waitFor(() => expect(done).toHaveBeenCalledTimes(1))
   expect(drlService.lock).toHaveBeenCalledWith(101)
   expect(screen.queryByRole("dialog")).toBeNull()
 })
 it("explains active grace and disables locking", async () => {
   vi.mocked(eventsService.organizerDetail).mockResolvedValue({ success: true, data: detail({ can_lock: false, reason: "Còn 2 sinh viên chưa nộp khảo sát đang trong thời gian ân hạn.", pending_feedback_count: 2, latest_grace_deadline: "2026-12-05T12:00:00+07:00" }) })
   render(<DrlLockButton eventId={101} />)
   await screen.findByText(/Còn 2 sinh viên/)
   expect((screen.getByRole("button", { name: "Khóa chốt ĐRL" }) as HTMLButtonElement).disabled).toBe(true)
   expect(drlService.lock).not.toHaveBeenCalled()
 })
 it("keeps the dialog open and shows a server rejection after state changes", async () => {
   vi.mocked(drlService.lock).mockRejectedValue(new Error("Còn sinh viên đang trong thời gian ân hạn."))
   render(<DrlLockButton eventId={101} />)
   await waitFor(() => expect((screen.getByRole("button", { name: "Khóa chốt ĐRL" }) as HTMLButtonElement).disabled).toBe(false))
   fireEvent.click(screen.getByRole("button", { name: "Khóa chốt ĐRL" }))
   fireEvent.click(screen.getByRole("button", { name: "Xác nhận khóa chốt" }))
   await screen.findByRole("alert")
   expect(screen.getByRole("dialog")).toBeDefined()
 })
})
