/** Versioned signed QR; only the server verifies its signature and expiry. */
export const kioskQrPattern = /^CEH2K\.([1-9][0-9]*)\.([1-9][0-9]*)\.(IN|OUT|CLOSED)\.([0-9]{1,12})\.([A-Za-z0-9_-]{43})$/
export const manualCodePattern = /^[A-HJ-NP-Z2-9]{8}$/
export const normalizeManualCode = (code: string) => code.toUpperCase().replace(/[\s-]/g, "")
export const formatManualCode = (code: string) => code.slice(0, 4) + "-" + code.slice(4)
