import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { cartWithCents200, centsProducts } from "../../mocks/cart.js";
import {
    activeProducts,
    archivedProduct,
    discontinuedProduct,
    outOfStockProduct,
} from "../../mocks/products.js";
import CartRow from "./components/CartRow.vue";

const [product] = activeProducts;
const item = (quantity) => ({ productId: product._id, quantity, subtotal: quantity * 1800 });
const row = (props = {}) =>
    mount(CartRow, {
        props: { item: item(2), product, ...props },
        attachTo: document.body,
    });
const minus = (w) => w.find(`button[aria-label='Decrease quantity of ${product.name}']`);
const plus = (w) => w.find(`button[aria-label='Increase quantity of ${product.name}']`);

describe("CartRow stepper", () => {
    it("shows the server quantity and the stepper without a visible QUANTITY label", () => {
        const wrapper = row();
        expect(wrapper.find(".cm-qty-value").text()).toBe("2");
        expect(wrapper.find(".label").classes()).toContain("visually-hidden");
        wrapper.unmount();
    });

    it("+ emits change with the product id and n + 1", async () => {
        const wrapper = row();
        await plus(wrapper).trigger("click");
        expect(wrapper.emitted("change")).toEqual([[product._id, 3]]);
        wrapper.unmount();
    });

    it("− emits change with n - 1", async () => {
        const wrapper = row({ item: item(3) });
        await minus(wrapper).trigger("click");
        expect(wrapper.emitted("change")).toEqual([[product._id, 2]]);
        wrapper.unmount();
    });

    it("keeps the old quantity until the server answers (no optimistic update)", async () => {
        const wrapper = row();
        await plus(wrapper).trigger("click");
        expect(wrapper.find(".cm-qty-value").text()).toBe("2");
        await wrapper.setProps({ item: item(3) });
        expect(wrapper.find(".cm-qty-value").text()).toBe("3");
        wrapper.unmount();
    });

    it("− is disabled at 1 and a click emits nothing", async () => {
        const wrapper = row({ item: item(1) });
        expect(minus(wrapper).attributes("disabled")).toBeDefined();
        await minus(wrapper).trigger("click");
        expect(wrapper.emitted("change")).toBeUndefined();
        wrapper.unmount();
    });

    it("disables both buttons while busy", () => {
        const wrapper = row({ item: item(3), busy: true });
        expect(minus(wrapper).attributes("disabled")).toBeDefined();
        expect(plus(wrapper).attributes("disabled")).toBeDefined();
        wrapper.unmount();
    });

    it("shows the row error as an alert", () => {
        const wrapper = row({ error: "Item not found in cart" });
        const alert = wrapper.find("[role=alert]");
        expect(alert.text()).toBe("Item not found in cart");
        expect(row().find("[role=alert]").exists()).toBe(false);
        wrapper.unmount();
    });

    it("gives focus back to the used button when the request ends", async () => {
        const wrapper = row({ item: item(2) });
        await plus(wrapper).trigger("click");
        await wrapper.setProps({ busy: true });
        await wrapper.setProps({ busy: false, item: item(3) });
        await wrapper.vm.$nextTick();
        expect(document.activeElement).toBe(plus(wrapper).element);
        wrapper.unmount();
    });

    it("moves focus to + when − is disabled at 1 after the answer", async () => {
        const wrapper = row({ item: item(2) });
        await minus(wrapper).trigger("click");
        await wrapper.setProps({ busy: true });
        await wrapper.setProps({ busy: false, item: item(1) });
        await wrapper.vm.$nextTick();
        expect(document.activeElement).toBe(plus(wrapper).element);
        wrapper.unmount();
    });

    it("does not take focus in a row that was not used", async () => {
        const wrapper = row();
        await wrapper.setProps({ busy: true });
        await wrapper.setProps({ busy: false });
        await wrapper.vm.$nextTick();
        expect(document.activeElement).toBe(document.body);
        wrapper.unmount();
    });
});

