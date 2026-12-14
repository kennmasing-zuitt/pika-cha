import { mount } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import OrderPlaced from "./components/OrderPlaced.vue";

const lines = [
    { key: "a", name: "Ogura Dawn", quantity: 2, subtotal: 3600 },
    { key: "b", name: "Daily Whisk", quantity: 1, subtotal: 19.99 },
];

async function show(props = { lines, total: 3619.99 }) {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: "/", component: { template: "<i/>" } }],
    });
    router.push("/");
    await router.isReady();
    return mount(OrderPlaced, { props, global: { plugins: [router] }, attachTo: document.body });
}

describe("OrderPlaced", () => {
    it("has the heading and the exact thank-you line", async () => {
        const w = await show();
        expect(w.find("h1").text()).toBe("Order placed");
        expect(w.find(".cm-order-placed-text").text()).toBe(
            "Thank you. Your matcha is on its way.",
        );
    });

    it("lists each line as <name> × <n> with its subtotal, then TOTAL", async () => {
        const w = await show();
        const rows = w.findAll(".cm-order-placed-line");
        expect(rows.map((r) => r.find(".cm-order-placed-name").text())).toEqual([
            "Ogura Dawn × 2",
            "Daily Whisk × 1",
        ]);
        expect(rows.map((r) => r.find(".cm-order-placed-amount").text())).toEqual([
            "$3,600.00",
            "$19.99",
        ]);
        expect(w.find(".cm-order-placed-total .label").text()).toBe("Total");
        expect(w.find(".cm-order-placed-total-value").text()).toBe("$3,619.99");
    });

    it("has a Keep shopping link to /", async () => {
        const w = await show();
        const link = w.find("a.btn-primary");
        expect(link.text()).toBe("Keep shopping");
        expect(link.attributes("href")).toBe("/");
    });

    it("shows the decorative swirl badge, not the bowl", async () => {
        const w = await show();
        const img = w.find("img.cm-order-placed-badge");
        expect(img.exists()).toBe(true);
        expect(img.attributes("alt")).toBe("");
        expect(img.attributes("src")).toContain("order-placed-badge-export");
        expect(img.attributes("src")).not.toContain("hero-bowl");
        expect(w.find(".cm-order-placed-bowl").exists()).toBe(false);
    });

    it("focus() puts the focus on the heading", async () => {
        const w = await show();
        w.vm.focus();
        expect(document.activeElement).toBe(w.find("h1").element);
    });

    it("styles .cm-order-placed* with tokens only, tabular figures", () => {
        const css = readFileSync(
            resolve(import.meta.dirname, "../../styles/ceremonial-mischief.css"),
            "utf8",
        );
        const rules = css.match(/\.cm-order-placed[^{]*\{[^}]*\}/g) ?? [];
        expect(rules.length).toBeGreaterThan(8);
        for (const rule of rules) expect(rule).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        const panel = css.match(/\.cm-order-placed\s*\{[^}]*\}/)[0];
        expect(panel).toContain("var(--secondary)");
        expect(panel).toContain("var(--on-fill)");
        expect(panel).toContain("var(--cm-radius-xl)");
        expect(css.match(/\.cm-order-placed-amount,[^{]*\{[^}]*\}/)[0]).toContain("tabular-nums");
    });

    it("drops the focus box on the heading only and keeps the global ring", () => {
        const css = readFileSync(
            resolve(import.meta.dirname, "../../styles/ceremonial-mischief.css"),
            "utf8",
        );
        const rule = css.match(
            /\.cm-order-placed-title:focus,\s*\.cm-order-placed-title:focus-visible\s*\{[^}]*\}/,
        )[0];
        expect(rule).toContain("outline: none");
        expect(rule).toContain("box-shadow: none");
        expect(css.match(/(?:^|\n):focus-visible,[^{]*\{[^}]*\}/)[0]).toContain(
            "box-shadow: var(--rim)",
        );
        for (const sel of [
            ".btn:focus-visible",
            ".nav-link:focus-visible",
            ".cm-theme-toggle:focus-visible",
        ])
            expect(css).toContain(sel);
    });

    it("DESIGN.md allows the swirl badge in checkout", () => {
        const md = readFileSync(resolve(import.meta.dirname, "../../../DESIGN.md"), "utf8");
        expect(md).not.toContain("no illustration");
        expect(md).toContain("swirl badge");
    });
});
