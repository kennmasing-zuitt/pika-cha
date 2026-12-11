import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import { RouterView, createMemoryHistory, createRouter } from "vue-router";
import { api } from "../api.js";
import { fakeAdapter } from "../mocks/http.js";
import { mockDevice } from "../mocks/matchMedia.js";
import { activeProducts } from "../mocks/products.js";
import { initTheme } from "../lib/theme.js";
import { routes } from "../router/index.js";
import AppLayout from "./AppLayout.vue";

beforeEach(() => {
    localStorage.clear();
    mockDevice("light");
    initTheme();
    api.defaults.adapter = fakeAdapter({
        "GET /products/active": { status: 200, data: activeProducts },
    });
});

async function open(path) {
    const router = createRouter({ history: createMemoryHistory(), routes });
    router.push(path);
    await router.isReady();
    const wrapper = mount(RouterView, { global: { plugins: [router] } });
    await flushPromises();
    return wrapper;
}

describe("AppLayout", () => {
    it.each(["/", "/nope"])("renders the theme toggle last in the nav on %s", async (path) => {
        const wrapper = await open(path);
        const inner = wrapper.find(".cm-nav-inner");
        expect(wrapper.findComponent(AppLayout).exists()).toBe(true);
        const last = inner.element.lastElementChild;
        expect(last.classList.contains("cm-theme-toggle")).toBe(true);
        expect(wrapper.findAll(".cm-theme-toggle")).toHaveLength(1);
    });

    it("lists Log in and Register links before the theme toggle", async () => {
        const wrapper = await open("/");
        const links = wrapper
            .findAll(".cm-nav .nav-link")
            .map((a) => [a.text(), a.attributes("href")]);
        expect(links).toEqual([
            ["Home", "/"],
            ["Log in", "/login"],
            ["Register", "/register"],
        ]);
        const last = wrapper.find(".cm-nav-inner").element.lastElementChild;
        expect(last.classList.contains("cm-theme-toggle")).toBe(true);
    });

    it("keeps nav, main and footer content in .container-max", async () => {
        const wrapper = await open("/");
        expect(wrapper.find("nav .container-max").exists()).toBe(true);
        expect(wrapper.find(".container-max > main").exists()).toBe(true);
        expect(wrapper.find("footer .container-max").exists()).toBe(true);
    });
});
