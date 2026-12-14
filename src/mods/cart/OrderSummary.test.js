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

    describe("check out", () => {
        it("shows a primary CHECK OUT button between TOTAL and CLEAR CART that emits checkout", async () => {
            const w = show({ count: 3, total: 10 });
            const button = w.find("button.cm-cart-checkout");
            expect(button.text()).toBe("Check out");
            expect(button.classes()).toContain("btn-primary");
            expect(button.attributes("type")).toBe("button");
            const at = (cls) =>
                w.findAll(".cm-cart-summary > *").findIndex((el) => el.classes().includes(cls));
            expect(at("cm-cart-summary-total")).toBeGreaterThan(-1);
            expect(at("cm-cart-summary-total")).toBeLessThan(at("cm-cart-checkout"));
            expect(at("cm-cart-checkout")).toBeLessThan(at("cm-cart-clear"));
            await button.trigger("click");
            expect(w.emitted("checkout")).toHaveLength(1);
        });

        it.each([["busy"], ["checkingOut"]])(
            "is disabled while %s and emits nothing",
            async (prop) => {
                const w = show({ count: 3, total: 10, [prop]: true });
                const button = w.find("button.cm-cart-checkout");
                expect(button.attributes("disabled")).toBeDefined();
                await button.trigger("click");
                expect(w.emitted("checkout")).toBeUndefined();
            },
        );

        it("is aria-busy only while checking out", async () => {
            const w = show({ count: 3, total: 10 });
            expect(w.find(".cm-cart-checkout").attributes("aria-busy")).toBe("false");
            await w.setProps({ checkingOut: true });
            expect(w.find(".cm-cart-checkout").attributes("aria-busy")).toBe("true");
        });

        it("is not rendered at count 0", () => {
            expect(show({ count: 0, total: 0 }).find(".cm-cart-checkout").exists()).toBe(false);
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

        it("styles .cm-cart-checkout full width with a 44px hit area and no hex colours", () => {
            const rule = block(".cm-cart-checkout");
            expect(rule).toContain("width: 100%");
            expect(rule).toContain("min-height: 44px");
            expect(rule).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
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

describe("OrderSummary blocked (ECA-30)", () => {
    const line = (w) => w.find(".cm-cart-blocked");

    it("blocked disables CHECK OUT, shows the line above it and emits nothing on click", async () => {
        const w = show({ count: 3, total: 10, blocked: true });
        const button = w.find("button.cm-cart-checkout");
        expect(button.attributes("disabled")).toBeDefined();
        expect(line(w).text()).toBe("Remove unavailable items to check out.");
        expect(line(w).attributes("role")).toBe("status");
        const kids = w.findAll(".cm-cart-summary > *");
        const at = (cls) => kids.findIndex((el) => el.classes().includes(cls));
        expect(at("cm-cart-blocked")).toBe(at("cm-cart-checkout") - 1);
        await button.trigger("click");
        expect(w.emitted("checkout")).toBeUndefined();
    });

    it("not blocked: no line and CHECK OUT is enabled", () => {
        const w = show({ count: 3, total: 10 });
        expect(line(w).exists()).toBe(false);
        expect(w.find("button.cm-cart-checkout").attributes("disabled")).toBeUndefined();
    });

    it("keeps CLEAR CART enabled while blocked", () => {
        const w = show({ count: 3, total: 10, blocked: true });
        expect(w.find("button.cm-cart-clear").attributes("disabled")).toBeUndefined();
    });
});

describe("OrderSummary unknown (ECA-30R2)", () => {
    const items = (w) => w.find(".cm-cart-summary-value").text();
    const total = (w) => w.find(".cm-cart-summary-total-value").text();

    it("unknown shows a dash for Items and TOTAL and no dollar amount", () => {
        const w = show({ count: 8, total: 190, unknown: true });
        expect(items(w)).toBe("—");
        expect(total(w)).toBe("—");
        expect(w.text()).not.toContain("$");
    });

    it("unknown keeps CHECK OUT disabled when blocked, with the line above it", () => {
        const w = show({ count: 8, total: 190, unknown: true, blocked: true });
        expect(w.find("button.cm-cart-checkout").attributes("disabled")).toBeDefined();
        expect(w.find(".cm-cart-blocked").text()).toBe("Remove unavailable items to check out.");
        expect(w.find("button.cm-cart-clear").exists()).toBe(true);
    });

    it("not unknown keeps the real count and amount", () => {
        const w = show({ count: 5, total: 190 });
        expect(items(w)).toBe("5");
        expect(total(w)).toBe("$190.00");
    });

    it("goes back to numbers when unknown turns false", async () => {
        const w = show({ count: 5, total: 190, unknown: true });
        await w.setProps({ unknown: false });
        expect(items(w)).toBe("5");
        expect(total(w)).toBe("$190.00");
    });

    it("styles the held line with the Text token, not the error colour", () => {
        const css = readFileSync(
            resolve(import.meta.dirname, "../../styles/ceremonial-mischief.css"),
            "utf8",
        );
        const rule = css.match(/\.cm-cart-blocked\s*\{[^}]*\}/)?.[0] ?? "";
        expect(rule).toContain("color: var(--text)");
        expect(rule).not.toContain("--error");
    });
});
