import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { activeProducts } from "../../mocks/products.js";
import CartRow from "./components/CartRow.vue";

const [product] = activeProducts;
const item = (quantity) => ({ productId: product._id, quantity, subtotal: quantity * 1800 });
const row = (props = {}) =>
    mount(CartRow, {
        props: { item: item(2), product, ...props },
        attachTo: document.body,
    });
const minus = (w) => w.find(`button[aria-label='Decrease quantity of ${product.name}']`);
const plus = (w) => w.find(`button[aria-label='Increase quantity of ${product.name}']`);

describe("CartRow stepper", () => {
    it("shows the server quantity and the stepper without a visible QUANTITY label", () => {
        const wrapper = row();
        expect(wrapper.find(".cm-qty-value").text()).toBe("2");
        expect(wrapper.find(".label").classes()).toContain("visually-hidden");
        wrapper.unmount();
    });

    it("+ emits change with the product id and n + 1", async () => {
        const wrapper = row();
        await plus(wrapper).trigger("click");
        expect(wrapper.emitted("change")).toEqual([[product._id, 3]]);
        wrapper.unmount();
    });

    it("− emits change with n - 1", async () => {
        const wrapper = row({ item: item(3) });
        await minus(wrapper).trigger("click");
        expect(wrapper.emitted("change")).toEqual([[product._id, 2]]);
        wrapper.unmount();
    });

    it("keeps the old quantity until the server answers (no optimistic update)", async () => {
        const wrapper = row();
        await plus(wrapper).trigger("click");
        expect(wrapper.find(".cm-qty-value").text()).toBe("2");
        await wrapper.setProps({ item: item(3) });
        expect(wrapper.find(".cm-qty-value").text()).toBe("3");
        wrapper.unmount();
    });

    it("− is disabled at 1 and a click emits nothing", async () => {
        const wrapper = row({ item: item(1) });
        expect(minus(wrapper).attributes("disabled")).toBeDefined();
        await minus(wrapper).trigger("click");
        expect(wrapper.emitted("change")).toBeUndefined();
        wrapper.unmount();
    });

    it("disables both buttons while busy", () => {
        const wrapper = row({ item: item(3), busy: true });
        expect(minus(wrapper).attributes("disabled")).toBeDefined();
        expect(plus(wrapper).attributes("disabled")).toBeDefined();
        wrapper.unmount();
    });

    it("shows the row error as an alert", () => {
        const wrapper = row({ error: "Item not found in cart" });
        const alert = wrapper.find("[role=alert]");
        expect(alert.text()).toBe("Item not found in cart");
        expect(row().find("[role=alert]").exists()).toBe(false);
        wrapper.unmount();
    });

    it("gives focus back to the used button when the request ends", async () => {
        const wrapper = row({ item: item(2) });
        await plus(wrapper).trigger("click");
        await wrapper.setProps({ busy: true });
        await wrapper.setProps({ busy: false, item: item(3) });
        await wrapper.vm.$nextTick();
        expect(document.activeElement).toBe(plus(wrapper).element);
        wrapper.unmount();
    });

    it("moves focus to + when − is disabled at 1 after the answer", async () => {
        const wrapper = row({ item: item(2) });
        await minus(wrapper).trigger("click");
        await wrapper.setProps({ busy: true });
        await wrapper.setProps({ busy: false, item: item(1) });
        await wrapper.vm.$nextTick();
        expect(document.activeElement).toBe(plus(wrapper).element);
        wrapper.unmount();
    });

    it("does not take focus in a row that was not used", async () => {
        const wrapper = row();
        await wrapper.setProps({ busy: true });
        await wrapper.setProps({ busy: false });
        await wrapper.vm.$nextTick();
        expect(document.activeElement).toBe(document.body);
        wrapper.unmount();
    });
});
