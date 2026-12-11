import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it } from "vitest";
import { initTheme } from "../lib/theme.js";
import { mockDevice } from "../mocks/matchMedia.js";
import ThemeToggle from "./ThemeToggle.vue";

beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
});

describe("ThemeToggle", () => {
    it("shows the moon and offers the dark theme in light", () => {
        mockDevice("light");
        initTheme();
        const wrapper = mount(ThemeToggle);
        expect(wrapper.find("i").classes()).toContain("bi-moon");
        expect(wrapper.attributes("aria-label")).toBe("Switch to dark theme");
    });

    it("shows the sun and offers the light theme in dark", () => {
        mockDevice("dark");
        initTheme();
        const wrapper = mount(ThemeToggle);
        expect(wrapper.find("i").classes()).toContain("bi-sun");
        expect(wrapper.attributes("aria-label")).toBe("Switch to light theme");
    });

    it("a click flips label, icon and <html data-theme>", async () => {
        mockDevice("light");
        initTheme();
        const wrapper = mount(ThemeToggle);
        await wrapper.trigger("click");
        expect(document.documentElement.dataset.theme).toBe("dark");
        expect(wrapper.attributes("aria-label")).toBe("Switch to light theme");
        expect(wrapper.find("i").classes()).toContain("bi-sun");
        await wrapper.trigger("click");
        expect(document.documentElement.dataset.theme).toBe("light");
        expect(wrapper.find("i").classes()).toContain("bi-moon");
    });

    it("is a button of type button and hides the icon from screen readers", () => {
        mockDevice("light");
        initTheme();
        const wrapper = mount(ThemeToggle);
        expect(wrapper.element.tagName).toBe("BUTTON");
        expect(wrapper.attributes("type")).toBe("button");
        expect(wrapper.find("i").attributes("aria-hidden")).toBe("true");
    });
});
