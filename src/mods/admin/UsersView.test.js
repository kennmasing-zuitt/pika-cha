import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../../api.js";
import { fakeAdapter } from "../../mocks/http.js";
import {
    adminUserNotFound404,
    allUsers200,
    alreadyAdmin200,
    invalidUserId400,
    madeAdmin200,
    noUsers200,
} from "../../mocks/orders.js";
import { forbidden403 } from "../../mocks/products.js";
import UsersView from "./components/UsersView.vue";

const original = api.defaults.adapter;
afterEach(() => {
    api.defaults.adapter = original;
    document.body.innerHTML = "";
    document.body.style.overflow = "";
});

const [admin, ada, alex] = allUsers200.users;
const setRoute = `PATCH /users/${ada._id}/set-as-admin`;

async function open(users = { status: 200, data: allUsers200 }, routes = {}) {
    const calls = [];
    const sent = [];
    const inner = fakeAdapter({ "GET /users/all": users, ...routes }, calls);
    api.defaults.adapter = (config) => {
        if (config.method === "patch") sent.push(config.url);
        return inner(config);
    };
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: "/", name: "Home", component: { template: "<i/>" } },
            { path: "/dashboard", name: "Dashboard", component: { template: "<i/>" } },
        ],
    });
    router.push("/dashboard");
    await router.isReady();
    const wrapper = mount(UsersView, { global: { plugins: [router] }, attachTo: document.body });
    await flushPromises();
    return { wrapper, router, calls, sent };
}

const rows = (wrapper) => wrapper.findAll(".cm-user");
const makeButton = (wrapper, i) => rows(wrapper)[i].find(".cm-user-make");
const dialog = (wrapper) => wrapper.find("[role=dialog]");

