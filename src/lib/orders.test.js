import { describe, expect, it } from "vitest";
import { allOrders200 } from "../mocks/orders.js";
import { activeProducts } from "../mocks/products.js";
import { groupOrdersByUser } from "./orders.js";

const byId = new Map(activeProducts.map((p) => [p._id, p]));

describe("groupOrdersByUser", () => {
    const groups = groupOrdersByUser(allOrders200.orders, byId);

    it("makes one group per e-mail, the newest order's owner first", () => {
        expect(groups.map((g) => g.email)).toEqual(["alex@example.com", "ada@example.com", null]);
    });

    it("carries the full name from the order's user", () => {
        expect(groups.map((g) => g.name)).toEqual(["Alex Rivera", "Ada Lovelace", ""]);
    });

    it("sorts a group's orders newest first", () => {
        const ada = groups[1];
        expect(ada.orders.map((o) => o.id)).toEqual([
            "6650a1b2c3d4e5f607182a01",
            "6650a1b2c3d4e5f607182a03",
        ]);
    });

    it("maps items to names, quantities and the server's amounts", () => {
        const [first] = groups[1].orders;
        expect(first.items).toEqual([
            {
                productId: activeProducts[0]._id,
                name: "Ceremonial Uji 30g",
                quantity: 2,
                subtotal: 3600,
            },
            {
                productId: activeProducts[1]._id,
                name: "Premium Kyoto 100g",
                quantity: 1,
                subtotal: 1200,
            },
        ]);
        expect(first.totalPrice).toBe(4800);
    });

    it("groups an order whose user is gone under email null", () => {
        expect(groups[2].orders).toHaveLength(1);
        expect(groups[2].orders[0].totalPrice).toBe(1800);
    });

    it("gives a product missing from the list name null", () => {
        const only = groupOrdersByUser(allOrders200.orders.slice(0, 1), new Map());
        expect(only[0].orders[0].items.map((i) => i.name)).toEqual([null, null]);
    });

    it("does not change its input and copes with no orders", () => {
        const copy = JSON.stringify(allOrders200);
        groupOrdersByUser(allOrders200.orders, byId);
        expect(JSON.stringify(allOrders200)).toBe(copy);
        expect(groupOrdersByUser([], byId)).toEqual([]);
        expect(groupOrdersByUser(undefined, byId)).toEqual([]);
    });
});
