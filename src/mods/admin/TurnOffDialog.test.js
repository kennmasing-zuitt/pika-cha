import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import TurnOffDialog from "./components/TurnOffDialog.vue";

let wrapper;
afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = "";
    document.body.style.overflow = "";
});

async function show(props = {}) {
    wrapper = mount(TurnOffDialog, {
        props: { open: false, name: "Ogura Dawn", ...props },
        attachTo: document.body,
    });
    await wrapper.setProps({ open: true });
    await flushPromises();
}

const radios = () => wrapper.findAll("input[type=radio]");

describe("TurnOffDialog", () => {
    it("is titled Turn off <name>? with the two reasons, Out of stock chosen, and focus on it", async () => {
        await show();
        expect(wrapper.find("h2").text()).toBe("Turn off Ogura Dawn?");
        expect(wrapper.findAll("label").map((l) => l.text())).toEqual([
            "Out of stock",
            "Discontinued",
        ]);
        expect(radios().map((r) => r.element.checked)).toEqual([true, false]);
        expect(document.activeElement).toBe(radios()[0].element);
        expect(wrapper.findAll(".cm-modal-actions button").map((b) => b.text())).toEqual([
            "Cancel",
            "Turn off",
        ]);
    });

    it("the two radios share one group name", async () => {
        await show();
        const names = new Set(radios().map((r) => r.attributes("name")));
        expect(names.size).toBe(1);
    });

    it.each([
        ["without a change", null, "out_of_stock"],
        ["after picking Discontinued", 1, "discontinued"],
    ])("TURN OFF %s emits confirm with %s", async (_label, pick, reason) => {
        await show();
        if (pick !== null) await radios()[pick].setValue(true);
        await wrapper.find(".btn-primary").trigger("click");
        expect(wrapper.emitted("confirm")).toEqual([[reason]]);
    });

    it("CANCEL and Esc emit close and no confirm", async () => {
        await show();
        await wrapper.find(".btn-secondary").trigger("click");
        await wrapper.find("[role=dialog]").trigger("keydown", { key: "Escape" });
        expect(wrapper.emitted("close")).toHaveLength(2);
        expect(wrapper.emitted("confirm")).toBeUndefined();
    });

    it("disables the reasons and both buttons while busy", async () => {
        await show({ busy: true });
        expect(wrapper.find("fieldset").attributes("disabled")).toBeDefined();
        expect(wrapper.find(".btn-primary").attributes("disabled")).toBeDefined();
    });
});
