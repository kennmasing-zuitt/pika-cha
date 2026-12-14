import { afterEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { messageOf } from "../../lib/apiError.js";
import { fakeAdapter } from "../../mocks/http.js";
import {
    adminDetails,
    badEmail400,
    login200,
    registered201,
    updatePassword200,
    updatePassword401,
    wrongPassword401,
} from "../../mocks/users.js";
import { changePassword, fetchMe, login, register } from "./auth.api.js";

const original = api.defaults.adapter;
afterEach(() => {
    api.defaults.adapter = original;
});

const payload = {
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.com",
    mobileNo: "09171234567",
    password: "abcdefgh",
};

describe("register", () => {
    it("posts the five fields to /users/register and returns only the status", async () => {
        const calls = [];
        let sent;
        const adapter = fakeAdapter(
            { "POST /users/register": { status: 201, data: registered201 } },
            calls,
        );
        api.defaults.adapter = (config) => {
            sent = JSON.parse(config.data);
            return adapter(config);
        };
        const result = await register({ ...payload, extra: "dropped" });
        expect(calls).toEqual(["POST /users/register"]);
        expect(sent).toEqual(payload);
        expect(result).toBe(201);
    });

    it("rejects on a 400 and the message can be read", async () => {
        api.defaults.adapter = fakeAdapter({
            "POST /users/register": { status: 400, data: badEmail400 },
        });
        const err = await register(payload).catch((e) => e);
        expect(err.response.status).toBe(400);
        expect(messageOf(err)).toBe("Invalid email format");
    });
});

describe("login", () => {
    it("posts email and password to /users/login and returns only the access token", async () => {
        const calls = [];
        let sent;
        const adapter = fakeAdapter(
            { "POST /users/login": { status: 200, data: login200 } },
            calls,
        );
        api.defaults.adapter = (config) => {
            sent = JSON.parse(config.data);
            return adapter(config);
        };
        const result = await login({
            email: "jamesdoe@mail.com",
            password: "abcdefgh",
            extra: "x",
        });
        expect(calls).toEqual(["POST /users/login"]);
        expect(sent).toEqual({ email: "jamesdoe@mail.com", password: "abcdefgh" });
        expect(result).toBe(login200.access);
    });

    it("rejects on a 401 and the message can be read", async () => {
        api.defaults.adapter = fakeAdapter({
            "POST /users/login": { status: 401, data: wrongPassword401 },
        });
        const err = await login({ email: "a@b.c", password: "x" }).catch((e) => e);
        expect(err.response.status).toBe(401);
        expect(messageOf(err)).toBe("Incorrect email or password");
    });
});

describe("fetchMe", () => {
    it("gets /users/details with the saved token as Bearer", async () => {
        localStorage.setItem("token", "T0KEN");
        let auth;
        const adapter = fakeAdapter({ "GET /users/details": { status: 200, data: adminDetails } });
        api.defaults.adapter = (config) => {
            auth = config.headers.Authorization;
            return adapter(config);
        };
        const user = await fetchMe();
        expect(user.isAdmin).toBe(true);
        expect(auth).toBe("Bearer T0KEN");
        localStorage.clear();
    });
});

describe("changePassword", () => {
    it("sends PATCH /users/update-password with exactly currentPassword and newPassword, returns the status", async () => {
        const calls = [];
        let sent;
        const adapter = fakeAdapter(
            { "PATCH /users/update-password": { status: 200, data: updatePassword200 } },
            calls,
        );
        api.defaults.adapter = (config) => {
            sent = JSON.parse(config.data);
            return adapter(config);
        };
        const status = await changePassword({
            currentPassword: "oldpass12",
            newPassword: "longenough1",
            confirm: "dropped",
        });
        expect(calls).toEqual(["PATCH /users/update-password"]);
        expect(Object.keys(sent).sort()).toEqual(["currentPassword", "newPassword"]);
        expect(status).toBe(200);
    });

    it("rejects on a 401 and the server's text can be read", async () => {
        api.defaults.adapter = fakeAdapter({
            "PATCH /users/update-password": { status: 401, data: updatePassword401 },
        });
        const err = await changePassword({
            currentPassword: "x",
            newPassword: "longenough1",
        }).catch((e) => e);
        expect(err.response.status).toBe(401);
        expect(messageOf(err)).toBe("Current password is wrong.");
    });
});
