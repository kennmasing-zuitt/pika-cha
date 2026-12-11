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
