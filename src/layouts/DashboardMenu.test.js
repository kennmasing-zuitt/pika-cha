import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import DashboardMenu from "./DashboardMenu.vue";

let wrapper;
afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = "";
});

async function open(path = "/dashboard") {
    const stub = { template: "<i/>" };
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: "/", name: "Home", component: stub },
            { path: "/dashboard", name: "Dashboard", component: stub },
        ],
    });
    router.push(path);
    await router.isReady();
    wrapper = mount(DashboardMenu, { global: { plugins: [router] }, attachTo: document.body });
    await flushPromises();
    return router;
}

const button = () => wrapper.find(".cm-dash-button");
const pop = () => wrapper.find(".cm-dash-pop");
const links = () => wrapper.findAll(".cm-dash-link");

describe("DashboardMenu", () => {
    it("has a Dashboard button (with a caret) and a plain label for the drawer", async () => {
        await open();
        expect(button().text()).toBe("Dashboard▾");
        expect(button().attributes("aria-expanded")).toBe("false");
        expect(button().attributes("aria-controls")).toBe(pop().attributes("id"));
        expect(wrapper.find(".cm-dash-label").text()).toBe("Dashboard");
    });

    it("holds Products, Orders and Users, in that order, with the view in the URL", async () => {
        await open();
        expect(links().map((a) => [a.text(), a.attributes("href")])).toEqual([
            ["Products", "/dashboard"],
            ["Orders", "/dashboard?view=orders"],
            ["Users", "/dashboard?view=users"],
        ]);
    });

    it("opens on a click and closes on a second click", async () => {
        await open();
        await button().trigger("click");
        expect(pop().classes()).toContain("is-open");
        expect(button().attributes("aria-expanded")).toBe("true");
        await button().trigger("click");
        expect(pop().classes()).not.toContain("is-open");
    });

    it("closes on Esc and puts the focus back on the button", async () => {
        await open();
        await button().trigger("click");
        links()[1].element.focus();
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        await flushPromises();
        expect(pop().classes()).not.toContain("is-open");
        expect(document.activeElement).toBe(button().element);
    });

    it("closes on a click outside, not on a click inside", async () => {
        await open();
        await button().trigger("click");
        pop().element.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        await flushPromises();
        expect(pop().classes()).toContain("is-open");
        document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        await flushPromises();
        expect(pop().classes()).not.toContain("is-open");
    });

    it("closes when the route changes (a view was picked)", async () => {
        const router = await open();
        await button().trigger("click");
        await router.push("/dashboard?view=users");
        await flushPromises();
        expect(pop().classes()).not.toContain("is-open");
    });

    it.each([
        ["/dashboard", "Products"],
        ["/dashboard?view=orders", "Orders"],
        ["/dashboard?view=users", "Users"],
        ["/dashboard?view=nope", "Products"],
    ])("marks the current view on %s: %s", async (path, text) => {
        await open(path);
        const current = links().filter((a) => a.attributes("aria-current") === "page");
        expect(current.map((a) => a.text())).toEqual([text]);
        expect(links().filter((a) => a.classes().includes("cm-dash-current"))).toHaveLength(1);
        expect(button().classes()).toContain("cm-dash-current");
    });

    it("marks nothing off the dashboard", async () => {
        await open("/");
        expect(links().some((a) => a.attributes("aria-current"))).toBe(false);
        expect(button().classes()).not.toContain("cm-dash-current");
    });

    it("stops listening once closed", async () => {
        await open();
        await button().trigger("click");
        await button().trigger("click");
        button().element.focus();
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        expect(document.activeElement).toBe(button().element);
    });
});
