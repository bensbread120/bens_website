// Meal weeks run Sunday to Saturday, because the shopping is done on Sunday. Pure: no DB access.
// (Training weeks run Monday to Sunday; see src/lib/training/dates.ts.)

import { addDays, fromISODate, type ISODate } from "../training/dates"

export const MEAL_DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

// The Sunday on or before the date
export function mealWeekStart(iso: ISODate): ISODate {
  return addDays(iso, -fromISODate(iso).getUTCDay())
}

export function weekDates(weekStart: ISODate): ISODate[] {
  return [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(weekStart, i))
}