describe("CartRow subtotal", () => {
    const [lineA, lineB] = cartWithCents200.cart.cartItems;
    const subtotalOf = (w) => w.find(".cm-cart-subtotal");

    it("shows the server subtotal in USD with 2 decimals", () => {
        const a = row({ item: lineA, product: centsProducts[0] });
        const b = row({ item: lineB, product: centsProducts[1] });
        expect(subtotalOf(a).text()).toBe("$59.97");
        expect(subtotalOf(b).text()).toBe("$49.00");
        a.unmount();
        b.unmount();
    });

    it("uses thousands separators", () => {
        const wrapper = row({ item: { ...lineA, subtotal: 1234.5 } });
        expect(subtotalOf(wrapper).text()).toBe("$1,234.50");
        wrapper.unmount();
    });

    it("the fixture lines are quantity x price", () => {
        expect(lineA.quantity * centsProducts[0].price).toBeCloseTo(lineA.subtotal, 2);
        expect(lineB.quantity * centsProducts[1].price).toBeCloseTo(lineB.subtotal, 2);
    });

    it("shows no subtotal when the product call failed (unloadable row)", () => {
        const wrapper = row({ item: lineA, product: null });
        expect(wrapper.find(".cm-cart-name").text()).toBe("Couldn't load this item");
        expect(subtotalOf(wrapper).exists()).toBe(false);
        wrapper.unmount();
    });

    it("shows the server value even when it differs from quantity x price, and follows a prop update", async () => {
        const wrapper = row({ item: { ...lineA, subtotal: 60 }, product: centsProducts[0] });
        expect(subtotalOf(wrapper).text()).toBe("$60.00");
        await wrapper.setProps({ item: { ...lineA, quantity: 4, subtotal: 79.96 } });
        expect(subtotalOf(wrapper).text()).toBe("$79.96");
        wrapper.unmount();
    });
});

describe("CartRow remove", () => {
    const removeBtn = (w) => w.find(`button[aria-label='Remove ${product.name}']`);

    it("has a REMOVE button named Remove <name>", () => {
        const wrapper = row();
        const btn = removeBtn(wrapper);
        expect(btn.exists()).toBe(true);
        expect(btn.text()).toBe("Remove");
        expect(btn.attributes("type")).toBe("button");
        wrapper.unmount();
    });

    it("a click emits remove with the product id", async () => {
        const wrapper = row();
        await removeBtn(wrapper).trigger("click");
        expect(wrapper.emitted("remove")).toEqual([[product._id]]);
        wrapper.unmount();
    });

    it("is disabled while busy and a click emits nothing", async () => {
        const wrapper = row({ busy: true });
        expect(removeBtn(wrapper).attributes("disabled")).toBeDefined();
        await removeBtn(wrapper).trigger("click");
        expect(wrapper.emitted("remove")).toBeUndefined();
        wrapper.unmount();
    });

    it("is on a row that could not load too, named Remove Couldn't load this item", async () => {
        const wrapper = row({ product: null });
        const btn = wrapper.find(`button[aria-label="Remove Couldn't load this item"]`);
        expect(btn.exists()).toBe(true);
        await btn.trigger("click");
        expect(wrapper.emitted("remove")).toEqual([[product._id]]);
        wrapper.unmount();
    });
});

