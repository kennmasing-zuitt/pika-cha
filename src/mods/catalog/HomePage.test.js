import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { fakeAdapter, pendingAdapter } from "../../mocks/http.js";
import { activeProducts, serverError } from "../../mocks/products.js";
import HomePage from "./pages/HomePage.vue";

const original = api.defaults.adapter;
afterEach(() => {
    api.defaults.adapter = original;
});

const serve = (status, data) => {
    api.defaults.adapter = fakeAdapter({ "GET /products/active": { status, data } });
};

describe("HomePage", () => {
    it("lists the names of the active products", async () => {
        serve(200, activeProducts);
        const wrapper = mount(HomePage);
        await flushPromises();
        expect(wrapper.findAll("li").map((li) => li.text())).toEqual(
            activeProducts.map((p) => p.name),
        );
        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("false");
    });

    it("is busy while the request is pending", () => {
        api.defaults.adapter = pendingAdapter();
        const wrapper = mount(HomePage);
        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("true");
    });

    it("shows the server message and no list on a 500", async () => {
        serve(500, serverError);
        const wrapper = mount(HomePage);
        await flushPromises();
        expect(wrapper.find("[role=alert]").text()).toBe("Internal Server Error");
        expect(wrapper.find("ul").exists()).toBe(false);
    });

    it("shows no list and no extra copy when there are no products", async () => {
        serve(200, []);
        const wrapper = mount(HomePage);
        await flushPromises();
        expect(wrapper.find("ul").exists()).toBe(false);
        expect(wrapper.find("[role=alert]").exists()).toBe(false);
    });
});
