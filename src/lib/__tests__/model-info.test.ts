import { describe, it, expect } from "vitest";
import { activeOrNewest } from "@/lib/model-info";

// F1-23: the Dashboard shows the model the worker reports, else the newest prediction's.
describe("activeOrNewest", () => {
    it("prefers the model the worker reports", () => {
        expect(activeOrNewest("dinov3-vitl16-448x672-ts1", "dinov3-vitl16-224x336-ft1")).toBe("dinov3-vitl16-448x672-ts1");
    });
    it("falls back to the newest prediction's model when nothing was reported", () => {
        expect(activeOrNewest(null, "dinov3-vitl16-224x336-ft1")).toBe("dinov3-vitl16-224x336-ft1");
        expect(activeOrNewest(undefined, "epp26-v1")).toBe("epp26-v1");
        expect(activeOrNewest("  ", "epp26-v1")).toBe("epp26-v1");
    });
    it("is null when there is neither", () => {
        expect(activeOrNewest(null, null)).toBeNull();
    });
});
