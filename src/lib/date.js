const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
});

// An order date as day, short month, year: "14 Dec 2026" (UTC, so every admin sees the same day).
export function formatOrderDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return day.format(date).replace("Sept", "Sep");
}
