import { api } from "../../api.js";

// POST /users/register -> 201 { message, user }. The server's `user` includes the password hash,
// so only the status leaves this function: the body is never stored or shown.
export async function register({ firstName, lastName, email, mobileNo, password }) {
    const { status } = await api.post("/users/register", {
        firstName,
        lastName,
        email,
        mobileNo,
        password,
    });
    return status;
}

// POST /users/login -> 200 { message, access }. Only the token leaves this function.
export async function login({ email, password }) {
    const { data } = await api.post("/users/login", { email, password });
    return data.access;
}

// GET /users/details (Bearer) -> 200 user with `isAdmin`; the server blanks the password field.
export async function fetchMe() {
    const { data } = await api.get("/users/details");
    return data;
}