describe("CartRow supply (ECA-30)", () => {
    const tagOf = (w) => w.find(".cm-tag");

    it.each([
        [outOfStockProduct, "Out of stock"],
        [discontinuedProduct, "Discontinued"],
        [archivedProduct, "Not for sale right now"],
    ])("an inactive product (%#) shows the tag %s", (inactive, text) => {
        const wrapper = row({ product: inactive });
        expect(tagOf(wrapper).text()).toBe(text);
        expect(wrapper.find(".cm-cart-name").text()).toBe(inactive.name);
        wrapper.unmount();
    });

    it("puts the tag after the price each, as in the cart frames (ECA-30R2)", () => {
        const wrapper = row({ product: outOfStockProduct });
        const kids = [...wrapper.find(".cm-cart-info").element.children].map((el) => el.className);
        expect(kids[0]).toContain("cm-cart-name");
        expect(kids[1]).toContain("cm-cart-each");
        expect(kids[2]).toContain("cm-tag");
        wrapper.unmount();
    });

    it("an active product has no tag, and neither does a loading or failed one", () => {
        for (const props of [{}, { product: undefined }, { product: null }]) {
            const wrapper = row(props);
            expect(tagOf(wrapper).exists()).toBe(false);
            wrapper.unmount();
        }
    });

    it("Remove stays enabled on every kind of unavailable row", async () => {
        for (const inactive of [outOfStockProduct, discontinuedProduct, archivedProduct, null]) {
            const wrapper = row({ product: inactive });
            const btn = wrapper.find("button.cm-cart-remove");
            expect(btn.attributes("disabled")).toBeUndefined();
            await btn.trigger("click");
            expect(wrapper.emitted("remove")).toEqual([[product._id]]);
            wrapper.unmount();
        }
    });

    it('a row whose product did not load reads "Couldn\'t load this item" with no price line', () => {
        const wrapper = row({ product: null });
        expect(wrapper.find(".cm-cart-name").text()).toBe("Couldn't load this item");
        expect(wrapper.find(".cm-cart-each").exists()).toBe(false);
        expect(tagOf(wrapper).exists()).toBe(false);
        wrapper.unmount();
    });

    it("the stepper stops at 5: + disabled, cap line shown, no change emitted", async () => {
        const wrapper = row({ item: item(5) });
        expect(plus(wrapper).attributes("disabled")).toBeDefined();
        expect(wrapper.find(".cm-limit").text()).toBe("Limited supply: max 5");
        await plus(wrapper).trigger("click");
        expect(wrapper.emitted("change")).toBeUndefined();
        wrapper.unmount();
    });

    it("at 4 + still works and the cap line is hidden", async () => {
        const wrapper = row({ item: item(4) });
        expect(wrapper.find(".cm-limit").exists()).toBe(false);
        await plus(wrapper).trigger("click");
        expect(wrapper.emitted("change")).toEqual([[product._id, 5]]);
        wrapper.unmount();
    });
});

describe("CartRow placeholder and disabled stepper (ECA-30R2)", () => {
    const buttons = (w) => w.findAll(".cm-qty-btn");

    it("a row whose product did not load has an empty tile, no stepper, no subtotal, REMOVE works", async () => {
        const wrapper = row({ product: null });
        expect(wrapper.find(".cm-cart-well").exists()).toBe(true);
        expect(wrapper.find(".cm-cart-well").element.children).toHaveLength(0);
        expect(wrapper.find(".cm-tin").exists()).toBe(false);
        expect(wrapper.find(".cm-qty").exists()).toBe(false);
        expect(wrapper.find(".cm-cart-subtotal").exists()).toBe(false);
        const remove = wrapper.find("button.cm-cart-remove");
        expect(remove.attributes("aria-label")).toBe("Remove Couldn't load this item");
        await remove.trigger("click");
        expect(wrapper.emitted("remove")).toEqual([[product._id]]);
        wrapper.unmount();
    });

    it.each([[outOfStockProduct], [discontinuedProduct], [archivedProduct]])(
        "a tagged row (%#) keeps its quantity with both stepper buttons disabled and REMOVE enabled",
        (inactive) => {
            const wrapper = row({ item: item(3), product: inactive });
            expect(wrapper.find(".cm-qty-value").text()).toBe("3");
            expect(buttons(wrapper)).toHaveLength(2);
            for (const b of buttons(wrapper)) expect(b.attributes("disabled")).toBeDefined();
            expect(wrapper.find("button.cm-cart-remove").attributes("disabled")).toBeUndefined();
            wrapper.unmount();
        },
    );

    it("an active row keeps an enabled stepper, its tin and its subtotal", () => {
        const wrapper = row({ item: item(3) });
        expect(wrapper.find(".cm-tin").exists()).toBe(true);
        expect(wrapper.find(".cm-cart-subtotal").exists()).toBe(true);
        expect(plus(wrapper).attributes("disabled")).toBeUndefined();
        expect(minus(wrapper).attributes("disabled")).toBeUndefined();
        wrapper.unmount();
    });
});
