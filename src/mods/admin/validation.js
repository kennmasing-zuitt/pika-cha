// Mirrors the server's product rules (utils/validators.js): name and description are non-empty
// strings, price is a number above 0 (ECA-34S: the server refuses 0). The client trims and checks before any
// request; the server's own 400 text still reaches the form if something slips through.
export const PRODUCT_MESSAGES = {
    name: "Name is required.",
    description: "Description is required.",
    price: "Price must be a number.",
    priceZero: "Price must be more than 0.",
};

// Plain decimals only: "0", "0.00", "12.5", ".5". No sign, no exponent, no hex.
const DECIMAL = /^(\d+\.?\d*|\.\d+)$/;

function parsePrice(text) {
    const trimmed = String(text ?? "").trim();
    if (!DECIMAL.test(trimmed)) return null;
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : null;
}

export function validateProduct(values) {
    const errors = {};
    if (!String(values.name ?? "").trim()) errors.name = PRODUCT_MESSAGES.name;
    if (!String(values.description ?? "").trim()) {
        errors.description = PRODUCT_MESSAGES.description;
    }
    const price = parsePrice(values.price);
    if (price === null) {
        // A leading "-" is a number below 0, not a typo: same line as 0.
        errors.price = /^\s*-\.?\d/.test(String(values.price ?? ""))
            ? PRODUCT_MESSAGES.priceZero
            : PRODUCT_MESSAGES.price;
    } else if (price <= 0) {
        errors.price = PRODUCT_MESSAGES.priceZero;
    }
    return errors;
}

// The request body: trimmed strings, price as a JSON number (the server rejects "5").
export function toPayload(values) {
    return {
        name: String(values.name).trim(),
        description: String(values.description).trim(),
        price: parsePrice(values.price),
    };
}
