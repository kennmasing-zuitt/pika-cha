import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../../api.js";
import { fakeAdapter, pendingAdapter } from "../../mocks/http.js";
import { allProducts, forbidden403, serverError } from "../../mocks/products.js";
import AdminPage from "./pages/AdminPage.vue";

const original = api.defaults.adapter;
afterEach(() => {
    api.defaults.adapter = original;
});

const serve = (status, data) => {
    api.defaults.adapter = fakeAdapter({ "GET /products/all": { status, data } });
};

async function mountAdmin() {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: "/", name: "Home", component: { template: "<i/>" } },
            { path: "/admin", name: "Admin", component: AdminPage },
        ],
    });
    router.push("/admin");
    await router.isReady();
    const wrapper = mount(AdminPage, { global: { plugins: [router] } });
    return { wrapper, router };
}

describe("AdminPage", () => {
    it("shows every product, active and inactive, with the right chips", async () => {
        serve(200, allProducts);
        const { wrapper } = await mountAdmin();
        await flushPromises();
        expect(wrapper.find("h1").text()).toBe("Products");
        expect(wrapper.findAll("tbody tr")).toHaveLength(allProducts.length);
        expect(wrapper.findAll(".cm-admin-name").map((n) => n.text())).toEqual(
            allProducts.map((p) => p.name),
        );
        expect(wrapper.findAll(".cm-chip").map((c) => c.text())).toEqual([
            "Active",
            "Active",
            "Inactive",
        ]);
        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("false");
    });

    it("is busy while the request is pending", async () => {
        api.defaults.adapter = pendingAdapter();
        const { wrapper } = await mountAdmin();
        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("true");
    });

    it("sends the user to Home on a 403", async () => {
        serve(403, forbidden403);
        const { wrapper, router } = await mountAdmin();
        await flushPromises();
        expect(router.currentRoute.value.name).toBe("Home");
        expect(wrapper.find("[role=alert]").exists()).toBe(false);
    });

    it("shows the server message and stays put on a 500", async () => {
        serve(500, serverError);
        const { wrapper, router } = await mountAdmin();
        await flushPromises();
        expect(wrapper.find(".cm-error[role=alert]").text()).toBe("Internal Server Error");
        expect(wrapper.find("table").exists()).toBe(false);
        expect(router.currentRoute.value.name).toBe("Admin");
    });

    it("shows the heading and an empty table when there are no products", async () => {
        serve(200, []);
        const { wrapper } = await mountAdmin();
        await flushPromises();
        expect(wrapper.find("h1").text()).toBe("Products");
        expect(wrapper.findAll("tbody tr")).toHaveLength(0);
        expect(wrapper.find("[role=alert]").exists()).toBe(false);
    });
});
