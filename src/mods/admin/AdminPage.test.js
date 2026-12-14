import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHistory, createRouter } from "vue-router";
import { api } from "../../api.js";
import { fakeAdapter, pendingAdapter } from "../../mocks/http.js";
import {
    activateNotFound404,
    activated200,
    allProducts,
    alreadyArchived200,
    archived200,
    createdProduct201,
    forbidden403,
    castError500,
    nameRequired400,
    notFoundError,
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

    describe("deactivate / activate", () => {
        const active = allProducts[0];
        const inactive = allProducts[2];
        const archiveRoute = `PATCH /products/${active._id}/archive`;
        const activateRoute = `PATCH /products/${inactive._id}/activate`;

        function serveToggle(routes) {
            const calls = [];
            api.defaults.adapter = fakeAdapter(
                { "GET /products/all": { status: 200, data: allProducts }, ...routes },
                calls,
            );
            return calls;
        }
        const switchOf = (wrapper, i) => wrapper.findAll("[role=switch]")[i];
        const chipOf = (wrapper, i) => wrapper.findAll(".cm-chip")[i].text();
        const confirmButton = (wrapper) => wrapper.find(".cm-confirm .btn-primary");
        // Turning a product off goes through the reason dialog: the helper presses TURN OFF too.
        const click = async (wrapper, i) => {
            const turningOff = switchOf(wrapper, i).attributes("aria-checked") === "true";
            await switchOf(wrapper, i).trigger("click");
            await flushPromises();
            if (turningOff) {
                await confirmButton(wrapper).trigger("click");
                await flushPromises();
            }
        };
        const ready = async () => {
            const mounted = await mountAdmin();
            await flushPromises();
            return mounted;
        };

        it("deactivate: one PATCH to /archive, chip Inactive, switch Activate, no list reload", async () => {
            const calls = serveToggle({ [archiveRoute]: { status: 200, data: archived200 } });
            const { wrapper } = await ready();
            await click(wrapper, 0);
            expect(calls).toEqual(["GET /products/all", archiveRoute]);
            expect(chipOf(wrapper, 0)).toBe("Inactive");
            expect(switchOf(wrapper, 0).attributes("aria-checked")).toBe("false");
            expect(switchOf(wrapper, 0).attributes("aria-label")).toBe(`Activate ${active.name}`);
            // The other rows do not change.
            expect(chipOf(wrapper, 1)).toBe("Active");
            expect(wrapper.find("[role=alert]").exists()).toBe(false);
        });

        it("activate: one PATCH to /activate, chip Active, switch Deactivate", async () => {
            const calls = serveToggle({ [activateRoute]: { status: 200, data: activated200 } });
            const { wrapper } = await ready();
            await click(wrapper, 2);
            expect(calls).toEqual(["GET /products/all", activateRoute]);
            expect(chipOf(wrapper, 2)).toBe("Active");
            expect(switchOf(wrapper, 2).attributes("aria-checked")).toBe("true");
            expect(switchOf(wrapper, 2).attributes("aria-label")).toBe(
                `Deactivate ${inactive.name}`,
            );
        });

        it("a 200 'already archived' still ends Inactive", async () => {
            serveToggle({ [archiveRoute]: { status: 200, data: alreadyArchived200 } });
            const { wrapper } = await ready();
            await click(wrapper, 0);
            expect(chipOf(wrapper, 0)).toBe("Inactive");
            expect(switchOf(wrapper, 0).attributes("aria-checked")).toBe("false");
        });

        it("deactivate and back leaves the row as the server had it", async () => {
            serveToggle({
                [archiveRoute]: { status: 200, data: archived200 },
                [`PATCH /products/${active._id}/activate`]: { status: 200, data: activated200 },
            });
            const { wrapper } = await ready();
            await click(wrapper, 0);
            await click(wrapper, 0);
            expect(chipOf(wrapper, 0)).toBe("Active");
            expect(switchOf(wrapper, 0).attributes("aria-checked")).toBe("true");
        });

        it.each([
            ["archive 404 { error }", 0, archiveRoute, 404, notFoundError, "Product not found"],
            [
                "archive 500 (malformed id)",
                0,
                archiveRoute,
                500,
                castError500,
                castError500.error.message,
            ],
            ["archive 500", 0, archiveRoute, 500, serverError, "Internal Server Error"],
            [
                "activate 404 { message }",
                2,
                activateRoute,
                404,
                activateNotFound404,
                "Product not found",
            ],
        ])(
            "%s shows the server text and leaves the row alone",
            async (_n, i, route, status, data, text) => {
                serveToggle({ [route]: { status, data } });
                const { wrapper, router } = await ready();
                const before = [
                    chipOf(wrapper, i),
                    switchOf(wrapper, i).attributes("aria-checked"),
                ];
                await click(wrapper, i);
                expect(wrapper.find(".cm-error[role=alert]").text()).toBe(text);
                expect([
                    chipOf(wrapper, i),
                    switchOf(wrapper, i).attributes("aria-checked"),
                ]).toEqual(before);
                expect(wrapper.find("[role=status]").exists()).toBe(false);
                expect(router.currentRoute.value.name).toBe("Admin");
            },
        );

        it("a 403 sends the user to Home", async () => {
            serveToggle({ [archiveRoute]: { status: 403, data: forbidden403 } });
            const { wrapper, router } = await ready();
            await click(wrapper, 0);
            expect(router.currentRoute.value.name).toBe("Home");
            expect(wrapper.find("[role=alert]").exists()).toBe(false);
        });

        it("a second click while the request is pending sends one request", async () => {
            const calls = [];
            const inner = fakeAdapter(
                { "GET /products/all": { status: 200, data: allProducts } },
                calls,
            );
            api.defaults.adapter = (config) => {
                if (config.method === "patch") {
                    calls.push(`PATCH ${config.url}`);
                    return new Promise(() => {});
                }
                return inner(config);
            };
            const { wrapper } = await ready();
            await switchOf(wrapper, 0).trigger("click");
            await confirmButton(wrapper).trigger("click");
            expect(switchOf(wrapper, 0).attributes("aria-disabled")).toBe("true");
            expect(confirmButton(wrapper).attributes("disabled")).toBeDefined();
            await confirmButton(wrapper).trigger("click");
            await switchOf(wrapper, 0).trigger("click");
            await switchOf(wrapper, 0).trigger("click");
            expect(calls.filter((c) => c.startsWith("PATCH"))).toEqual([
                `PATCH /products/${active._id}/archive`,
            ]);
        });

        it("the hidden banner shows on deactivate only and clears on the next action", async () => {
            serveToggle({
                [archiveRoute]: { status: 200, data: archived200 },
                [`PATCH /products/${active._id}/activate`]: { status: 200, data: activated200 },
            });
            const { wrapper } = await ready();
            expect(wrapper.find("[role=status]").exists()).toBe(false);
            await click(wrapper, 0);
            expect(wrapper.find("[role=status]").text()).toBe(
                `${active.name} is hidden from the shop. Turn it back on any time.`,
            );
            await click(wrapper, 0);
            expect(wrapper.find("[role=status]").exists()).toBe(false);
            await click(wrapper, 0);
            expect(wrapper.find("[role=status]").exists()).toBe(true);
            await wrapper.find(".btn-primary").trigger("click");
            expect(wrapper.find("[role=status]").exists()).toBe(false);
        });
    });
    describe("turn off asks for the reason (ECA-34)", () => {
        const active = allProducts[0];
        const archiveRoute = `PATCH /products/${active._id}/archive`;

        function serveArchive(status = 200, data = archived200) {
            const sent = [];
            const calls = [];
            const inner = fakeAdapter(
                {
                    "GET /products/all": { status: 200, data: allProducts },
                    [archiveRoute]: { status, data },
                },
                calls,
            );
            api.defaults.adapter = (config) => {
                if (config.method === "patch") {
                    sent.push(config.data === undefined ? undefined : JSON.parse(config.data));
                }
                return inner(config);
            };
            return { sent, calls };
        }
        const ready = async () => {
            const mounted = await mountAdmin();
            await flushPromises();
            return mounted;
        };
        const firstSwitch = (wrapper) => wrapper.findAll("[role=switch]")[0];
        const dialog = (wrapper) => wrapper.find(".cm-confirm[role=dialog]");

        it("opens a dialog named for the product, with Out of stock chosen, and sends nothing yet", async () => {
            const { sent } = serveArchive();
            const { wrapper } = await ready();
            await firstSwitch(wrapper).trigger("click");
            await flushPromises();
            expect(dialog(wrapper).find("h2").text()).toBe(`Turn off ${active.name}?`);
            const radios = dialog(wrapper).findAll("input[type=radio]");
            expect(radios.map((r) => r.element.checked)).toEqual([true, false]);
            expect(
                dialog(wrapper)
                    .findAll("label")
                    .map((l) => l.text()),
            ).toEqual(["Out of stock", "Discontinued"]);
            expect(
                dialog(wrapper)
                    .findAll("button")
                    .map((b) => b.text()),
            ).toEqual(["Cancel", "Turn off"]);
            expect(sent).toEqual([]);
            expect(firstSwitch(wrapper).attributes("aria-checked")).toBe("true");
        });

        it.each([
            ["the default", null, "out_of_stock"],
            ["Discontinued", 1, "discontinued"],
        ])("TURN OFF with %s sends { reason: %s }", async (_label, pick, reason) => {
            const { sent } = serveArchive();
            const { wrapper } = await ready();
            firstSwitch(wrapper).element.focus();
            await firstSwitch(wrapper).trigger("click");
            await flushPromises();
            if (pick !== null) await dialog(wrapper).findAll("input")[pick].setValue(true);
            await dialog(wrapper).find(".btn-primary").trigger("click");
            await flushPromises();
            expect(sent).toEqual([{ reason }]);
            expect(dialog(wrapper).exists()).toBe(false);
            expect(firstSwitch(wrapper).attributes("aria-checked")).toBe("false");
            expect(document.activeElement).toBe(firstSwitch(wrapper).element);
        });

        it("starts on Out of stock again after a cancelled Discontinued", async () => {
            serveArchive();
            const { wrapper } = await ready();
            await firstSwitch(wrapper).trigger("click");
            await flushPromises();
            await dialog(wrapper).findAll("input")[1].setValue(true);
            await dialog(wrapper).find(".btn-secondary").trigger("click");
            await flushPromises();
            await firstSwitch(wrapper).trigger("click");
            await flushPromises();
            expect(
                dialog(wrapper)
                    .findAll("input")
                    .map((r) => r.element.checked),
            ).toEqual([true, false]);
        });

        it("CANCEL and Esc close it, leave the row on and send nothing; focus returns to the switch", async () => {
            const { sent } = serveArchive();
            const { wrapper } = await ready();
            for (const close of [
                () => dialog(wrapper).find(".btn-secondary").trigger("click"),
                () => dialog(wrapper).trigger("keydown", { key: "Escape" }),
            ]) {
                firstSwitch(wrapper).element.focus();
                await firstSwitch(wrapper).trigger("click");
                await flushPromises();
                expect(dialog(wrapper).exists()).toBe(true);
                await close();
                await flushPromises();
                expect(dialog(wrapper).exists()).toBe(false);
                expect(firstSwitch(wrapper).attributes("aria-checked")).toBe("true");
                expect(wrapper.findAll(".cm-chip")[0].text()).toBe("Active");
                expect(document.activeElement).toBe(firstSwitch(wrapper).element);
            }
            expect(sent).toEqual([]);
        });

        it("turning a product on never opens the dialog", async () => {
            const calls = [];
            api.defaults.adapter = fakeAdapter(
                {
                    "GET /products/all": { status: 200, data: allProducts },
                    [`PATCH /products/${allProducts[2]._id}/activate`]: {
                        status: 200,
                        data: activated200,
                    },
                },
                calls,
            );
            const { wrapper } = await ready();
            await wrapper.findAll("[role=switch]")[2].trigger("click");
            await flushPromises();
            expect(dialog(wrapper).exists()).toBe(false);
            expect(calls.at(-1)).toBe(`PATCH /products/${allProducts[2]._id}/activate`);
        });

        it("a 400 for the reason shows the server text and closes the dialog", async () => {
            serveArchive(400, { error: "Invalid reason" });
            const { wrapper } = await ready();
            await firstSwitch(wrapper).trigger("click");
            await flushPromises();
            await dialog(wrapper).find(".btn-primary").trigger("click");
            await flushPromises();
            expect(wrapper.find(".cm-error[role=alert]").text()).toBe("Invalid reason");
            expect(dialog(wrapper).exists()).toBe(false);
            expect(firstSwitch(wrapper).attributes("aria-checked")).toBe("true");
        });
    });
});
