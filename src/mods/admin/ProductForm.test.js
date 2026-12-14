import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { api } from "../../api.js";
import { fakeAdapter } from "../../mocks/http.js";
import {
    allProducts,
    createdProduct201,
    descriptionRequired400,
    forbidden403,
    nameRequired400,
    notFoundError,
    priceInvalid400,
    priceZero400,
    updated200,
} from "../../mocks/products.js";
import ProductForm from "./components/ProductForm.vue";

const original = api.defaults.adapter;
let wrapper;
afterEach(() => {
    api.defaults.adapter = original;
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = "";
});

// Records every request body so a test can check what was sent.
function serve(route) {
    const calls = [];
    const bodies = [];
    const inner = fakeAdapter({ "POST /products": route }, calls);
    api.defaults.adapter = (config) => {
        bodies.push(JSON.parse(config.data));
        return inner(config);
    };
    return { calls, bodies };
}

async function openForm(props = {}) {
    wrapper = mount(ProductForm, { props: { open: false, ...props }, attachTo: document.body });
    await wrapper.setProps({ open: true });
    await flushPromises();
    return wrapper;
}

const fill = async (name, description, price) => {
    await wrapper.find("#product-name").setValue(name);
    await wrapper.find("#product-description").setValue(description);
    await wrapper.find("#product-price").setValue(price);
};
const submit = async () => {
    await wrapper.find("form").trigger("submit");
    await flushPromises();
};

