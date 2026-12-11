import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import QuantityStepper from "./components/QuantityStepper.vue";

const buttons = (wrapper) => ({
    minus: wrapper.find("button[aria-label='Decrease quantity']"),
    plus: wrapper.find("button[aria-label='Increase quantity']"),
});

describe("QuantityStepper", () => {
    it("starts at 1 with the QUANTITY label and both aria-labels", () => {
        const wrapper = mount(QuantityStepper);
        expect(wrapper.find(".label").text()).toBe("Quantity");
        expect(wrapper.find(".cm-qty-value").text()).toBe("1");
        expect(wrapper.find(".cm-qty-value").attributes("aria-live")).toBe("polite");
        const { minus, plus } = buttons(wrapper);
        expect(minus.exists()).toBe(true);
        expect(plus.exists()).toBe(true);
        expect(minus.classes()).toContain("cm-qty-btn");
        expect(plus.classes()).toContain("cm-qty-btn");
    });

    it("disables − at 1 and never emits 0", async () => {
        const wrapper = mount(QuantityStepper, { props: { modelValue: 1 } });
        const { minus } = buttons(wrapper);
        expect(minus.attributes("disabled")).toBeDefined();
        await minus.trigger("click");
        expect(wrapper.emitted("update:modelValue")).toBeUndefined();
    });

    it("+ emits 2 and − emits one less above 1", async () => {
        const wrapper = mount(QuantityStepper, { props: { modelValue: 1 } });
        await buttons(wrapper).plus.trigger("click");
        expect(wrapper.emitted("update:modelValue")[0]).toEqual([2]);
        await wrapper.setProps({ modelValue: 3 });
        expect(buttons(wrapper).minus.attributes("disabled")).toBeUndefined();
        await buttons(wrapper).minus.trigger("click");
        expect(wrapper.emitted("update:modelValue")[1]).toEqual([2]);
    });

    it("disables both buttons when disabled", () => {
        const wrapper = mount(QuantityStepper, { props: { modelValue: 3, disabled: true } });
        const { minus, plus } = buttons(wrapper);
        expect(minus.attributes("disabled")).toBeDefined();
        expect(plus.attributes("disabled")).toBeDefined();
    });
});
