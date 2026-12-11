import { mount } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import OrderSummary from "./components/OrderSummary.vue";

const show = (props) => mount(OrderSummary, { props });

describe("OrderSummary", () => {
    it.each([
        [1234.5, "$1,234.50"],
        [0, "$0.00"],
        [108.97000000000001, "$108.97"],
    ])("TOTAL for %s reads %s", (total, text) => {
        const w = show({ count: 3, total });
        expect(w.find(".cm-cart-summary-total-value").text()).toBe(text);
    });

    it("shows the count prop as Items and the heading and TOTAL label", () => {
        const w = show({ count: 7, total: 10 });
        expect(w.find("h2").text()).toBe("Order summary");
        expect(w.find(".cm-cart-summary-value").text()).toBe("7");
        expect(w.find(".cm-cart-summary-total-label").text()).toBe("Total");
    });

    it("updates TOTAL when the total prop changes", async () => {
        const w = show({ count: 1, total: 19.99 });
        await w.setProps({ total: 44.49, count: 2 });
        expect(w.find(".cm-cart-summary-total-value").text()).toBe("$44.49");
    });

    describe("clear cart", () => {
        it("shows a CLEAR CART button that emits clear", async () => {
            const w = show({ count: 3, total: 10 });
            const button = w.find("button.cm-cart-clear");
            expect(button.text()).toBe("Clear cart");
            expect(button.attributes("type")).toBe("button");
            await button.trigger("click");
            expect(w.emitted("clear")).toHaveLength(1);
        });

        it("is disabled while busy and emits nothing", async () => {
            const w = show({ count: 3, total: 10, busy: true });
            const button = w.find("button.cm-cart-clear");
            expect(button.attributes("disabled")).toBeDefined();
            await button.trigger("click");
            expect(w.emitted("clear")).toBeUndefined();
        });

        it("is not rendered at count 0", () => {
            const w = show({ count: 0, total: 0 });
            expect(w.find(".cm-cart-clear").exists()).toBe(false);
        });
    });

    describe("stylesheet", () => {
        // jsdom does not load the stylesheet; the computed style is checked in the verify flow.
        const css = readFileSync(
            resolve(import.meta.dirname, "../../styles/ceremonial-mischief.css"),
            "utf8",
        );
        const block = (sel) =>
            css.match(new RegExp(`${sel.replace(/\./g, "\\.")}\\s*\\{[^}]*\\}`))?.[0] ?? "";

        it("sets tabular figures on the TOTAL amount", () => {
            expect(block(".cm-cart-summary-total-value")).toContain(
                "font-variant-numeric: tabular-nums",
            );
        });

        it("styles .cm-cart-clear and .cm-confirm with tokens only, 44px hit area", () => {
            const clearRule = block(".cm-cart-clear");
            expect(clearRule).toContain("min-height: 44px");
            expect(clearRule).toContain("var(--text-muted)");
            const rules = css.match(/\.cm-(?:cart-clear|confirm)[^{]*\{[^}]*\}/g) ?? [];
            expect(rules.length).toBeGreaterThan(3);
            for (const rule of rules) expect(rule).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
            expect(block(".cm-confirm")).toContain("max-width: 480px");
        });

        it("uses tokens, no hex colours, in the .cm-cart-summary rules", () => {
            const rules = css.match(/\.cm-cart-summary[^{]*\{[^}]*\}/g) ?? [];
            expect(rules.length).toBeGreaterThan(3);
            for (const rule of rules) expect(rule).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
            expect(block(".cm-cart-summary-total")).toContain("var(--border)");
            expect(block(".cm-cart-summary-total-label")).toContain("var(--text)");
        });
    });
});
