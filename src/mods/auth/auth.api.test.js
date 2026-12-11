import { afterEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { messageOf } from "../../lib/apiError.js";
import { fakeAdapter } from "../../mocks/http.js";
import { badEmail400, registered201 } from "../../mocks/users.js";
import { register } from "./auth.api.js";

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