describe("ProductForm", () => {
    it("renders nothing while closed", () => {
        wrapper = mount(ProductForm, { props: { open: false } });
        expect(wrapper.find("[role=dialog]").exists()).toBe(false);
    });

    it("is a labelled modal dialog with the three fields and two buttons", async () => {
        await openForm();
        const dialog = wrapper.find("[role=dialog]");
        expect(dialog.attributes("aria-modal")).toBe("true");
        const title = wrapper.find(`#${dialog.attributes("aria-labelledby")}`);
        expect(title.text()).toBe("Add product");
        expect(wrapper.findAll("label").map((l) => l.text())).toEqual([
            "Name",
            "Description",
            "Price (USD)",
        ]);
        expect(wrapper.find("label[for=product-name]").exists()).toBe(true);
        expect(wrapper.find("textarea#product-description").exists()).toBe(true);
        expect(wrapper.find("#product-price").attributes("inputmode")).toBe("decimal");
        expect(wrapper.findAll(".cm-modal-actions button").map((b) => b.text())).toEqual([
            "Cancel",
            "Add product",
        ]);
        expect(wrapper.find(".cm-modal-actions .btn-primary").text()).toBe("Add product");
        expect(wrapper.find(".cm-modal-close").attributes("aria-label")).toBe("Close");
    });

    it.each([
        ["name", ["", "d", "5"], "#product-name", "Name is required."],
        ["description", ["n", "  ", "5"], "#product-description", "Description is required."],
        ["price", ["n", "d", "0"], "#product-price", "Price must be more than 0."],
        ["price", ["n", "d", "0.00"], "#product-price", "Price must be more than 0."],
        ["price", ["n", "d", "-1"], "#product-price", "Price must be more than 0."],
        ["price", ["n", "d", "abc"], "#product-price", "Price must be a number."],
        ["price", ["n", "d", ""], "#product-price", "Price must be a number."],
    ])("a bad %s shows an error and sends nothing", async (_field, values, selector, text) => {
        const { calls } = serve({ status: 201, data: createdProduct201 });
        await openForm();
        await fill(...values);
        await submit();
        const input = wrapper.find(selector);
        expect(input.attributes("aria-invalid")).toBe("true");
        expect(wrapper.find(`#${input.attributes("aria-describedby")}`).text()).toBe(text);
        expect(calls).toHaveLength(0);
        expect(wrapper.emitted("saved")).toBeUndefined();
        expect(document.activeElement).toBe(input.element);
    });

    it("sends the price as a number and emits saved with the server's product", async () => {
        const { calls, bodies } = serve({
            status: 201,
            data: { ...createdProduct201, price: 0.5 },
        });
        await openForm();
        await fill("  Gyokuro 40g ", "Shaded.", "0.5");
        await submit();
        expect(calls).toEqual(["POST /products"]);
        expect(bodies).toEqual([{ name: "Gyokuro 40g", description: "Shaded.", price: 0.5 }]);
        expect(typeof bodies[0].price).toBe("number");
        expect(wrapper.emitted("saved")).toHaveLength(1);
        expect(wrapper.emitted("saved")[0][0].name).toBe(createdProduct201.name);
    });

    it.each([
        [nameRequired400, "Name must be a non-empty string"],
        [descriptionRequired400, "Description must be a non-empty string"],
        [priceInvalid400, "Price must be a non-negative number"],
        [priceZero400, "Price must be more than 0."],
    ])("a 400 shows the server text as given and the form stays open", async (body, text) => {
        serve({ status: 400, data: body });
        await openForm();
        await fill("n", "d", "5");
        await submit();
        expect(wrapper.find(".cm-banner-error[role=alert]").text()).toBe(text);
        expect(wrapper.find("[role=dialog]").exists()).toBe(true);
        expect(wrapper.find("#product-name").element.value).toBe("n");
        expect(wrapper.emitted("saved")).toBeUndefined();
        expect(wrapper.emitted("close")).toBeUndefined();
    });

    it("a 403 tells the page, which sends the user to the shop", async () => {
        serve({ status: 403, data: forbidden403 });
        await openForm();
        await fill("n", "d", "5");
        await submit();
        expect(wrapper.emitted("forbidden")).toHaveLength(1);
        expect(wrapper.find(".cm-banner-error").exists()).toBe(false);
    });

    it("posts once on a double click", async () => {
        const { calls } = serve({ status: 201, data: createdProduct201 });
        await openForm();
        await fill("n", "d", "5");
        const form = wrapper.find("form");
        form.trigger("submit");
        form.trigger("submit");
        await flushPromises();
        expect(calls).toEqual(["POST /products"]);
        expect(wrapper.emitted("saved")).toHaveLength(1);
    });

    it("disables both buttons and the close x while sending", async () => {
        api.defaults.adapter = () => new Promise(() => {});
        await openForm();
        await fill("n", "d", "5");
        await wrapper.find("form").trigger("submit");
        expect(wrapper.find("form").attributes("aria-busy")).toBe("true");
        for (const button of wrapper.findAll("button")) {
            expect(button.attributes("disabled")).toBeDefined();
        }
        await wrapper.find("[role=dialog]").trigger("keydown", { key: "Escape" });
        expect(wrapper.emitted("close")).toBeUndefined();
    });

    it("Esc, the x and Cancel each ask to close", async () => {
        await openForm();
        await wrapper.find("[role=dialog]").trigger("keydown", { key: "Escape" });
        await wrapper.find(".cm-modal-close").trigger("click");
        await wrapper.find(".cm-modal-actions .btn-secondary").trigger("click");
        expect(wrapper.emitted("close")).toHaveLength(3);
    });

    it("moves focus to Name on open and back to the opener on close", async () => {
        const opener = document.createElement("button");
        document.body.append(opener);
        opener.focus();
        await openForm();
        expect(document.activeElement).toBe(wrapper.find("#product-name").element);
        await wrapper.setProps({ open: false });
        await flushPromises();
        expect(document.activeElement).toBe(opener);
        expect(document.body.style.overflow).toBe("");
    });

    it("keeps Tab inside the dialog", async () => {
        await openForm();
        const dialog = wrapper.find("[role=dialog]");
        const add = wrapper.find(".cm-modal-actions .btn-primary").element;
        add.focus();
        await dialog.trigger("keydown", { key: "Tab" });
        expect(document.activeElement).toBe(wrapper.find(".cm-modal-close").element);
        await dialog.trigger("keydown", { key: "Tab", shiftKey: true });
        expect(document.activeElement).toBe(add);
    });

    it("starts empty every time it opens", async () => {
        await openForm();
        await fill("n", "d", "-1");
        await submit();
        await wrapper.setProps({ open: false });
        await wrapper.setProps({ open: true });
        await flushPromises();
        expect(wrapper.find("#product-name").element.value).toBe("");
        expect(wrapper.find(".cm-field-error").exists()).toBe(false);
    });
});

