import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { allProducts } from "../../mocks/products.js";
import ProductTable from "./components/ProductTable.vue";

const rows = (wrapper) => wrapper.findAll("tbody tr");

describe("ProductTable", () => {
    it("shows one row per product with name, description, USD price and status", () => {
        const wrapper = mount(ProductTable, { props: { products: allProducts } });
        expect(rows(wrapper)).toHaveLength(allProducts.length);
        rows(wrapper).forEach((row, i) => {
            expect(row.find(".cm-admin-name").text()).toBe(allProducts[i].name);
            expect(row.find(".cm-admin-description").text()).toBe(allProducts[i].description);
        });
        expect(rows(wrapper)[0].find(".cm-admin-price").text()).toBe("$1,800.00");
        expect(rows(wrapper)[2].find(".cm-admin-price").text()).toBe("$900.00");
    });

    it("keeps the server order", () => {
        const wrapper = mount(ProductTable, { props: { products: [...allProducts].reverse() } });
        expect(wrapper.findAll(".cm-admin-name").map((n) => n.text())).toEqual(
            [...allProducts].reverse().map((p) => p.name),
        );
    });

    it("shows an Active chip for active products and an Inactive chip for archived ones", () => {
        const wrapper = mount(ProductTable, { props: { products: allProducts } });
        const chips = wrapper.findAll(".cm-chip");
        expect(chips.map((c) => c.text())).toEqual(["Active", "Active", "Inactive"]);
        expect(chips[0].classes()).toContain("cm-chip-active");
        expect(chips[2].classes()).toContain("cm-chip-inactive");
        expect(chips[2].classes()).not.toContain("cm-chip-active");
    });

    it("has an EDIT button per row named after the product, and click emits the product", async () => {
        const wrapper = mount(ProductTable, { props: { products: allProducts } });
        const buttons = wrapper.findAll("tbody button.cm-admin-edit");
        expect(buttons).toHaveLength(allProducts.length);
        expect(buttons.map((b) => b.attributes("aria-label"))).toEqual(
            allProducts.map((p) => `Edit ${p.name}`),
        );
        expect(buttons[0].text()).toBe("Edit");
        await buttons[2].trigger("click");
        expect(wrapper.emitted("edit")).toEqual([[allProducts[2]]]);
    });

    it("has one switch per row, named Deactivate / Activate, checked when active", () => {
        const wrapper = mount(ProductTable, { props: { products: allProducts } });
        const switches = wrapper.findAll("tbody [role=switch]");
        expect(switches).toHaveLength(allProducts.length);
        expect(switches.map((s) => s.attributes("aria-label"))).toEqual([
            `Deactivate ${allProducts[0].name}`,
            `Deactivate ${allProducts[1].name}`,
            `Activate ${allProducts[2].name}`,
        ]);
        expect(switches.map((s) => s.attributes("aria-checked"))).toEqual([
            "true",
            "true",
            "false",
        ]);
        switches.forEach((s) => expect(s.attributes("type")).toBe("button"));
    });

    it("puts the switch after EDIT in the Actions cell", () => {
        const wrapper = mount(ProductTable, { props: { products: allProducts } });
        const kids = [...rows(wrapper)[0].find(".cm-admin-actions").element.children];
        expect(kids.map((k) => k.className.split(" ")[0])).toEqual(["cm-admin-edit", "cm-switch"]);
    });

    it("a click on a switch emits toggle with that product", async () => {
        const wrapper = mount(ProductTable, { props: { products: allProducts } });
        await wrapper.findAll("[role=switch]")[2].trigger("click");
        expect(wrapper.emitted("toggle")).toEqual([[allProducts[2]]]);
    });

    it("the row in flight is aria-disabled and its click emits nothing", async () => {
        const wrapper = mount(ProductTable, {
            props: { products: allProducts, busyId: allProducts[1]._id },
        });
        const switches = wrapper.findAll("[role=switch]");
        expect(switches.map((s) => s.attributes("aria-disabled"))).toEqual([
            undefined,
            "true",
            undefined,
        ]);
        await switches[1].trigger("click");
        expect(wrapper.emitted("toggle")).toBeUndefined();
    });

    it("has the five column headers and no row for no products", () => {
        const wrapper = mount(ProductTable, { props: { products: [] } });
        expect(wrapper.findAll("th").map((h) => h.text())).toEqual([
            "Name",
            "Description",
            "Price",
            "Status",
            "Actions",
        ]);
        expect(rows(wrapper)).toHaveLength(0);
    });

    it("renders text, not HTML", () => {
        const wrapper = mount(ProductTable, {
            props: {
                products: [{ ...allProducts[0], name: "<b>Bold</b>", description: "<i>x</i>" }],
            },
        });
        expect(wrapper.find("tbody b").exists()).toBe(false);
        expect(wrapper.find(".cm-admin-name").text()).toBe("<b>Bold</b>");
    });
});
