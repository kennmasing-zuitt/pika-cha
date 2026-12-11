import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockDevice } from "../mocks/matchMedia.js";
import { THEME_KEY, initTheme, readSaved, useTheme } from "./theme.js";

const html = () => document.documentElement.dataset.theme;

beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    vi.restoreAllMocks();
});

describe("initTheme", () => {
    it("uses a saved dark choice over a light device", () => {
        mockDevice("light");
        localStorage.setItem(THEME_KEY, "dark");
        initTheme();
        expect(html()).toBe("dark");
    });

    it("uses a saved light choice over a dark device", () => {
        mockDevice("dark");
        localStorage.setItem(THEME_KEY, "light");
        initTheme();
        expect(html()).toBe("light");
    });

    it("follows the device when nothing is saved", () => {
        mockDevice("dark");
        initTheme();
        expect(html()).toBe("dark");
        mockDevice("light");
        initTheme();
        expect(html()).toBe("light");
    });

    it("ignores a junk saved value", () => {
        mockDevice("dark");
        localStorage.setItem(THEME_KEY, "purple");
        expect(readSaved()).toBeNull();
        initTheme();
        expect(html()).toBe("dark");
    });

    it("does not break when storage throws", () => {
        mockDevice("dark");
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
            throw new Error("blocked");
        });
        expect(() => initTheme()).not.toThrow();
        expect(html()).toBe("dark");
    });

    it("falls back to light when the browser has no matchMedia", () => {
        window.matchMedia = undefined;
        initTheme();
        expect(html()).toBe("light");
    });

    it("follows a device change only while nothing is saved", () => {
        const setDevice = mockDevice("light");
        initTheme();
        setDevice("dark");
        expect(html()).toBe("dark");

        useTheme().toggle();
        expect(html()).toBe("light");
        setDevice("dark");
        expect(html()).toBe("light");
    });

    it("stops following the old device listener when called again", () => {
        const setDevice = mockDevice("light");
        initTheme();
        localStorage.setItem(THEME_KEY, "light");
        initTheme();
        setDevice("dark");
        expect(html()).toBe("light");
    });
});

describe("useTheme", () => {
    it("toggle flips the theme, sets data-theme and saves the choice", () => {
        mockDevice("light");
        initTheme();
        const { isDark, toggle } = useTheme();
        expect(isDark.value).toBe(false);

        toggle();
        expect(isDark.value).toBe(true);
        expect(html()).toBe("dark");
        expect(localStorage.getItem(THEME_KEY)).toBe("dark");

        toggle();
        expect(isDark.value).toBe(false);
        expect(html()).toBe("light");
        expect(localStorage.getItem(THEME_KEY)).toBe("light");
    });

    it("still switches when saving fails", () => {
        mockDevice("light");
        initTheme();
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
            throw new Error("blocked");
        });
        const { toggle } = useTheme();
        expect(() => toggle()).not.toThrow();
        expect(html()).toBe("dark");
    });

    it("shares one state between callers", () => {
        mockDevice("light");
        initTheme();
        const a = useTheme();
        const b = useTheme();
        a.toggle();
        expect(b.isDark.value).toBe(true);
    });
});
