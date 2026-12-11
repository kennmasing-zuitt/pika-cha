import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { mockDevice } from "../mocks/matchMedia.js";
import { THEME_KEY, initTheme } from "./theme.js";

const indexHtml = readFileSync(resolve(import.meta.dirname, "../../index.html"), "utf8");
const inline = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)?.[1];

const cases = [
    { name: "saved dark, light device", saved: "dark", device: "light", expected: "dark" },
    { name: "saved light, dark device", saved: "light", device: "dark", expected: "light" },
    { name: "none, dark device", saved: null, device: "dark", expected: "dark" },
    { name: "none, light device", saved: null, device: "light", expected: "light" },
    { name: "junk saved, dark device", saved: "purple", device: "dark", expected: "dark" },
];

beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
});

describe("inline theme script in index.html", () => {
    it("exists and comes before the stylesheet link and the module script", () => {
        expect(inline).toBeTruthy();
        const at = indexHtml.indexOf("<script>");
        expect(at).toBeGreaterThan(-1);
        expect(at).toBeLessThan(indexHtml.indexOf("<link"));
        expect(at).toBeLessThan(indexHtml.indexOf('<script type="module"'));
        expect(at).toBeGreaterThan(indexHtml.indexOf("<head>"));
    });

    it.each(cases)("$name gives $expected, same as initTheme()", ({ saved, device, expected }) => {
        mockDevice(device);
        if (saved) localStorage.setItem(THEME_KEY, saved);

        new Function(inline)();
        const fromScript = document.documentElement.dataset.theme;
        delete document.documentElement.dataset.theme;
        initTheme();

        expect(fromScript).toBe(expected);
        expect(document.documentElement.dataset.theme).toBe(fromScript);
    });
});
