import type { BucketStatus } from "./plan"

export const STATUS_LABELS: Record<BucketStatus, string> = {
  "on-track": "On track",
  behind: "Behind",
  ahead: "Ahead",
  funded: "Funded",
  refilling: "Refilling",
  "no-balance": "No balance",
  incomplete: "Needs setup",
}

// Tailwind classes for the status pill
export const STATUS_STYLES: Record<BucketStatus, string> = {
  "on-track": "bg-green-100 text-green-800",
  behind: "bg-red-100 text-red-800",
  ahead: "bg-blue-100 text-blue-800",
  funded: "bg-green-100 text-green-800",
  refilling: "bg-amber-100 text-amber-800",
  "no-balance": "bg-gray-100 text-gray-700",
  incomplete: "bg-gray-100 text-gray-700",
}

export const INTERVALS = [
  { months: 1, label: "Monthly" },
  { months: 3, label: "Quarterly" },
  { months: 6, label: "Every 6 months" },
  { months: 12, label: "Yearly" },
  { months: 24, label: "Every 2 years" },
  { months: 36, label: "Every 3 years" },
]

export function intervalLabel(months: number): string {
  return INTERVALS.find((i) => i.months === months)?.label ?? `Every ${months} months`
}
