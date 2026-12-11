import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { fakeAdapter } from "../../mocks/http.js";
import {
    adminDetails,
    badToken403,
    login200,
    noEmail404,
    shopperDetails,
    userNotFound404,
    wrongPassword401,
} from "../../mocks/users.js";
import { useAuthStore } from "./auth.store.js";

const original = api.defaults.adapter;
const credentials = { email: "jamesdoe@mail.com", password: "abcdefgh" };
let calls;

beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    calls = [];
});
afterEach(() => {
    api.defaults.adapter = original;
});

const serve = (routes) => {
    api.defaults.adapter = fakeAdapter(routes, calls);
};
const loginOk = { "POST /users/login": { status: 200, data: login200 } };

describe("auth store: login", () => {
    it("saves the token, loads the shopper and calls login then details", async () => {
        serve({ ...loginOk, "GET /users/details": { status: 200, data: shopperDetails } });
        const auth = useAuthStore();
        await auth.login(credentials);
        expect(localStorage.getItem("token")).toBe(login200.access);
        expect(auth.token).toBe(login200.access);
        expect(auth.role).toBe("shopper");
        expect(auth.isLoggedIn).toBe(true);
        expect(auth.isAdmin).toBe(false);
        expect(calls).toEqual(["POST /users/login", "GET /users/details"]);
    });

    it("knows the admin", async () => {
        serve({ ...loginOk, "GET /users/details": { status: 200, data: adminDetails } });
        const auth = useAuthStore();
        await auth.login(credentials);
        expect(auth.role).toBe("admin");
        expect(auth.isAdmin).toBe(true);
    });

    it.each([
        [401, wrongPassword401],
        [404, noEmail404],
    ])("saves no token on a %i and does not ask for details", async (status, data) => {
        serve({ "POST /users/login": { status, data } });
        const auth = useAuthStore();
        const err = await auth.login(credentials).catch((e) => e);
        expect(err.response.status).toBe(status);
        expect(localStorage.getItem("token")).toBeNull();
        expect(auth.token).toBeNull();
        expect(auth.role).toBe("guest");
        expect(calls).toEqual(["POST /users/login"]);
    });

    it("removes the token again when the details call fails", async () => {
        serve({ ...loginOk, "GET /users/details": { status: 404, data: userNotFound404 } });
        const auth = useAuthStore();
        await expect(auth.login(credentials)).rejects.toBeTruthy();
        expect(localStorage.getItem("token")).toBeNull();
        expect(auth.token).toBeNull();
        expect(auth.user).toBeNull();
    });
});

describe("auth store: restore", () => {
    it("without a token it asks nothing and stays a guest", async () => {
        serve({});
        const auth = useAuthStore();
        await auth.restore();
        expect(calls).toEqual([]);
        expect(auth.role).toBe("guest");
    });

    it("with a token it loads the user, once", async () => {
        localStorage.setItem("token", "T0KEN");
        serve({ "GET /users/details": { status: 200, data: shopperDetails } });
        const auth = useAuthStore();
        await auth.restore();
        await auth.restore();
        expect(auth.role).toBe("shopper");
        expect(calls).toEqual(["GET /users/details"]);
    });

    it.each([
        [403, badToken403],
        [404, userNotFound404],
        [401, { message: "No Token" }],
    ])("clears the token on a %i", async (status, data) => {
        localStorage.setItem("token", "T0KEN");
        serve({ "GET /users/details": { status, data } });
        const auth = useAuthStore();
        await auth.restore();
        expect(localStorage.getItem("token")).toBeNull();
        expect(auth.token).toBeNull();
        expect(auth.role).toBe("guest");
    });

    it("keeps the token on a 500 and tries again on the next call", async () => {
        localStorage.setItem("token", "T0KEN");
        serve({ "GET /users/details": { status: 500, data: { error: "boom" } } });
        const auth = useAuthStore();
        await auth.restore();
        expect(localStorage.getItem("token")).toBe("T0KEN");
        expect(auth.role).toBe("guest");
        serve({ "GET /users/details": { status: 200, data: shopperDetails } });
        await auth.restore();
        expect(auth.role).toBe("shopper");
    });
});

describe("auth store: logout", () => {
    it("empties the token and the user", async () => {
        serve({ ...loginOk, "GET /users/details": { status: 200, data: shopperDetails } });
        const auth = useAuthStore();
        await auth.login(credentials);
        auth.logout();
        expect(localStorage.getItem("token")).toBeNull();
        expect(auth.token).toBeNull();
        expect(auth.user).toBeNull();
        expect(auth.role).toBe("guest");
    });
});
