/**
 * Formats a date of the API, `YYYY-MM-DD HH:MM:SS`, in the order of the document's language.
 * The API gives no time zone, so the digits show as sent.
 */
export const formatDateTime = (value: string): string => {
  const parts = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(value);
  if (!parts) {
    return value;
  }
  const [year, month, day, hour, minute] = parts.slice(1).map(Number);
  const language = document.documentElement.lang.replace(/_/g, '-');
  return new Intl.DateTimeFormat(language || undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    // Read and written as UTC, so no hour is converted or skipped
    timeZone: 'UTC',
  }).format(Date.UTC(year, month - 1, day, hour, minute));
};
