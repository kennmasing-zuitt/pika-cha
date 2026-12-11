import { api } from "../../api.js";

// GET /cart/get-cart -> 200 { cart: { cartItems: [{ productId, quantity, subtotal }], totalPrice } }
// 404 { message: "Cart not found" } = the user has no cart yet: an empty cart, not an error.
export async function getCart() {
    try {
        const { data } = await api.get("/cart/get-cart");
        return data.cart;
    } catch (err) {
        if (err?.response?.status === 404) return null;
        throw err;
    }
}

// POST /cart/add-to-cart { productId, quantity, subtotal } -> 201 { message, cart }
// 400 { error } (bad id, quantity not a positive integer, negative subtotal) | 403 for admins.
// The server adds to an existing line: quantity and subtotal accumulate.
export async function addToCart({ productId, quantity, subtotal }) {
    const { data } = await api.post("/cart/add-to-cart", { productId, quantity, subtotal });
    return data;
}
