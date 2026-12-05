import { useEffect, useState } from "react"
import { Lock } from "lucide-react"
import Modal from "./Modal"
import { eventsService } from "../api/services/events.service"
import { drlService } from "../api/services/drl.service"
import { getApiErrorMessage } from "../api/errors"
import type { DrlLockStatus } from "../data/contract"

export default function DrlLockButton({ eventId, onLocked, refreshKey }: { eventId: number | string; onLocked?: () => void; refreshKey?: boolean }) {
  const [state, setState] = useState<{ id: string; status: DrlLockStatus; locked: boolean } | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [error, setError] = useState("")
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const id = String(eventId)
  const current = state?.id === id ? state : null

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    setOpen(false)
    setError("")
    async function load() {
      try {
        const response = await eventsService.organizerDetail(eventId)
        if (!active) return
        const status = response.data.drl_lock_status
        if (!status) throw new Error("Chưa lấy được điều kiện chốt ĐRL.")
        setState({ id, status, locked: !!response.data.da_chot_drl })
        setError("")
        const serverNow = Date.parse(response.server_time || "") || Date.now()
        const future = [status.feedback_deadline, status.latest_grace_deadline]
          .filter((value): value is string => !!value)
          .map(value => Date.parse(value) - serverNow).filter(value => value > 0)
        timer = setTimeout(load, Math.max(250, Math.min(30000, ...future)))
      } catch (error) {
        if (!active) return
        setState(null)
        setError(getApiErrorMessage(error))
        timer = setTimeout(load, 30000)
      }
    }
    void load()
    return () => { active = false; clearTimeout(timer) }
  }, [eventId, id, refresh, refreshKey])

  async function confirm() {
    if (busy || !current?.status.can_lock) return
    setBusy(true)
    try {
      await drlService.lock(eventId)
      setState({ id, locked: true, status: { ...current.status, can_lock: false, reason: "Danh sách ĐRL đã khóa chốt." } })
      setOpen(false)
      onLocked?.()
    } catch (error) {
      setError(getApiErrorMessage(error))
    } finally { setBusy(false) }
  }

  return <div className="space-y-2 max-w-lg">
    <button type="button" disabled={busy || !current?.status.can_lock}
      onClick={() => { setError(""); setOpen(true) }}
      className="px-3 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold flex items-center gap-2 disabled:opacity-50">
      <Lock className="w-4 h-4" />{current?.locked ? "ĐRL đã khóa chốt" : "Khóa chốt ĐRL"}
    </button>
    {current?.status.reason && <p role="status" className="text-xs text-slate-600">{current.status.reason}
      {current.status.pending_feedback_count > 0 && current.status.latest_grace_deadline &&
        <> Hạn ân hạn muộn nhất: {new Date(current.status.latest_grace_deadline).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.</>}
    </p>}
    {!current && !error && <p role="status" className="text-xs text-slate-500">Đang kiểm tra điều kiện chốt…</p>}
    {error && !open && <p role="alert" className="text-xs text-rose-700">{error}</p>}
    <button type="button" disabled={busy} onClick={() => setRefresh(value => value + 1)} className="text-xs text-indigo-700 underline">Cập nhật điều kiện chốt</button>
    <Modal open={open} title="Xác nhận khóa chốt ĐRL" onClose={() => { if (!busy) setOpen(false) }}>
      <p className="text-sm text-slate-700">Sau khi chốt, dữ liệu ảnh hưởng kết quả ĐRL không thể chỉnh sửa hoặc nhận thêm khảo sát. Chỉ Admin được mở khóa để cứu xét, kèm lý do và nhật ký kiểm toán.</p>
      {error && <p role="alert" className="text-sm text-rose-700 mt-3">{error}</p>}
      <div className="flex gap-3 mt-5">
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className="px-4 py-2 rounded-xl border">Hủy</button>
        <button type="button" disabled={busy} onClick={() => void confirm()} className="px-4 py-2 rounded-xl bg-amber-600 text-white">{busy ? "Đang khóa chốt…" : "Xác nhận khóa chốt"}</button>
      </div>
    </Modal>
  </div>
}
