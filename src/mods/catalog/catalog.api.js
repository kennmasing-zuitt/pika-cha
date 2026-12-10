import { api } from "../../api.js";

// GET /products/active -> 200 [ { _id, name, description, price, isActive, ... } ]
export async function listActive() {
    const { data } = await api.get("/products/active");
    return data;
}
