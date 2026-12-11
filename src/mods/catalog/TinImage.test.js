import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import TinImage from "./components/TinImage.vue";

describe("TinImage", () => {
    it("shows the product's own tin when its name has one", () => {
        const wrapper = mount(TinImage, { props: { name: "Ujitawara First Flush" } });
        const imgs = wrapper.findAll("img");
        expect(imgs).toHaveLength(1);
        expect(imgs[0].attributes("src")).toContain("ujitawara-first-flush");
    });

    it("shows the Winter Reserve tin", () => {
        const wrapper = mount(TinImage, { props: { name: "Winter Reserve" } });
        expect(wrapper.find(".cm-tin-own").attributes("src")).toContain("winter-reserve");
    });

    it("falls back to the shared light and dark tin for unknown names", () => {
        const wrapper = mount(TinImage, { props: { name: "Mystery Matcha" } });
        expect(wrapper.find(".cm-tin-own").exists()).toBe(false);
        expect(wrapper.find(".cm-tin-light").exists()).toBe(true);
        expect(wrapper.find(".cm-tin-dark").exists()).toBe(true);
    });
});