describe("UsersView", () => {
    it("lists every user from GET /users/all as a headerless card list", async () => {
        const { wrapper, calls } = await open();
        expect(calls).toEqual(["GET /users/all"]);
        expect(wrapper.find("table, thead, th").exists()).toBe(false);
        expect(
            rows(wrapper).map((r) => [r.find("h2").text(), r.find(".cm-user-email").text()]),
        ).toEqual([
            ["Kenneth Masing", "kenneth@example.com"],
            ["Ada Lovelace", "ada@example.com"],
            ["Alex Rivera", "alex@example.com"],
        ]);
    });

    it("shows an Admin chip for admins, and Shopper plus Make admin for the rest", async () => {
        const { wrapper } = await open();
        expect(rows(wrapper)[0].find(".cm-chip-admin").text()).toBe("Admin");
        expect(rows(wrapper)[0].find("button").exists()).toBe(false);
        expect(rows(wrapper)[1].find(".cm-user-shopper").text()).toBe("Shopper");
        expect(makeButton(wrapper, 1).text()).toBe("Make admin");
        expect(makeButton(wrapper, 2).text()).toBe("Make admin");
        expect(rows(wrapper)[1].find(".cm-chip-admin").exists()).toBe(false);
    });

    it("never shows a password", async () => {
        const { wrapper } = await open();
        expect(wrapper.html().toLowerCase()).not.toContain("password");
    });

    it("Make admin opens a dialog naming the user and sends nothing yet", async () => {
        const { wrapper, sent } = await open();
        await makeButton(wrapper, 1).trigger("click");
        await flushPromises();
        expect(dialog(wrapper).find("h2").text()).toBe("Make Ada Lovelace an admin?");
        expect(dialog(wrapper).find(".cm-confirm-text").text()).toBe(
            "ada@example.com gets full access to the dashboard. This can't be undone here.",
        );
        expect(
            dialog(wrapper)
                .findAll("button")
                .map((b) => b.text()),
        ).toEqual(["Cancel", "Make admin"]);
        expect(sent).toEqual([]);
    });

    it("Cancel and Esc close it, change nothing, send nothing, and focus returns to the button", async () => {
        const { wrapper, sent } = await open();
        for (const close of [
            () => dialog(wrapper).find(".btn-secondary").trigger("click"),
            () => dialog(wrapper).trigger("keydown", { key: "Escape" }),
        ]) {
            makeButton(wrapper, 1).element.focus();
            await makeButton(wrapper, 1).trigger("click");
            await flushPromises();
            await close();
            await flushPromises();
            expect(dialog(wrapper).exists()).toBe(false);
            expect(makeButton(wrapper, 1).exists()).toBe(true);
            expect(document.activeElement).toBe(makeButton(wrapper, 1).element);
        }
        expect(sent).toEqual([]);
    });

    it.each([madeAdmin200, alreadyAdmin200])(
        "confirm sends one PATCH and the row becomes an Admin chip (%#)",
        async (body) => {
            const { wrapper, sent, calls } = await open(undefined, {
                [setRoute]: { status: 200, data: body },
            });
            await makeButton(wrapper, 1).trigger("click");
            await flushPromises();
            await dialog(wrapper).find(".btn-primary").trigger("click");
            await flushPromises();
            expect(sent).toEqual([`/users/${ada._id}/set-as-admin`]);
            expect(calls).toEqual(["GET /users/all", setRoute]);
            expect(dialog(wrapper).exists()).toBe(false);
            expect(rows(wrapper)[1].find(".cm-chip-admin").text()).toBe("Admin");
            expect(rows(wrapper)[1].find("button").exists()).toBe(false);
            // The other shopper is untouched.
            expect(makeButton(wrapper, 2).exists()).toBe(true);
        },
    );

    it("is busy while the PATCH runs: confirm disabled, a second click sends nothing", async () => {
        const calls = [];
        const inner = fakeAdapter({ "GET /users/all": { status: 200, data: allUsers200 } });
        api.defaults.adapter = (config) => {
            if (config.method === "patch") {
                calls.push(config.url);
                return new Promise(() => {});
            }
            return inner(config);
        };
        const router = createRouter({
            history: createMemoryHistory(),
            routes: [{ path: "/", component: { template: "<i/>" } }],
        });
        const wrapper = mount(UsersView, {
            global: { plugins: [router] },
            attachTo: document.body,
        });
        await flushPromises();
        await makeButton(wrapper, 1).trigger("click");
        await flushPromises();
        await dialog(wrapper).find(".btn-primary").trigger("click");
        await flushPromises();
        expect(dialog(wrapper).find(".btn-primary").attributes("disabled")).toBeDefined();
        await dialog(wrapper).find(".btn-primary").trigger("click");
        await dialog(wrapper).trigger("keydown", { key: "Escape" });
        expect(calls).toEqual([`/users/${ada._id}/set-as-admin`]);
        expect(dialog(wrapper).exists()).toBe(true);
    });

    it.each([
        [404, adminUserNotFound404, "User not found"],
        [400, invalidUserId400, "Invalid user ID"],
    ])("a %i shows the server text and leaves the row a shopper", async (status, data, text) => {
        const { wrapper } = await open(undefined, { [setRoute]: { status, data } });
        await makeButton(wrapper, 1).trigger("click");
        await flushPromises();
        await dialog(wrapper).find(".btn-primary").trigger("click");
        await flushPromises();
        expect(wrapper.find("[role=alert]").text()).toBe(text);
        expect(dialog(wrapper).exists()).toBe(false);
        expect(makeButton(wrapper, 1).exists()).toBe(true);
        expect(alex.isAdmin).toBe(false);
    });

    it("shows the empty line when there are no users", async () => {
        const { wrapper } = await open({ status: 200, data: noUsers200 });
        expect(wrapper.find(".cm-empty").text()).toBe("No users yet.");
        expect(admin.isAdmin).toBe(true);
    });

    it("sends a 403 on load to Home", async () => {
        const { router } = await open({ status: 403, data: forbidden403 });
        expect(router.currentRoute.value.name).toBe("Home");
    });
});
