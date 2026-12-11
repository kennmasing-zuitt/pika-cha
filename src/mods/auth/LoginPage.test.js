import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter, RouterView } from "vue-router";
import { api } from "../../api.js";
import { fakeAdapter, pendingAdapter } from "../../mocks/http.js";
import { activeProducts } from "../../mocks/products.js";
import {
    adminDetails,
    invalidEmail400,
    login200,
    noEmail404,
    serverError500,
    shopperDetails,
    wrongPassword401,
} from "../../mocks/users.js";
import { installGuards, routes } from "../../router/index.js";

const original = api.defaults.adapter;
beforeEach(() => localStorage.clear());
afterEach(() => {
    api.defaults.adapter = original;
});

const base = {
    "GET /products/active": { status: 200, data: activeProducts },
};

async function open(adapterRoutes, path = "/login") {
    const calls = [];
    api.defaults.adapter = adapterRoutes
        ? fakeAdapter({ ...base, ...adapterRoutes }, calls)
        : pendingAdapter();
    const pinia = createPinia();
    setActivePinia(pinia);
    const router = installGuards(createRouter({ history: createMemoryHistory(), routes }));
    router.push(path);
    await router.isReady();
    const wrapper = mount(RouterView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    calls.length = 0;
    return { wrapper, router, calls };
}

const fill = async (wrapper, email = "jamesdoe@mail.com", password = "abcdefgh") => {
    await wrapper.find("#login-email").setValue(email);
    await wrapper.find("#login-password").setValue(password);
};
const submit = async (wrapper) => {
    await wrapper.find("form").trigger("submit");
    await flushPromises();
};
const loginRoutes = (details) => ({
    "POST /users/login": { status: 200, data: login200 },
    "GET /users/details": { status: 200, data: details },
});

describe("LoginPage", () => {
    it("shows two labelled inputs and one button", async () => {
        const { wrapper } = await open({});
        const inputs = wrapper.findAll("main input");
        expect(inputs).toHaveLength(2);
        const labels = inputs.map((i) => wrapper.find(`label[for="${i.attributes("id")}"]`).text());
        expect(labels).toEqual(["Email", "Password"]);
        expect(inputs.map((i) => i.attributes("autocomplete"))).toEqual([
            "username",
            "current-password",
        ]);
        expect(wrapper.find("h1").text()).toBe("Log in");
        expect(wrapper.findAll("main form button")).toHaveLength(1);
        expect(wrapper.find("main .cm-auth-switch a").attributes("href")).toBe("/register");
        expect(wrapper.find("[role=alert]").exists()).toBe(false);
        expect(wrapper.find("[data-state]").exists()).toBe(false);
    });

    it("blocks empty fields and sends nothing", async () => {
        const { wrapper, calls } = await open({});
        await submit(wrapper);
        expect(wrapper.findAll(".cm-field-error").map((e) => e.text())).toEqual([
            "Enter your email.",
            "Enter your password.",
        ]);
        expect(wrapper.find("#login-email").attributes("aria-invalid")).toBe("true");
        expect(wrapper.find("#login-email").attributes("aria-describedby")).toBe(
            "login-email-error",
        );
        expect(calls).toEqual([]);
    });

    it.each([
        [401, wrongPassword401],
        [404, noEmail404],
    ])("shows the wrong-password state on a %i, with no token", async (status, data) => {
        const { wrapper, router, calls } = await open({ "POST /users/login": { status, data } });
        await fill(wrapper, "jamesdoe@mail.com", "not-the-password");
        await submit(wrapper);
        expect(calls).toEqual(["POST /users/login"]);
        expect(wrapper.find("[role=alert]").text()).toBe("Email or password is wrong.");
        expect(localStorage.getItem("token")).toBeNull();
        expect(router.currentRoute.value.path).toBe("/login");
        expect(wrapper.find("#login-email").element.value).toBe("jamesdoe@mail.com");
        expect(wrapper.find("#login-password").element.value).toBe("not-the-password");
        expect(wrapper.find("main form button").attributes("disabled")).toBeUndefined();
    });

    it.each([
        [400, invalidEmail400, "Invalid email format"],
        [500, serverError500, "Internal Server Error"],
    ])("shows the server text on a %i", async (status, data, text) => {
        const { wrapper } = await open({ "POST /users/login": { status, data } });
        await fill(wrapper, "nope", "abcdefgh");
        await submit(wrapper);
        expect(wrapper.find("[role=alert]").text()).toBe(text);
        expect(localStorage.getItem("token")).toBeNull();
    });

    it("sends a shopper to the catalog", async () => {
        const { wrapper, router, calls } = await open(loginRoutes(shopperDetails));
        await fill(wrapper);
        await submit(wrapper);
        expect(calls.slice(0, 2)).toEqual(["POST /users/login", "GET /users/details"]);
        expect(router.currentRoute.value.path).toBe("/");
        expect(localStorage.getItem("token")).toBe(login200.access);
        expect(wrapper.find("h1").text()).toBe("MATCHA");
        expect(wrapper.find(".cm-hero-tagline").text()).toBe("Stone-ground, one bowl at a time.");
    });

    it("sends an admin to /admin", async () => {
        const { wrapper, router } = await open(loginRoutes(adminDetails));
        await fill(wrapper, "admin@mail.com");
        await submit(wrapper);
        expect(router.currentRoute.value.path).toBe("/admin");
        expect(wrapper.find("h1").text()).toBe("Dashboard");
    });

    it("shows the success notice after Register, and hides it on submit", async () => {
        const { wrapper } = await open({}, "/login?registered=1");
        const notice = wrapper.find("[data-state=registered]");
        expect(notice.exists()).toBe(true);
        expect(wrapper.find("[role=status]").text()).toBe(
            "Account created. Log in to start shopping.",
        );
        await submit(wrapper);
        expect(wrapper.find("[role=status]").exists()).toBe(false);
        expect(wrapper.find("[data-state]").exists()).toBe(false);
    });

    it("is busy and disabled while the request is pending", async () => {
        const { wrapper } = await open(null);
        await fill(wrapper);
        await wrapper.find("form").trigger("submit");
        const button = wrapper.find("main form button");
        expect(button.attributes("aria-busy")).toBe("true");
        expect(button.attributes("disabled")).toBeDefined();
    });
});
