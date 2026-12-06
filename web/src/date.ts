/** RFC 3339 → `datetime-local` value (`YYYY-MM-DDTHH:mm` in the browser's timezone). */
export function toDateTimeLocal(rfc3339: string | null): string {
  if (!rfc3339) return "";
  const date = new Date(rfc3339);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `datetime-local` value → RFC 3339, or undefined when empty (the Gateway rejects an empty date). */
export function fromDateTimeLocal(local: string): string | undefined {
  if (!local) return undefined;
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}
