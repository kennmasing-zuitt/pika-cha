import { flushPromises, mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter, RouterView } from "vue-router";
import { api } from "../../api.js";
import { fakeAdapter, pendingAdapter } from "../../mocks/http.js";
import {
    badEmail400,
    badMobile400,
    badPassword400,
    registered201,
    serverError500,
} from "../../mocks/users.js";
import { routes } from "../../router/index.js";

const original = api.defaults.adapter;
beforeEach(() => localStorage.clear());
afterEach(() => {
    api.defaults.adapter = original;
});

async function open(adapterRoutes, calls = []) {
    api.defaults.adapter = adapterRoutes ? fakeAdapter(adapterRoutes, calls) : pendingAdapter();
    const router = createRouter({ history: createMemoryHistory(), routes });
    router.push("/register");
    await router.isReady();
    const wrapper = mount(RouterView, { global: { plugins: [createPinia(), router] } });
    await flushPromises();
    return { wrapper, router, calls };
}

async function fill(wrapper, overrides = {}) {
    const values = {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        mobileNo: "09171234567",
        password: "abcdefgh",
        passwordConfirm: overrides.password ?? "abcdefgh",
        ...overrides,
    };
    for (const [name, value] of Object.entries(values)) {
        await wrapper.find(`#register-${name}`).setValue(value);
    }
}

const submit = async (wrapper) => {
    await wrapper.find("form").trigger("submit");
    await flushPromises();
};

describe("RegisterPage", () => {
    it("shows six inputs, each with a label", async () => {
        const { wrapper } = await open({});
        const inputs = wrapper.findAll("input");
        expect(inputs).toHaveLength(6);
        const labels = inputs.map((input) =>
            wrapper.find(`label[for="${input.attributes("id")}"]`),
        );
        expect(labels.map((l) => l.text())).toEqual([
            "First name",
            "Last name",
            "Email",
            "Mobile number",
            "Password",
            "Confirm password",
        ]);
        expect(wrapper.find("h1").text()).toBe("Register");
        expect(wrapper.findAll("main button")).toHaveLength(1);
    });

    it.each(["0917123456", "091712345678", ""])(
        "blocks a mobile number of %j and sends nothing",
        async (mobileNo) => {
            const { wrapper, calls } = await open({});
            await fill(wrapper, { mobileNo });
            await submit(wrapper);
            expect(wrapper.text()).toContain("Enter an 11-digit mobile number.");
            expect(wrapper.find("#register-mobileNo").attributes("aria-invalid")).toBe("true");
            expect(calls).toEqual([]);
        },
    );

    it("blocks a 7-character password and sends nothing", async () => {
        const { wrapper, calls } = await open({});
        await fill(wrapper, { password: "abcdefg" });
        await submit(wrapper);
        expect(wrapper.text()).toContain("Password must be at least 8 characters.");
        expect(calls).toEqual([]);
    });

    it("blocks empty fields and sends nothing", async () => {
        const { wrapper, calls } = await open({});
        await submit(wrapper);
        expect(wrapper.findAll(".cm-field-error")).toHaveLength(6);
        expect(calls).toEqual([]);
    });

    it("blocks a confirm password that doesn't match and sends nothing", async () => {
        const { wrapper, calls } = await open({});
        await fill(wrapper, { passwordConfirm: "abcdefgX" });
        await submit(wrapper);
        expect(wrapper.find("#register-passwordConfirm-error").text()).toBe(
            "Passwords don't match.",
        );
        expect(wrapper.find("#register-passwordConfirm").attributes("aria-invalid")).toBe("true");
        expect(calls).toEqual([]);
    });

    it("sends the five server fields only, never the confirm password", async () => {
        const bodies = [];
        const { wrapper } = await open({});
        api.defaults.adapter = async (config) => {
            bodies.push(JSON.parse(config.data));
            return { status: 201, statusText: "201", data: registered201, headers: {}, config };
        };
        await fill(wrapper);
        await submit(wrapper);
        expect(bodies).toHaveLength(1);
        expect(Object.keys(bodies[0]).sort()).toEqual(
            ["email", "firstName", "lastName", "mobileNo", "password"].sort(),
        );
    });

    it.each([
        [400, badEmail400, "Invalid email format"],
        [400, badMobile400, "Mobile number is invalid"],
        [400, badPassword400, "Password must be atleast 8 characters long"],
        [500, serverError500, "Internal Server Error"],
    ])("shows the server answer %i %s on the page", async (status, data, text) => {
        const { wrapper, router, calls } = await open({ "POST /users/register": { status, data } });
        await fill(wrapper);
        await submit(wrapper);
        expect(calls).toEqual(["POST /users/register"]);
        expect(wrapper.find("[role=alert]").text()).toBe(text);
        expect(router.currentRoute.value.path).toBe("/register");
        expect(wrapper.find("main form button").attributes("disabled")).toBeUndefined();
    });

    it("opens the Log in page after a 201, with nothing of the response kept", async () => {
        const { wrapper, router, calls } = await open({
            "POST /users/register": { status: 201, data: registered201 },
        });
        await fill(wrapper);
        await submit(wrapper);
        expect(calls).toEqual(["POST /users/register"]);
        expect(router.currentRoute.value.fullPath).toBe("/login?registered=1");
        expect(wrapper.find("h1").text()).toBe("Log in");
        expect(wrapper.find("[data-state=registered]").exists()).toBe(true);
        expect(wrapper.html()).not.toContain(registered201.user.password);
        expect(wrapper.html()).not.toContain(registered201.message);
        expect(localStorage.length).toBe(0);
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
