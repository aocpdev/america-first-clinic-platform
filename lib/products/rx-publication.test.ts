import test from "node:test";
import assert from "node:assert/strict";
import { canPublishRx } from "./rx-publication";
import { rxCategoryWithProducts } from "./rx-telehealth";

test("only active admins of the configured RX company manage publication", () => {
  const user = { role: "COMPANY_ADMIN" as const, status: "ACTIVE", isActive: true,
    companyId: "a", company: { id: "a", slug: "rx-company" } };
  assert.ok(canPublishRx(user, "rx-company"));
  for (const role of ["PARTNER", "MANAGER", "GROUP_LEADER", "CONSULTANT", "CUSTOMER"] as const)
    assert.equal(canPublishRx({ ...user, role }, "rx-company"), false);
  assert.equal(canPublishRx(user, "other-company"), false);
  assert.equal(canPublishRx(user, ""), false);
  assert.equal(canPublishRx({ ...user, status: "PENDING" }, "rx-company"), false);
  assert.equal(canPublishRx({ ...user, isActive: false }, "rx-company"), false);
  assert.equal(canPublishRx({ ...user, companyId: "b" }, "rx-company"), false);
});

test("RX menus require an active published product belonging to the same company", () => {
  assert.deepEqual(rxCategoryWithProducts("a").products.some, { companyId: "a", active: true, rxVisible: true });
});
