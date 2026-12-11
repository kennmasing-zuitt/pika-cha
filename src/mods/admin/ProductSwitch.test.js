import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { activeProducts, archivedProduct } from "../../mocks/products.js";
import ProductSwitch from "./components/ProductSwitch.vue";

describe("ProductSwitch", () => {
    it("is a focusable type=button switch with the Deactivate name on an active product", () => {
        const wrapper = mount(ProductSwitch, { props: { product: activeProducts[0] } });
        const el = wrapper.get("button");
        expect(el.attributes("role")).toBe("switch");
        expect(el.attributes("type")).toBe("button");
        expect(el.attributes("aria-checked")).toBe("true");
        expect(el.attributes("aria-label")).toBe(`Deactivate ${activeProducts[0].name}`);
        expect(el.attributes("tabindex")).toBeUndefined();
        expect(el.classes()).toContain("cm-switch-on");
    });

    it("says Activate and aria-checked false on an inactive product", () => {
        const wrapper = mount(ProductSwitch, { props: { product: archivedProduct } });
        expect(wrapper.get("button").attributes("aria-checked")).toBe("false");
        expect(wrapper.get("button").attributes("aria-label")).toBe(
            `Activate ${archivedProduct.name}`,
        );
        expect(wrapper.get("button").classes()).not.toContain("cm-switch-on");
    });

    it("the name and state flip when the product flips", async () => {
        const wrapper = mount(ProductSwitch, { props: { product: { ...activeProducts[0] } } });
        await wrapper.setProps({ product: { ...activeProducts[0], isActive: false } });
        expect(wrapper.get("button").attributes("aria-checked")).toBe("false");
        expect(wrapper.get("button").attributes("aria-label")).toBe(
            `Activate ${activeProducts[0].name}`,
        );
    });

    it("a click emits toggle once; busy swallows it and sets aria-disabled", async () => {
        const wrapper = mount(ProductSwitch, { props: { product: activeProducts[0] } });
        await wrapper.get("button").trigger("click");
        expect(wrapper.emitted("toggle")).toEqual([[activeProducts[0]]]);
        await wrapper.setProps({ busy: true });
        expect(wrapper.get("button").attributes("aria-disabled")).toBe("true");
        await wrapper.get("button").trigger("click");
        expect(wrapper.emitted("toggle")).toHaveLength(1);
    });
});
