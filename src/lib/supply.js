// Supply rules and their copy (ECA-30). The server enforces the same cap and answers 400 when it is passed.
export const MAX_PER_PRODUCT = 5;

export const LIMIT_COPY = `Limited supply: max ${MAX_PER_PRODUCT}`;
export const BLOCKED_COPY = "Remove unavailable items to check out.";
export const LOAD_FAILED_COPY = "Couldn't load this item";

// The tag for a product that GET /products/:id returned with isActive false. "" for an active product (or
// one not loaded yet). unavailableReason: "out_of_stock" | "discontinued" | null (switched off, no reason).
export function unavailableTag(product) {
    if (!product || product.isActive !== false) return "";
    if (product.unavailableReason === "out_of_stock") return "Out of stock";
    if (product.unavailableReason === "discontinued") return "Discontinued";
    return "Not for sale right now";
}
