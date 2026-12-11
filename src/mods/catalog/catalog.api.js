import { api } from "../../api.js";

// GET /products/active -> 200 [ { _id, name, description, price, isActive, ... } ]
export async function listActive() {
    const { data } = await api.get("/products/active");
    return data;
}

// GET /products/:id -> 200 product | 400 { error: "Invalid product ID" } | 404 { error: "Product not found" }
// The server does not check isActive here: an archived product still answers 200.
export async function getProduct(id) {
    const { data } = await api.get(`/products/${id}`);
    return data;
}
