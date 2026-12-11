import { api } from "../../api.js";

// GET /products/all (admin only) -> 200 [ { _id, name, description, price, isActive, ... } ]
// 401 { auth, message: "No Token" } without a token, 403 { auth: "Failed", message: "Action Forbidden" } for a shopper.
export async function listAll() {
    const { data } = await api.get("/products/all");
    return data;
}

// POST /products (admin only) { name, description, price: number } -> 201 the new product.
// 400 { error: "Name must be a non-empty string" | "Description must be a non-empty string" |
// "Price must be a non-negative number" }, 401 / 403 { message }.
export async function createProduct({ name, description, price }) {
    const { data } = await api.post("/products", { name, description, price });
    return data;
}

// PATCH /products/:productId/update (admin only) { name, description, price: number }
// -> 200 { success: true, message: "Product updated successfully" } (NOT the product: read it again).
// 400 { error } for a bad id, empty name, empty description or a negative / non-number price,
// 404 { error: "Product not found" }, 401 / 403 { message }.
export async function updateProduct(id, { name, description, price }) {
    const { data } = await api.patch(`/products/${id}/update`, { name, description, price });
    return data;
}
