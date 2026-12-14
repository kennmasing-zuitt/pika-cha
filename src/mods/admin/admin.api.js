import { api } from "../../api.js";

// GET /products/all (admin only) -> 200 [ { _id, name, description, price, isActive, ... } ]
// 401 { auth, message: "No Token" } without a token, 403 { auth: "Failed", message: "Action Forbidden" } for a shopper.
export async function listAll() {
    const { data } = await api.get("/products/all");
    return data;
}

// POST /products (admin only) { name, description, price: number } -> 201 the new product.
// 400 { error: "Name must be a non-empty string" | "Description must be a non-empty string" |
// "Price must be more than 0." (price 0) | "Price must be a non-negative number" (negative or not a number) },
// 401 / 403 { message }.
export async function createProduct({ name, description, price }) {
    const { data } = await api.post("/products", { name, description, price });
    return data;
}

// PATCH /products/:productId/update (admin only) { name, description, price: number }
// -> 200 { success: true, message: "Product updated successfully" } (NOT the product: read it again).
// 400 { error } for a bad id, empty name, empty description, price 0 ("Price must be more than 0."),
// or a negative / non-number price ("Price must be a non-negative number"),
// 404 { error: "Product not found" }, 401 / 403 { message }.
export async function updateProduct(id, { name, description, price }) {
    const { data } = await api.patch(`/products/${id}/update`, { name, description, price });
    return data;
}

// PATCH /products/:productId/archive (admin only) { reason?: "out_of_stock" | "discontinued" } -> 200 { success: true, message: "Product archived successfully" },
// or 200 { message: "Product already archived", archivedProduct } (no `success`). Both mean "now inactive".
// The body does not carry the product. 400 { error } for a reason that is neither value,
// 404 { error: "Product not found" }, 401 / 403 { message }.
// No id check on this route: a malformed id is a 500 { error: { message: "Cast to ObjectId failed ..." } }.
export async function archiveProduct(id, reason) {
    const { data } = await api.patch(`/products/${id}/archive`, reason ? { reason } : {});
    return data;
}

// PATCH /products/:productId/activate (admin only) -> 200 { success: true, message: "Product activated successfully" },
// or 200 { message: "Product already active", activateProduct }. Both mean "now active".
// 404 { message: "Product not found" } (note: `message`, not `error`), 401 / 403 { message }.
// No id check on this route either: a malformed id is a 500 like archive.
export async function activateProduct(id) {
    const { data } = await api.patch(`/products/${id}/activate`);
    return data;
}

// GET /orders/all-orders (admin only) -> 200 { orders: [ { _id, userId, productsOrdered: [ { productId, quantity,
// subtotal } ], totalPrice, orderedOn, status, user: { email, firstName, lastName } | null } ] }.
// Items carry the product id only: names come from listAll. 401 / 403 { message }.
export async function listOrders() {
    const { data } = await api.get("/orders/all-orders");
    return data;
}

// GET /users/all (admin only) -> 200 { users: [ { _id, firstName, lastName, email, isAdmin } ] } (never a password).
// 401 { message: "No Token" } without a token, 403 { message: "Action Forbidden" } for a shopper.
export async function listUsers() {
    const { data } = await api.get("/users/all");
    return data;
}

// PATCH /users/:id/set-as-admin (admin only) -> 200 { message: "User updated as admin successfully", user }, or
// 200 { message: "User is already an admin", user }. Both mean "now an admin". 400 { message: "Invalid user ID" },
// 404 { message: "User not found" }, 401 / 403 { message }.
export async function setAsAdmin(id) {
    const { data } = await api.patch(`/users/${id}/set-as-admin`);
    return data;
}
