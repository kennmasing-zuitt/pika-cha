import { api } from "../../api.js";

// GET /products/all (admin only) -> 200 [ { _id, name, description, price, isActive, ... } ]
// 401 { auth, message: "No Token" } without a token, 403 { auth: "Failed", message: "Action Forbidden" } for a shopper.
export async function listAll() {
    const { data } = await api.get("/products/all");
    return data;
}
