import { mount } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import StatusTag from "./StatusTag.vue";

describe("StatusTag", () => {
    it("shows its text in a chip", () => {
        const wrapper = mount(StatusTag, { props: { text: "Out of stock" } });
        expect(wrapper.text()).toBe("Out of stock");
        expect(wrapper.classes()).toEqual(expect.arrayContaining(["cm-chip", "cm-tag"]));
    });

    it("is styled with tokens only (Text on Surface)", () => {
        const css = readFileSync(
            resolve(import.meta.dirname, "../styles/ceremonial-mischief.css"),
            "utf8",
        );
        const rule = css.match(/\.cm-tag\s*\{[^}]*\}/)?.[0] ?? "";
        expect(rule).toContain("var(--surface)");
        expect(rule).toContain("var(--text)");
        expect(rule).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    });
});
