import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import ConfirmDialog from "./components/ConfirmDialog.vue";

let wrapper;
afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = "";
    document.body.style.overflow = "";
});

async function show(props = {}, slots = {}) {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    wrapper = mount(ConfirmDialog, {
        props: { open: false, title: "Sure?", confirmLabel: "Do it", ...props },
        slots,
        attachTo: document.body,
    });
    await wrapper.setProps({ open: true });
    await flushPromises();
    return opener;
}

const cancel = () => wrapper.find(".btn-secondary");
const confirm = () => wrapper.find(".btn-primary");
const dialog = () => wrapper.find("[role=dialog]");

describe("ConfirmDialog", () => {
    it("renders nothing while closed", async () => {
        wrapper = mount(ConfirmDialog, { props: { title: "Sure?", confirmLabel: "Do it" } });
        expect(wrapper.find(".cm-modal-scrim").exists()).toBe(false);
    });

    it("is a modal dialog named by its title, with the text, Cancel and the confirm label", async () => {
        await show({ text: "Some line." });
        expect(dialog().attributes("aria-modal")).toBe("true");
        const title = wrapper.find(`#${dialog().attributes("aria-labelledby")}`);
        expect(title.text()).toBe("Sure?");
        expect(title.classes()).toContain("h-anton");
        expect(wrapper.find(".cm-confirm-text").text()).toBe("Some line.");
        expect(cancel().text()).toBe("Cancel");
        expect(confirm().text()).toBe("Do it");
    });

    it("moves focus to the safe Cancel button, locks the scroll, and gives both back on close", async () => {
        const opener = await show();
        expect(document.activeElement).toBe(cancel().element);
        expect(document.body.style.overflow).toBe("hidden");
        await wrapper.setProps({ open: false });
        await flushPromises();
        expect(document.activeElement).toBe(opener);
        expect(document.body.style.overflow).toBe("");
    });

    it("focuses the checked radio first when the slot holds a radio group", async () => {
        await show(
            {},
            {
                default: `<label><input type="radio" name="r" value="a" />A</label>
                    <label><input type="radio" name="r" value="b" checked />B</label>`,
            },
        );
        expect(document.activeElement.value).toBe("b");
    });

    it("emits close on Cancel and on Esc, confirm on the confirm button", async () => {
        await show();
        await cancel().trigger("click");
        await dialog().trigger("keydown", { key: "Escape" });
        expect(wrapper.emitted("close")).toHaveLength(2);
        await confirm().trigger("click");
        expect(wrapper.emitted("confirm")).toHaveLength(1);
    });

    it("keeps Tab inside: last to first, and Shift+Tab first to last", async () => {
        await show();
        confirm().element.focus();
        await dialog().trigger("keydown", { key: "Tab" });
        expect(document.activeElement).toBe(cancel().element);
        await dialog().trigger("keydown", { key: "Tab", shiftKey: true });
        expect(document.activeElement).toBe(confirm().element);
    });

    it("is busy: both buttons disabled, Esc and clicks emit nothing", async () => {
        await show({ busy: true });
        expect(cancel().attributes("disabled")).toBeDefined();
        expect(confirm().attributes("disabled")).toBeDefined();
        expect(dialog().attributes("aria-busy")).toBe("true");
        await dialog().trigger("keydown", { key: "Escape" });
        await confirm().trigger("click");
        expect(wrapper.emitted("close")).toBeUndefined();
        expect(wrapper.emitted("confirm")).toBeUndefined();
    });
});
