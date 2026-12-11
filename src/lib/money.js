const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

// The server stores a plain number with no unit: show it as US dollars.
export function formatPrice(value) {
    return usd.format(Number(value));
}

// Subtotal sent when adding to the cart: quantity x price, rounded to cents (a JSON number).
export function lineSubtotal(quantity, price) {
    return Math.round(Number(quantity) * Number(price) * 100) / 100;
}
