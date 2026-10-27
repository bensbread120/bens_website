// Money is stored and calculated in integer cents.

// "$1,234.50", "1234.5" or "1234" → 123450. Blank → null; anything else → NaN.
export function parseMoney(input: string | null | undefined): number | null {
  const value = (input ?? "").trim().replace(/[$,\s]/g, "")
  if (value === "") return null
  if (!/^-?\d+(\.\d{0,2})?$/.test(value)) return NaN
  return Math.round(Number(value) * 100)
}

export function fmtMoney(cents: number, { exact = false }: { exact?: boolean } = {}): string {
  const dollars = Math.abs(cents) / 100
  const text = dollars.toLocaleString("en-AU", {
    minimumFractionDigits: exact ? 2 : 0,
    maximumFractionDigits: exact ? 2 : 0,
  })
  return `${cents < 0 ? "−" : ""}$${text}`
}

// For prefilling inputs: 123450 → "1234.50"
export function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return ""
  return (cents / 100).toFixed(2).replace(/\.00$/, "")
}
