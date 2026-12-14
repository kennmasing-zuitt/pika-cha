import { api } from "../../api.js";

// GET /orders/my-orders (shopper only; an admin gets 403) -> 200 { orders: [ { _id, productsOrdered:
// [ { productId, quantity, subtotal } ], totalPrice, orderedOn } ] } | 404 { message: "No orders found" }.
// A 404 is the empty state, not an error: it returns []. Any other error is rethrown.
export async function getMyOrders() {
    try {
        const { data } = await api.get("/orders/my-orders");
        return data.orders ?? [];
    } catch (err) {
        if (err?.response?.status === 404) return [];
        throw err;
    }
}
