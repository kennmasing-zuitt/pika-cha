import { describe, expect, it } from "vitest";
import { featuredProducts } from "../mocks/products.js";
import { pickFeatured } from "./featured.js";

const names = (list) => list.map((p) => p.name);

describe("pickFeatured", () => {
    it("takes the 3 newest by createdOn, newest first", () => {
        expect(names(pickFeatured(featuredProducts))).toEqual(["Newest", "Second", "Third"]);
    });

    it("skips inactive products even when they are the newest", () => {
        const list = [
            { name: "Off", isActive: false, createdOn: "2027-01-01T00:00:00.000Z" },
            ...featuredProducts,
        ];
        expect(names(pickFeatured(list))).toEqual(["Newest", "Second", "Third"]);
    });

    it("returns fewer than 3 when fewer are active, and [] for none", () => {
        expect(pickFeatured(featuredProducts.slice(0, 2))).toHaveLength(2);
        expect(pickFeatured([])).toEqual([]);
        expect(pickFeatured(undefined)).toEqual([]);
    });

    it("sorts a missing or invalid date last and keeps the server order on ties", () => {
        const list = [
            { name: "No date", isActive: true },
            { name: "Bad date", isActive: true, createdOn: "not a date" },
            { name: "A", isActive: true, createdOn: "2026-12-01T00:00:00.000Z" },
            { name: "B", isActive: true, createdOn: "2026-12-01T00:00:00.000Z" },
        ];
        expect(names(pickFeatured(list))).toEqual(["A", "B", "No date"]);
    });

    it("does not change the list it is given", () => {
        const copy = [...featuredProducts];
        pickFeatured(copy);
        expect(copy).toEqual(featuredProducts);
    });
});
