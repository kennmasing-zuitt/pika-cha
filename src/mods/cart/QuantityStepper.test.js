import { mount } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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

    it("hideLabel hides the visible label but keeps it as the group's name", () => {
        const wrapper = mount(QuantityStepper, { props: { modelValue: 2, hideLabel: true } });
        const label = wrapper.find(".label");
        expect(label.classes()).toContain("visually-hidden");
        expect(label.text()).toBe("Quantity");
        const group = wrapper.find("[role=group]");
        expect(group.attributes("aria-labelledby")).toBe(label.attributes("id"));
    });

    it("the label is visible by default", () => {
        const wrapper = mount(QuantityStepper);
        expect(wrapper.find(".label").classes()).not.toContain("visually-hidden");
    });

    it("name puts the product in the button names", () => {
        const wrapper = mount(QuantityStepper, { props: { modelValue: 2, name: "Uji" } });
        expect(wrapper.find("button[aria-label='Decrease quantity of Uji']").exists()).toBe(true);
        expect(wrapper.find("button[aria-label='Increase quantity of Uji']").exists()).toBe(true);
    });

    it("focus() goes to the used button, or to the other when it is disabled", async () => {
        const wrapper = mount(QuantityStepper, {
            props: { modelValue: 1 },
            attachTo: document.body,
        });
        const { minus, plus } = buttons(wrapper);
        wrapper.vm.focus("minus");
        expect(document.activeElement).toBe(plus.element);
        minus.element.focus();
        await wrapper.setProps({ modelValue: 2 });
        wrapper.vm.focus("minus");
        expect(document.activeElement).toBe(minus.element);
        wrapper.unmount();
    });
});

describe("QuantityStepper max (ECA-30)", () => {
    const cap = (wrapper) => wrapper.find(".cm-limit");

    it("without max nothing changes: + works at 50 and no cap line shows", async () => {
        const wrapper = mount(QuantityStepper, { props: { modelValue: 50 } });
        expect(buttons(wrapper).plus.attributes("disabled")).toBeUndefined();
        expect(cap(wrapper).exists()).toBe(false);
        await buttons(wrapper).plus.trigger("click");
        expect(wrapper.emitted("update:modelValue")[0]).toEqual([51]);
    });

    it("below the max + works and the cap line is hidden", async () => {
        const wrapper = mount(QuantityStepper, { props: { modelValue: 4, max: 5 } });
        expect(buttons(wrapper).plus.attributes("disabled")).toBeUndefined();
        expect(cap(wrapper).exists()).toBe(false);
        await buttons(wrapper).plus.trigger("click");
        expect(wrapper.emitted("update:modelValue")[0]).toEqual([5]);
    });

    it("at the max + is disabled, a click emits nothing and the line shows", async () => {
        const wrapper = mount(QuantityStepper, { props: { modelValue: 5, max: 5 } });
        expect(buttons(wrapper).plus.attributes("disabled")).toBeDefined();
        expect(cap(wrapper).text()).toBe("Limited supply: max 5");
        await buttons(wrapper).plus.trigger("click");
        expect(wrapper.emitted("update:modelValue")).toBeUndefined();
    });

    it("− still works at the max", async () => {
        const wrapper = mount(QuantityStepper, { props: { modelValue: 5, max: 5 } });
        expect(buttons(wrapper).minus.attributes("disabled")).toBeUndefined();
        await buttons(wrapper).minus.trigger("click");
        expect(wrapper.emitted("update:modelValue")[0]).toEqual([4]);
    });

    it("a quantity above the max (set elsewhere) can only go down", async () => {
        const wrapper = mount(QuantityStepper, { props: { modelValue: 7, max: 5 } });
        expect(buttons(wrapper).plus.attributes("disabled")).toBeDefined();
        await buttons(wrapper).minus.trigger("click");
        expect(wrapper.emitted("update:modelValue")[0]).toEqual([6]);
    });

    it("a max of 3 caps at 3 and the line still reads max 5 (one source of copy)", () => {
        const wrapper = mount(QuantityStepper, { props: { modelValue: 3, max: 3 } });
        expect(buttons(wrapper).plus.attributes("disabled")).toBeDefined();
        expect(cap(wrapper).text()).toBe("Limited supply: max 5");
    });

    it("a max of 0 disables both buttons and shows the line", () => {
        const wrapper = mount(QuantityStepper, { props: { modelValue: 1, max: 0 } });
        expect(buttons(wrapper).plus.attributes("disabled")).toBeDefined();
        expect(buttons(wrapper).minus.attributes("disabled")).toBeDefined();
        expect(cap(wrapper).exists()).toBe(true);
    });

    it("the stylesheet styles .cm-limit with tokens only", () => {
        const css = readFileSync(
            resolve(import.meta.dirname, "../../styles/ceremonial-mischief.css"),
            "utf8",
        );
        const block = css.match(/\.cm-limit\s*\{[^}]*\}/)?.[0] ?? "";
        expect(block).toContain("var(--text-muted)");
        expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    });
});
