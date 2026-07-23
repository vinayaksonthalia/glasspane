import { describe, expect, it } from "vitest";
import { templateRoute } from "../src/route";

describe("route templating (NFR-4)", () => {
  it("collapses numeric segments", () => {
    expect(templateRoute("/order/123")).toBe("/order/:id");
    expect(templateRoute("/a/1/b/2")).toBe("/a/:id/b/:id");
  });

  it("collapses uuids and hex hashes", () => {
    expect(templateRoute("/user/9f8b7c6d-1a2b-4c3d-8e9f-001122334455")).toBe("/user/:uuid");
    expect(templateRoute("/build/deadbeefcafe1234")).toBe("/build/:hash");
  });

  it("collapses id-ish alphanumeric segments", () => {
    expect(templateRoute("/tx/TX93k2df01")).toBe("/tx/:id");
  });

  it("keeps normal segments and strips query/hash", () => {
    expect(templateRoute("/products/list?page=2#top")).toBe("/products/list");
    expect(templateRoute("/")).toBe("/");
  });

  it("applies custom patterns first", () => {
    expect(templateRoute("/docs/getting-started", [[/^\/docs\/.+$/, "/docs/:slug"]])).toBe("/docs/:slug");
  });
});
