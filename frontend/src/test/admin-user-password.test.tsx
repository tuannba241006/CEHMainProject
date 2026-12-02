import type { ReactNode } from "react"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { beforeEach, describe, expect, it, vi } from "vitest"
import AdminPortal from "../screens/admin/AdminPortal"

const { createInternalUser, showToast } = vi.hoisted(() => ({
  createInternalUser: vi.fn(),
  showToast: vi.fn(),
}))

vi.mock("../api/services/admin.service", () => ({
  adminService: {
    users: async () => ({ data: [] }),
    organizations: async () => ({ data: [] }),
    topics: async () => ({ data: [] }),
    createInternalUser,
  },
}))

vi.mock("../context/AppContext", () => ({
  useApp: () => ({ events: [], tickets: [], certificates: [], attendanceRecords: [] }),
}))
vi.mock("../components/Toast", () => ({ useToast: () => ({ showToast }) }))
vi.mock("../screens/admin/AdminLayout", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}))

async function openCreationForm() {
  await act(async () => {
    render(
      <MemoryRouter>
        <AdminPortal section="users" />
      </MemoryRouter>,
    )
  })
  fireEvent.click(screen.getByRole("button", { name: "Tạo mới" }))
  const form = within(screen.getByRole("dialog", { name: "Tạo tài khoản nội bộ" }))
  fireEvent.change(form.getByLabelText(/^Họ tên/), { target: { value: "Cán bộ kiểm thử" } })
  fireEvent.change(form.getByLabelText(/^Email/), { target: { value: "fixture-admin@uit.edu.vn" } })
  fireEvent.change(form.getByLabelText("Loại tài khoản"), { target: { value: "Admin" } })
  return form
}

describe("Admin internal account creation", () => {
  const initialPassword = "synthetic-admin-password!"

  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    showToast.mockReset()
    createInternalUser.mockReset()
    createInternalUser.mockResolvedValue({ success: true })
  })

  it("requires an initial password within the backend length limits", async () => {
    const form = await openCreationForm()
    const password = form.getByLabelText(/^Mật khẩu/)
    const submit = form.getByRole("button", { name: "Lưu" })

    expect((password as HTMLInputElement).value === "").toBe(true)
    expect(password).toHaveAttribute("type", "password")
    expect(password).toHaveAttribute("autocomplete", "new-password")
    fireEvent.click(submit)
    expect(form.getByText("Trường bắt buộc")).toBeInTheDocument()
    fireEvent.change(password, { target: { value: "short" } })
    fireEvent.click(submit)
    expect(form.getByText(/tối thiểu 8 ký tự/)).toBeInTheDocument()
    fireEvent.change(password, { target: { value: "x".repeat(73) } })
    fireEvent.click(submit)
    expect(form.getByText(/tối đa 72 ký tự/)).toBeInTheDocument()
    expect(createInternalUser).not.toHaveBeenCalled()
  })

  it("sends the entered password only in the creation call", async () => {
    const form = await openCreationForm()
    fireEvent.change(form.getByLabelText(/^Mật khẩu/), { target: { value: initialPassword } })
    fireEvent.click(form.getByRole("button", { name: "Lưu" }))

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(createInternalUser).toHaveBeenCalledExactlyOnceWith({
      ho_ten: "Cán bộ kiểm thử",
      email: "fixture-admin@uit.edu.vn",
      loai_tai_khoan: "Admin",
      ma_don_vi_to_chuc: undefined,
      mat_khau: initialPassword,
    })
    expect(showToast).toHaveBeenCalledExactlyOnceWith("Đã tạo tài khoản thành công.", "success")
    expect(JSON.stringify(localStorage)).not.toContain(initialPassword)
    expect(JSON.stringify(sessionStorage)).not.toContain(initialPassword)
  })

  it("clears the password after a failed request and hides it from errors", async () => {
    createInternalUser.mockRejectedValueOnce(new Error(`Không hợp lệ: ${initialPassword}`))
    const form = await openCreationForm()
    const password = form.getByLabelText(/^Mật khẩu/)
    fireEvent.change(password, { target: { value: initialPassword } })
    fireEvent.click(form.getByRole("button", { name: "Lưu" }))

    await waitFor(() => expect(form.getByRole("alert")).toBeInTheDocument())
    expect(password).toHaveValue("")
    expect(form.getByRole("alert")).not.toHaveTextContent(initialPassword)
    expect(JSON.stringify(showToast.mock.calls)).not.toContain(initialPassword)
    expect(JSON.stringify(localStorage)).not.toContain(initialPassword)
    expect(JSON.stringify(sessionStorage)).not.toContain(initialPassword)
  })
})
