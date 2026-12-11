const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

// The server stores a plain number with no unit: show it as US dollars.
export function formatPrice(value) {
    return usd.format(Number(value));
}
