import { describe, expect, it } from "vitest";
import { routes } from "./index.js";

describe("router", () => {
    it("renders the catch-all 404 inside the app layout", () => {
        const layout = routes.find((r) => r.path === "/");
        const names = layout.children.map((r) => r.name);
        expect(names).toContain("Error");
        expect(routes.some((r) => r.path.includes("pathMatch"))).toBe(false);
    });
});
