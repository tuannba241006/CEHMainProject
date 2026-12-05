import { useEffect, useState } from "react"
import { reportsService } from "../api/services/reports.service"
import { getApiErrorMessage } from "../api/errors"
import type { OrganizerDashboard } from "../data/contract"
import { formatVietnamDateTime } from "../utils/date"

export default function SurveyQualityReport({ eventId }: { eventId: string | number }) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ id: string; data?: OrganizerDashboard; error?: string } | null>(null)
  const id = String(eventId)

  useEffect(() => {
    let active = true
    setResult(null)
    void reportsService.organizerAnalytics(id)
      .then(({ data }) => { if (active) setResult({ id, data }) })
      .catch((error: unknown) => { if (active) setResult({ id, error: getApiErrorMessage(error) }) })
    return () => { active = false }
  }, [id, revision])

  if (!result || result.id !== id) return <p role="status">Đang tải báo cáo khảo sát...</p>
  if (result.error || !result.data) return (
    <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4">
      <p>{result.error || "Chưa nhận được báo cáo khảo sát."}</p>
      <button className="mt-3 rounded-xl border px-4 py-2" onClick={() => setRevision(v => v + 1)}>Thử lại</button>
    </div>
  )
  const data = result.data
  const total = data.tong_so_phan_hoi ?? 0
  const visible = data.du_nguong_hien_thi === true && total >= 5
  const comments = data.phan_hoi_an_danh ?? []
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-purple-200 bg-purple-50 p-4 text-sm text-purple-900">
        <p className="font-semibold">Báo cáo chất lượng bảo vệ phản hồi</p>
        <p className="mt-1 text-xs">CEH chỉ hiển thị điểm và góp ý từ 5 bài nộp hợp lệ. Báo cáo không gắn người gửi; nội dung được lọc thông tin cá nhân theo mẫu và danh tính đã biết. Cơ chế này giảm nguy cơ suy ra danh tính, không bảo đảm ẩn danh tuyệt đối.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([
          ["Số phản hồi đã nhận", total],
          ["Nội dung", visible && data.diem_noi_dung_tb != null ? `${data.diem_noi_dung_tb.toFixed(1)} / 5` : "Không áp dụng"],
          ["Diễn giả", visible && data.diem_dien_gia_tb != null ? `${data.diem_dien_gia_tb.toFixed(1)} / 5` : "Không áp dụng"],
          ["Tổ chức", visible && data.diem_to_chuc_tb != null ? `${data.diem_to_chuc_tb.toFixed(1)} / 5` : "Không áp dụng"],
        ] as const).map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-slate-100 bg-white p-4">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="mt-1 text-xl font-bold text-purple-700">{value}</p>
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
        <p>Hạn khảo sát thông thường: <b>{formatVietnamDateTime(data.han_feedback_thong_thuong)}</b></p>
        <p className="mt-1">{data.da_chot_drl ? "Danh sách đã khóa chốt" : data.cua_so_feedback_thong_thuong_mo ? "Cửa sổ thông thường còn mở" : "Cửa sổ thông thường đã đóng"}</p>
        <p className="mt-1">Trường hợp ân hạn còn cần hoàn tất: <b>{data.so_truong_hop_an_han_cho_hoan_tat ?? 0}</b></p>
        <p className="mt-1 text-xs text-slate-500">Hạn cá nhân được hiển thị riêng trên màn cá nhân hoặc đối soát có quyền. Kết quả CEH phục vụ minh chứng, đối soát.</p>
      </div>
      {total === 0 ? <p className="rounded-2xl bg-white p-6">Chưa có bài khảo sát được nộp.</p> : !visible ? (
        <p className="rounded-2xl bg-white p-6">Chưa đủ ngưỡng 5 phản hồi hợp lệ để hiển thị điểm và góp ý.</p>
      ) : (
        <div className="rounded-2xl border border-slate-100 bg-white p-5">
          <h3 className="font-semibold">Góp ý đã lọc thông tin cá nhân ({data.tong_so_gop_y ?? comments.length})</h3>
          <p className="mt-1 text-xs text-slate-500">Tối đa 20 góp ý có nội dung, sắp xếp theo nội dung. Tổng bài nộp được tính riêng.</p>
          {comments.length === 0 ? <p className="mt-3 text-sm">Không có góp ý bằng chữ.</p> : comments.map((row, index) => (
            <p key={index} className="mt-3 break-words rounded-xl bg-slate-50 p-3 text-sm">{row.y_kien_dong_gop}</p>
          ))}
        </div>
      )}
    </div>
  )
}
