import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { fakeAdapter } from "../../mocks/http.js";
import {
    serverError500,
    shopperDetails,
    updatePassword200,
    updatePassword400,
    updatePassword401,
} from "../../mocks/users.js";
import { useAuthStore } from "./auth.store.js";
import ProfilePage from "./pages/ProfilePage.vue";

const original = api.defaults.adapter;
beforeEach(() => localStorage.clear());
afterEach(() => {
    api.defaults.adapter = original;
});

async function mountProfile(routes = {}) {
    const calls = [];
    const bodies = [];
    const adapter = fakeAdapter(routes, calls);
    api.defaults.adapter = (config) => {
        if (config.data) bodies.push(JSON.parse(config.data));
        return adapter(config);
    };
    const pinia = createPinia();
    setActivePinia(pinia);
    useAuthStore().user = { ...shopperDetails };
    const wrapper = mount(ProfilePage, { global: { plugins: [pinia] } });
    await flushPromises();
    return { wrapper, calls, bodies };
}

const type = async (wrapper, current, next, confirm) => {
    await wrapper.find("#profile-currentPassword").setValue(current);
    await wrapper.find("#profile-newPassword").setValue(next);
    await wrapper.find("#profile-confirm").setValue(confirm);
};
const submit = async (wrapper) => {
    await wrapper.find("form").trigger("submit");
    await flushPromises();
};
const patch = { "PATCH /users/update-password": { status: 200, data: updatePassword200 } };

describe("ProfilePage details", () => {
    it("shows PROFILE with name, email and mobile number from the signed-in user, no request made", async () => {
        const { wrapper, calls } = await mountProfile();
        expect(wrapper.find("h1").text()).toBe("Profile");
        expect(wrapper.find('[data-profile="name"]').text()).toBe("James Doe");
        expect(wrapper.find('[data-profile="email"]').text()).toBe("jamesdoe@mail.com");
        expect(wrapper.find('[data-profile="mobile"]').text()).toBe("09171234567");
        expect(wrapper.findAll(".cm-profile-item dt").map((dt) => dt.text())).toEqual([
            "Name",
            "Email",
            "Mobile number",
        ]);
        expect(calls).toEqual([]);
    });

    it("shows no password anywhere in the details", async () => {
        const { wrapper } = await mountProfile();
        expect(wrapper.find(".cm-profile-list").text()).not.toMatch(/password/i);
    });
});

describe("ProfilePage change password", () => {
    it("has three password fields and one primary SAVE PASSWORD button", async () => {
        const { wrapper } = await mountProfile();
        expect(wrapper.findAll("form label").map((l) => l.text())).toEqual([
            "Current password",
            "New password",
            "Confirm new password",
        ]);
        expect(
            wrapper.findAll("form input").every((i) => i.attributes("type") === "password"),
        ).toBe(true);
        expect(wrapper.findAll("button")).toHaveLength(1);
        expect(wrapper.find("button").text()).toBe("Save password");
        expect(wrapper.find("button").classes()).toContain("btn-primary");
    });

    it("blocks a short, unmatched and empty-current form and sends nothing", async () => {
        const { wrapper, calls } = await mountProfile(patch);
        await type(wrapper, "", "short", "other");
        await submit(wrapper);
        expect(wrapper.findAll(".cm-field-error").map((e) => e.text())).toEqual([
            "Enter your current password.",
            "Use 8 or more characters.",
            "Passwords don't match.",
        ]);
        expect(wrapper.find("#profile-newPassword").attributes("aria-invalid")).toBe("true");
        expect(calls).toEqual([]);
        expect(wrapper.find(".cm-alert-success").exists()).toBe(false);
    });

    it("sends one PATCH with exactly currentPassword and newPassword, clears the fields and says so", async () => {
        const { wrapper, calls, bodies } = await mountProfile(patch);
        await type(wrapper, "oldpass12", "longenough1", "longenough1");
        await submit(wrapper);
        expect(calls).toEqual(["PATCH /users/update-password"]);
        expect(bodies).toEqual([{ currentPassword: "oldpass12", newPassword: "longenough1" }]);
        expect(wrapper.findAll("form input").map((i) => i.element.value)).toEqual(["", "", ""]);
        expect(wrapper.find(".cm-alert-success[role=status]").text()).toBe("Password changed.");
        expect(wrapper.find(".cm-field-error").exists()).toBe(false);
    });

    it("maps a 401 to `Current password is wrong.` under the current field, keeps the fields, no success line", async () => {
        const { wrapper } = await mountProfile({
            "PATCH /users/update-password": { status: 401, data: updatePassword401 },
        });
        await type(wrapper, "wrong-pass", "longenough1", "longenough1");
        await submit(wrapper);
        const error = wrapper.find("#profile-currentPassword-error");
        expect(error.text()).toBe("Current password is wrong.");
        const input = wrapper.find("#profile-currentPassword");
        expect(input.attributes("aria-invalid")).toBe("true");
        expect(input.attributes("aria-describedby")).toBe("profile-currentPassword-error");
        expect(input.element.value).toBe("wrong-pass");
        expect(wrapper.find("#profile-newPassword").element.value).toBe("longenough1");
        expect(wrapper.find(".cm-alert-success").exists()).toBe(false);
    });

    it.each([
        [400, updatePassword400, "Password must be at least 8 characters long"],
        [500, serverError500, "Internal Server Error"],
    ])(
        "shows a %s from the server under the button and keeps the fields",
        async (status, data, text) => {
            const { wrapper } = await mountProfile({
                "PATCH /users/update-password": { status, data },
            });
            await type(wrapper, "oldpass12", "longenough1", "longenough1");
            await submit(wrapper);
            expect(wrapper.find(".cm-banner-error[role=alert]").text()).toBe(text);
            expect(wrapper.find("#profile-currentPassword").element.value).toBe("oldpass12");
            expect(wrapper.find(".cm-alert-success").exists()).toBe(false);
        },
    );

    it("does not send a second request while one is running", async () => {
        const calls = [];
        let release;
        api.defaults.adapter = (config) => {
            calls.push(config.url);
            return new Promise((resolve) => {
                release = () =>
                    resolve({ status: 200, data: updatePassword200, config, headers: {} });
            });
        };
        const pinia = createPinia();
        setActivePinia(pinia);
        useAuthStore().user = { ...shopperDetails };
        const wrapper = mount(ProfilePage, { global: { plugins: [pinia] } });
        await type(wrapper, "oldpass12", "longenough1", "longenough1");
        await wrapper.find("form").trigger("submit");
        await wrapper.find("form").trigger("submit");
        expect(calls).toEqual(["/users/update-password"]);
        expect(wrapper.find("button").attributes("disabled")).toBeDefined();
        release();
        await flushPromises();
    });
});
