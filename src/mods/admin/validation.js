// Mirrors the server's product rules (utils/validators.js): name and description are non-empty
// strings, price is a number of 0 or more (0 is allowed). The client trims and checks before any
// request; the server's own 400 text still reaches the form if something slips through.
export const PRODUCT_MESSAGES = {
    name: "Name is required.",
    description: "Description is required.",
    price: "Price must be a number of 0 or more.",
};

// Plain decimals only: "0", "0.00", "12.5", ".5". No sign, no exponent, no hex.
const DECIMAL = /^(\d+\.?\d*|\.\d+)$/;

function parsePrice(text) {
    const trimmed = String(text ?? "").trim();
    if (!DECIMAL.test(trimmed)) return null;
    const value = Number(trimmed);
    return Number.isFinite(value) && value >= 0 ? value : null;
}

export function validateProduct(values) {
    const errors = {};
    if (!String(values.name ?? "").trim()) errors.name = PRODUCT_MESSAGES.name;
    if (!String(values.description ?? "").trim()) {
        errors.description = PRODUCT_MESSAGES.description;
    }
    if (parsePrice(values.price) === null) errors.price = PRODUCT_MESSAGES.price;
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
