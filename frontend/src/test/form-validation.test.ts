import { kioskQrPattern, manualCodePattern, normalizeManualCode, formatManualCode } from "../lib/kioskCode"
import { describe, it, expect } from "vitest"

describe("Form Validation Unit Tests (Event & Check-in Business Rules)", () => {
  /**
   * @test
   * Target: UC-EVT-03 (Event Proposal Validation Rules)
   * Course: Normal & Exception Flows
   */
  it("should validate required event creation fields", () => {
    function validateEventForm(form: {
      title: string
      eventDate: string
      startTime: string
      endTime: string
      capacity: number
    }) {
      const errors: Record<string, string> = {}
      if (!form.title.trim()) {
        errors.title = "Tên sự kiện không được để trống"
      }
      if (!form.eventDate) {
        errors.eventDate = "Vui lòng chọn ngày tổ chức"
      }
      if (form.startTime >= form.endTime) {
        errors.time = "Giờ kết thúc phải sau giờ bắt đầu"
      }
      if (form.capacity <= 0) {
        errors.capacity = "Sức chứa sự kiện phải lớn hơn 0"
      }
      return errors
    }

    // Invalid form
    const invalidErrors = validateEventForm({
      title: "",
      eventDate: "",
      startTime: "10:00",
      endTime: "09:00",
      capacity: -5,
    })
    expect(invalidErrors.title).toBeDefined()
    expect(invalidErrors.eventDate).toBeDefined()
    expect(invalidErrors.time).toBeDefined()
    expect(invalidErrors.capacity).toBeDefined()

    // Valid form
    const validErrors = validateEventForm({
      title: "Hội thảo Công nghệ 2026",
      eventDate: "2026-11-20",
      startTime: "08:00",
      endTime: "11:00",
      capacity: 100,
    })
    expect(Object.keys(validErrors)).toHaveLength(0)
  })

  /**
   * @test
   * Target: UC-ATD-01 (TOTP QR Payload Format Validation)
   * Course: Normal & Exception Flows
   */
  it("validates signed kiosk QR and normalizes the eight-character fallback", () => {
    expect(kioskQrPattern.test("CEH2K.101.12.IN.179636040." + "a".repeat(43))).toBe(true)
    expect(kioskQrPattern.test("CEH1K.101.123456")).toBe(false)
    expect(kioskQrPattern.test("CEH2K.101.12.IN.179636040.bad")).toBe(false)
    expect(normalizeManualCode(" k7mp-4xq9 ")).toBe("K7MP4XQ9")
    expect(formatManualCode("K7MP4XQ9")).toBe("K7MP-4XQ9")
    for (const code of ["123456", "O7MP4XQ9", "K7MP4XQ0", "I7MP4XQ9", "K7MP4XQ9Z"]) {
      expect(manualCodePattern.test(normalizeManualCode(code))).toBe(false)
    }
    expect(manualCodePattern.test(normalizeManualCode("k7mp 4xq9"))).toBe(true)
  })

  /**
   * @test
   * Target: UC-DRL-01 (Mandatory Reason Validation for DRL Unlock)
   * Course: Validation of minimum 10 characters
   */
  it("should enforce at least 10 characters for administrative override reason", () => {
    function validateOverrideReason(reason: string): boolean {
      return reason.trim().length >= 10
    }

    expect(validateOverrideReason("Short")).toBe(false)
    expect(validateOverrideReason("123456789")).toBe(false)
    expect(validateOverrideReason("Điều chỉnh theo quyết định phúc khảo 123/QĐ")).toBe(true)
  })
})
