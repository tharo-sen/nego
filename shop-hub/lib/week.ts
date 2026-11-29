const PHNOM_PENH_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Monday 00:00 Asia/Phnom_Penh, as a UTC instant. Matches the SQL view. */
export function phnomPenhWeekStart(now = new Date()): Date {
  const shifted = new Date(now.getTime() + PHNOM_PENH_OFFSET_MS);
  const day = shifted.getUTCDay();
  const mondayOffset = day === 0 ? 6 : day - 1;
  const monday = new Date(shifted);
  monday.setUTCDate(shifted.getUTCDate() - mondayOffset);
  monday.setUTCHours(0, 0, 0, 0);
  return new Date(monday.getTime() - PHNOM_PENH_OFFSET_MS);
}
