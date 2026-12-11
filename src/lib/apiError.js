// Reads the message out of an axios error. The server answers with `{ message }`,
// `{ error: "text" }` or `{ error: { message } }` (auth.js errorHandler).
export function messageOf(err, fallback = "Something went wrong. Try again.") {
    const body = err?.response?.data;
    if (typeof body?.message === "string" && body.message) return body.message;
    if (typeof body?.error === "string" && body.error) return body.error;
    if (typeof body?.error?.message === "string" && body.error.message) return body.error.message;
    return fallback;
}
