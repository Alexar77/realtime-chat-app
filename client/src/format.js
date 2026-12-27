const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const longDate = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
export const formatTime = (date) => time.format(new Date(date));

export function formatDay(date, now = new Date()) {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, now)) return "Today";
  if (sameDay(date, yesterday)) return "Yesterday";
  return longDate.format(new Date(date));
}

export const formatShort = (date, now = new Date()) =>
  sameDay(date, now) ? formatTime(date) : shortDate.format(new Date(date));
