import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../../api.js";
import { fakeAdapter, pendingAdapter } from "../../mocks/http.js";
import {
    allProducts,
    createdProduct201,
    forbidden403,
    nameRequired400,
    serverError,
    updated200,
} from "../../mocks/products.js";
import AdminPage from "./pages/AdminPage.vue";

const original = api.defaults.adapter;
afterEach(() => {
    api.defaults.adapter = original;
    document.body.innerHTML = "";
});

const serve = (status, data) => {
    api.defaults.adapter = fakeAdapter({ "GET /products/all": { status, data } });
};

async function mountAdmin() {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: "/", name: "Home", component: { template: "<i/>" } },
            { path: "/admin", name: "Admin", component: AdminPage },
        ],
    });
    router.push("/admin");
    await router.isReady();
    const wrapper = mount(AdminPage, {
        global: { plugins: [router] },
        attachTo: document.body,
    });
    return { wrapper, router };
}

describe("AdminPage", () => {
    it("shows every product, active and inactive, with the right chips", async () => {
        serve(200, allProducts);
        const { wrapper } = await mountAdmin();
        await flushPromises();
        expect(wrapper.find("h1").text()).toBe("Products");
        expect(wrapper.findAll("tbody tr")).toHaveLength(allProducts.length);
        expect(wrapper.findAll(".cm-admin-name").map((n) => n.text())).toEqual(
            allProducts.map((p) => p.name),
        );
        expect(wrapper.findAll(".cm-chip").map((c) => c.text())).toEqual([
            "Active",
            "Active",
            "Inactive",
        ]);
        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("false");
    });

    it("is busy while the request is pending", async () => {
        api.defaults.adapter = pendingAdapter();
        const { wrapper } = await mountAdmin();
        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("true");
    });

    it("sends the user to Home on a 403", async () => {
        serve(403, forbidden403);
        const { wrapper, router } = await mountAdmin();
        await flushPromises();
        expect(router.currentRoute.value.name).toBe("Home");
        expect(wrapper.find("[role=alert]").exists()).toBe(false);
    });

    it("shows the server message and stays put on a 500", async () => {
        serve(500, serverError);
        const { wrapper, router } = await mountAdmin();
        await flushPromises();
        expect(wrapper.find(".cm-error[role=alert]").text()).toBe("Internal Server Error");
        expect(wrapper.find("table").exists()).toBe(false);
        expect(router.currentRoute.value.name).toBe("Admin");
    });

    it("shows the heading and an empty table when there are no products", async () => {
        serve(200, []);
        const { wrapper } = await mountAdmin();
        await flushPromises();
        expect(wrapper.find("h1").text()).toBe("Products");
        expect(wrapper.findAll("tbody tr")).toHaveLength(0);
        expect(wrapper.find("[role=alert]").exists()).toBe(false);
    });

    describe("add product", () => {
        // GET /products/all answers the first list, then the second one after the create.
        function serveCreate({
            create,
            lists = [allProducts, [...allProducts, createdProduct201]],
        }) {
            const calls = [];
            const queue = [...lists];
            const inner = fakeAdapter({ "POST /products": create }, calls);
            api.defaults.adapter = (config) => {
                if (config.method === "get" && config.url === "/products/all") {
                    calls.push("GET /products/all");
                    const next = queue.length > 1 ? queue.shift() : queue[0];
                    if (next instanceof Error) return Promise.reject(next);
                    return Promise.resolve({
                        status: 200,
                        statusText: "200",
                        data: next,
                        headers: {},
                        config,
                    });
                }
                return inner(config);
            };
            return calls;
        }

        const create = { status: 201, data: createdProduct201 };
        const fillAndSubmit = async (wrapper, name = createdProduct201.name) => {
            await wrapper.find("#product-name").setValue(name);
            await wrapper.find("#product-description").setValue("Shaded for three weeks.");
            await wrapper.find("#product-price").setValue("24");
            await wrapper.find("[role=dialog] form").trigger("submit");
            await flushPromises();
        };

        it("has one primary action, ADD PRODUCT, and no dialog until it is clicked", async () => {
            serveCreate({ create });
            const { wrapper } = await mountAdmin();
            await flushPromises();
            expect(wrapper.findAll(".btn-primary").map((b) => b.text())).toEqual(["Add product"]);
            expect(wrapper.find("[role=dialog]").exists()).toBe(false);
            await wrapper.find(".btn-primary").trigger("click");
            expect(wrapper.find("[role=dialog]").exists()).toBe(true);
            expect(wrapper.find("[inert]").exists()).toBe(true);
        });

        it("after a 201 shows the banner, closes the form and lists the new row", async () => {
            const calls = serveCreate({ create });
            const { wrapper } = await mountAdmin();
            await flushPromises();
            // A real click focuses the button first; the form hands focus back to it.
            wrapper.find(".btn-primary").element.focus();
            await wrapper.find(".btn-primary").trigger("click");
            await fillAndSubmit(wrapper);
            expect(wrapper.find("[role=dialog]").exists()).toBe(false);
            expect(wrapper.find("[inert]").exists()).toBe(false);
            expect(wrapper.find("[role=status]").text()).toBe(`${createdProduct201.name} saved.`);
            expect(calls.filter((c) => c === "GET /products/all")).toHaveLength(2);
            expect(calls).toContain("POST /products");
            const names = wrapper.findAll(".cm-admin-name").map((n) => n.text());
            expect(names).toEqual([...allProducts.map((p) => p.name), createdProduct201.name]);
            expect(wrapper.findAll("tbody tr")).toHaveLength(allProducts.length + 1);
            expect(document.activeElement).toBe(wrapper.find(".btn-primary").element);
        });

        it("a 400 keeps the form open with the server text and no banner", async () => {
            const calls = serveCreate({ create: { status: 400, data: nameRequired400 } });
            const { wrapper } = await mountAdmin();
            await flushPromises();
            await wrapper.find(".btn-primary").trigger("click");
            await fillAndSubmit(wrapper, "x");
            expect(wrapper.find("[role=dialog] .cm-banner-error").text()).toBe(
                "Name must be a non-empty string",
            );
            expect(wrapper.find("[role=status]").exists()).toBe(false);
            expect(calls.filter((c) => c === "GET /products/all")).toHaveLength(1);
        });

        it("a 403 from the create call sends the user to Home", async () => {
            serveCreate({ create: { status: 403, data: forbidden403 } });
            const { wrapper, router } = await mountAdmin();
            await flushPromises();
            await wrapper.find(".btn-primary").trigger("click");
            await fillAndSubmit(wrapper);
            expect(router.currentRoute.value.name).toBe("Home");
        });

        it("keeps the banner and the old list when the refresh fails", async () => {
            const failure = Object.assign(new Error("boom"), {
                isAxiosError: true,
                response: { status: 500, data: serverError },
            });
            serveCreate({ create, lists: [allProducts, failure] });
            const { wrapper, router } = await mountAdmin();
            await flushPromises();
            await wrapper.find(".btn-primary").trigger("click");
            await fillAndSubmit(wrapper);
            expect(wrapper.find("[role=status]").text()).toBe(`${createdProduct201.name} saved.`);
            expect(wrapper.find(".cm-error[role=alert]").text()).toBe("Internal Server Error");
            expect(wrapper.findAll("tbody tr")).toHaveLength(allProducts.length);
            expect(router.currentRoute.value.name).toBe("Admin");
        });

        it("clears the banner when the form opens again", async () => {
            serveCreate({ create });
            const { wrapper } = await mountAdmin();
            await flushPromises();
            await wrapper.find(".btn-primary").trigger("click");
            await fillAndSubmit(wrapper);
            await wrapper.find(".btn-primary").trigger("click");
            expect(wrapper.find("[role=status]").exists()).toBe(false);
        });
    });

    describe("edit product", () => {
        const target = allProducts[1];
        const route = `PATCH /products/${target._id}/update`;
        const edited = {
            ...target,
            name: "Premium Kyoto 120g",
            description: "Rounder.",
            price: 19.5,
        };

        // GET /products/all answers the first list, then the second one after the PATCH.
        function serveEdit({
            patch,
            lists = [allProducts, allProducts.map((p) => (p === target ? edited : p))],
        }) {
            const calls = [];
            const queue = [...lists];
            const inner = fakeAdapter({ [route]: patch }, calls);
            api.defaults.adapter = (config) => {
                if (config.method === "get" && config.url === "/products/all") {
                    calls.push("GET /products/all");
                    const next = queue.length > 1 ? queue.shift() : queue[0];
                    return Promise.resolve({
                        status: 200,
                        statusText: "200",
                        data: next,
                        headers: {},
                        config,
                    });
                }
                return inner(config);
            };
            return calls;
        }

        const patch = { status: 200, data: updated200 };
        const editButton = (wrapper) => wrapper.findAll(".cm-admin-edit")[1];
        const openEdit = async (wrapper) => {
            editButton(wrapper).element.focus();
            await editButton(wrapper).trigger("click");
            await flushPromises();
        };
        const typeAndSubmit = async (wrapper) => {
            await wrapper.find("#product-name").setValue(edited.name);
            await wrapper.find("#product-description").setValue(edited.description);
            await wrapper.find("#product-price").setValue("19.5");
            await wrapper.find("[role=dialog] form").trigger("submit");
            await flushPromises();
        };

        it("EDIT opens the pop-up with that row's values and no banner", async () => {
            serveEdit({ patch });
            const { wrapper } = await mountAdmin();
            await flushPromises();
            await openEdit(wrapper);
            expect(wrapper.find("#product-form-title").text()).toBe("Edit product");
            expect(wrapper.find("#product-name").element.value).toBe(target.name);
            expect(wrapper.find("#product-description").element.value).toBe(target.description);
            expect(wrapper.find("#product-price").element.value).toBe("1200.00");
            expect(wrapper.find("[inert]").exists()).toBe(true);
            expect(wrapper.find("[role=status]").exists()).toBe(false);
        });

        it("after a 200 shows the banner, reads the list again and shows the new row", async () => {
            const calls = serveEdit({ patch });
            const { wrapper } = await mountAdmin();
            await flushPromises();
            await openEdit(wrapper);
            await typeAndSubmit(wrapper);
            expect(wrapper.find("[role=dialog]").exists()).toBe(false);
            expect(wrapper.find("[role=status]").text()).toBe(`${edited.name} saved.`);
            expect(calls).toEqual(["GET /products/all", route, "GET /products/all"]);
            const row = wrapper.findAll("tbody tr")[1];
            expect(row.find(".cm-admin-name").text()).toBe(edited.name);
            expect(row.find(".cm-admin-description").text()).toBe(edited.description);
            expect(row.find(".cm-admin-price").text()).toBe("$19.50");
            expect(wrapper.findAll("tbody tr")).toHaveLength(allProducts.length);
            expect(document.activeElement).toBe(wrapper.findAll(".cm-admin-edit")[1].element);
        });

        it("a 400 keeps the old row and shows the server text on the form", async () => {
            const calls = serveEdit({ patch: { status: 400, data: nameRequired400 } });
            const { wrapper } = await mountAdmin();
            await flushPromises();
            await openEdit(wrapper);
            await typeAndSubmit(wrapper);
            expect(wrapper.find("[role=dialog] .cm-banner-error").text()).toBe(
                "Name must be a non-empty string",
            );
            expect(wrapper.find("[role=status]").exists()).toBe(false);
            expect(calls.filter((c) => c === "GET /products/all")).toHaveLength(1);
            expect(wrapper.findAll(".cm-admin-name")[1].text()).toBe(target.name);
        });

        it("Cancel and Esc leave the row alone and send nothing", async () => {
            const calls = serveEdit({ patch });
            const { wrapper } = await mountAdmin();
            await flushPromises();
            await openEdit(wrapper);
            await wrapper.find("#product-name").setValue("Typed");
            await wrapper.find(".cm-modal-actions .btn-secondary").trigger("click");
            await flushPromises();
            expect(wrapper.find("[role=dialog]").exists()).toBe(false);
            expect(document.activeElement).toBe(editButton(wrapper).element);
            await openEdit(wrapper);
            await wrapper.find("[role=dialog]").trigger("keydown", { key: "Escape" });
            await flushPromises();
            expect(wrapper.find("[role=dialog]").exists()).toBe(false);
            expect(wrapper.findAll(".cm-admin-name")[1].text()).toBe(target.name);
            expect(calls).toEqual(["GET /products/all"]);
        });

        it("a 403 from the update sends the user to Home", async () => {
            serveEdit({ patch: { status: 403, data: forbidden403 } });
            const { wrapper, router } = await mountAdmin();
            await flushPromises();
            await openEdit(wrapper);
            await typeAndSubmit(wrapper);
            expect(router.currentRoute.value.name).toBe("Home");
        });

        it("ADD PRODUCT after an edit opens an empty create form", async () => {
            serveEdit({ patch });
            const { wrapper } = await mountAdmin();
            await flushPromises();
            await openEdit(wrapper);
            await wrapper.find(".cm-modal-actions .btn-secondary").trigger("click");
            await flushPromises();
            await wrapper.find(".btn-primary").trigger("click");
            expect(wrapper.find("#product-form-title").text()).toBe("Add product");
            expect(wrapper.find("#product-name").element.value).toBe("");
        });
    });
});