describe("ProductForm in edit mode", () => {
    const product = allProducts[0];
    const route = `PATCH /products/${product._id}/update`;

    function serveEdit(response) {
        const calls = [];
        const bodies = [];
        const inner = fakeAdapter({ [route]: response }, calls);
        api.defaults.adapter = (config) => {
            bodies.push(JSON.parse(config.data));
            return inner(config);
        };
        return { calls, bodies };
    }

    it("opens as EDIT PRODUCT with SAVE CHANGES and the product's current values", async () => {
        await openForm({ product });
        expect(wrapper.find("#product-form-title").text()).toBe("Edit product");
        expect(wrapper.find(".cm-modal-actions .btn-primary").text()).toBe("Save changes");
        expect(wrapper.find("#product-name").element.value).toBe(product.name);
        expect(wrapper.find("#product-description").element.value).toBe(product.description);
        expect(wrapper.find("#product-price").element.value).toBe("1800.00");
        expect(document.activeElement).toBe(wrapper.find("#product-name").element);
    });

    it.each([
        ["empty name", ["", "d", "5"], "#product-name"],
        ["empty description", ["n", " ", "5"], "#product-description"],
        ["a price of 0", ["n", "d", "0"], "#product-price"],
        ["a negative price", ["n", "d", "-1"], "#product-price"],
        ["a price that is not a number", ["n", "d", "abc"], "#product-price"],
    ])("%s shows the field error and sends nothing", async (_label, values, selector) => {
        const { calls } = serveEdit({ status: 200, data: updated200 });
        await openForm({ product });
        await fill(...values);
        await submit();
        expect(wrapper.find(selector).attributes("aria-invalid")).toBe("true");
        expect(calls).toHaveLength(0);
        expect(wrapper.emitted("saved")).toBeUndefined();
    });

    it("sends one PATCH with trimmed strings and the price as a number, then emits saved", async () => {
        const { calls, bodies } = serveEdit({ status: 200, data: updated200 });
        await openForm({ product });
        await fill("  New name ", " New text. ", "19.5");
        await submit();
        expect(calls).toEqual([route]);
        expect(bodies).toEqual([{ name: "New name", description: "New text.", price: 19.5 }]);
        expect(typeof bodies[0].price).toBe("number");
        const [saved] = wrapper.emitted("saved")[0];
        expect(saved).toEqual({
            ...product,
            name: "New name",
            description: "New text.",
            price: 19.5,
        });
    });

    it("refuses a price of 0 with the exact line and sends nothing", async () => {
        const { calls } = serveEdit({ status: 200, data: updated200 });
        await openForm({ product });
        await fill(product.name, product.description, "0");
        await submit();
        const input = wrapper.find("#product-price");
        expect(wrapper.find(`#${input.attributes("aria-describedby")}`).text()).toBe(
            "Price must be more than 0.",
        );
        expect(calls).toHaveLength(0);
        expect(wrapper.emitted("saved")).toBeUndefined();
    });

    it.each([
        [400, nameRequired400, "Name must be a non-empty string"],
        [400, priceInvalid400, "Price must be a non-negative number"],
        [400, priceZero400, "Price must be more than 0."],
        [404, notFoundError, "Product not found"],
    ])("a %i shows the server text and keeps the typed values", async (status, data, text) => {
        serveEdit({ status, data });
        await openForm({ product });
        await fill("Typed name", "Typed text", "7");
        await submit();
        expect(wrapper.find(".cm-banner-error[role=alert]").text()).toBe(text);
        expect(wrapper.find("#product-name").element.value).toBe("Typed name");
        expect(wrapper.emitted("saved")).toBeUndefined();
        expect(wrapper.emitted("close")).toBeUndefined();
    });

    it("a 403 tells the page", async () => {
        serveEdit({ status: 403, data: forbidden403 });
        await openForm({ product });
        await submit();
        expect(wrapper.emitted("forbidden")).toHaveLength(1);
    });

    it("create mode after an edit starts empty with ADD PRODUCT", async () => {
        await openForm({ product });
        await wrapper.setProps({ open: false, product: null });
        await wrapper.setProps({ open: true });
        await flushPromises();
        expect(wrapper.find("#product-form-title").text()).toBe("Add product");
        expect(wrapper.find(".cm-modal-actions .btn-primary").text()).toBe("Add product");
        expect(wrapper.find("#product-name").element.value).toBe("");
        expect(wrapper.find("#product-price").element.value).toBe("");
    });

    it("reopening for another product shows that product's values", async () => {
        await openForm({ product });
        await wrapper.setProps({ open: false });
        await wrapper.setProps({ product: allProducts[2], open: true });
        await flushPromises();
        expect(wrapper.find("#product-name").element.value).toBe(allProducts[2].name);
        expect(wrapper.find("#product-price").element.value).toBe("900.00");
    });
});
