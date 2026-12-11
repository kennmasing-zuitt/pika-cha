import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import ClearCartDialog from "./components/ClearCartDialog.vue";

let wrapper;
afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = "";
    document.body.style.overflow = "";
});

async function show(props = {}) {
    wrapper = mount(ClearCartDialog, {
        props: { open: true, count: 3, ...props },
        attachTo: document.body,
    });
    await flushPromises();
    return wrapper;
}

const keep = () => wrapper.find(".btn-secondary");
const clearButton = () => wrapper.find(".btn-primary");
const dialog = () => wrapper.find("[role=dialog]");

describe("ClearCartDialog", () => {
    it("renders nothing while closed", async () => {
        await show({ open: false });
        expect(wrapper.find(".cm-modal-scrim").exists()).toBe(false);
    });

    it("is a modal dialog on the scrim, named by its title", async () => {
        await show();
        expect(wrapper.find(".cm-modal-scrim").exists()).toBe(true);
        expect(dialog().attributes("aria-modal")).toBe("true");
        const title = wrapper.find(`#${dialog().attributes("aria-labelledby")}`);
        expect(title.text()).toBe("Clear your cart?");
        expect(title.classes()).toContain("h-anton");
    });

    it("says how many items it removes, from the count prop", async () => {
        await show({ count: 3 });
        expect(wrapper.find(".cm-confirm-text").text()).toBe("This removes all 3 items.");
        await wrapper.setProps({ count: 12 });
        expect(wrapper.find(".cm-confirm-text").text()).toBe("This removes all 12 items.");
    });

    it("has two buttons, KEEP ITEMS (secondary) and CLEAR CART (primary), and no close x", async () => {
        await show();
        const buttons = wrapper.findAll("button");
        expect(buttons.map((b) => b.text())).toEqual(["Keep items", "Clear cart"]);
        expect(keep().classes()).toContain("btn-secondary");
        expect(clearButton().classes()).toContain("btn-primary");
        expect(wrapper.find(".cm-modal-close").exists()).toBe(false);
    });

    it("moves focus to KEEP ITEMS on open", async () => {
        await show();
        expect(document.activeElement).toBe(keep().element);
    });

    it("Esc emits close", async () => {
        await show();
        await dialog().trigger("keydown", { key: "Escape" });
        expect(wrapper.emitted("close")).toHaveLength(1);
        expect(wrapper.emitted("confirm")).toBeUndefined();
    });

    it("KEEP ITEMS emits close, CLEAR CART emits confirm", async () => {
        await show();
        await keep().trigger("click");
        expect(wrapper.emitted("close")).toHaveLength(1);
        expect(wrapper.emitted("confirm")).toBeUndefined();
        await clearButton().trigger("click");
        expect(wrapper.emitted("confirm")).toHaveLength(1);
    });

    it("a click on the scrim does nothing", async () => {
        await show();
        await wrapper.find(".cm-modal-scrim").trigger("click");
        expect(wrapper.emitted("close")).toBeUndefined();
        expect(wrapper.emitted("confirm")).toBeUndefined();
    });

    it("keeps Tab inside the dialog", async () => {
        await show();
        clearButton().element.focus();
        await dialog().trigger("keydown", { key: "Tab" });
        expect(document.activeElement).toBe(keep().element);
        await dialog().trigger("keydown", { key: "Tab", shiftKey: true });
        expect(document.activeElement).toBe(clearButton().element);
    });

    it("disables both buttons and ignores Esc and clicks while busy", async () => {
        await show({ busy: true });
        expect(keep().attributes("disabled")).toBeDefined();
        expect(clearButton().attributes("disabled")).toBeDefined();
        await dialog().trigger("keydown", { key: "Escape" });
        await keep().trigger("click");
        await clearButton().trigger("click");
        expect(wrapper.emitted("close")).toBeUndefined();
        expect(wrapper.emitted("confirm")).toBeUndefined();
    });

    it("returns focus to the opener on close", async () => {
        const opener = document.createElement("button");
        document.body.append(opener);
        opener.focus();
        await show();
        expect(document.activeElement).not.toBe(opener);
        await wrapper.setProps({ open: false });
        await flushPromises();
        expect(document.activeElement).toBe(opener);
    });

    it("does not move focus to an opener that is gone", async () => {
        const opener = document.createElement("button");
        document.body.append(opener);
        opener.focus();
        await show();
        opener.remove();
        await wrapper.setProps({ open: false });
        await flushPromises();
        expect(document.activeElement).not.toBe(opener);
    });

    it("locks body scroll while open and releases it on close and unmount", async () => {
        await show();
        expect(document.body.style.overflow).toBe("hidden");
        await wrapper.setProps({ open: false });
        await flushPromises();
        expect(document.body.style.overflow).toBe("");
        await wrapper.setProps({ open: true });
        await flushPromises();
        expect(document.body.style.overflow).toBe("hidden");
        wrapper.unmount();
        wrapper = null;
        expect(document.body.style.overflow).toBe("");
    });
});
