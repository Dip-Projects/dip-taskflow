import test from "node:test";
import assert from "node:assert/strict";
import { isSiteDashboardHead } from "./api.js";

test("Head Dashboard is visible only to a site head", () => {
  assert.equal(isSiteDashboardHead({ role: "Site Head" }), true);
  assert.equal(isSiteDashboardHead({ designation: "Project Head" }), true);
  assert.equal(isSiteDashboardHead({ role: "Head" }), true);
  assert.equal(isSiteDashboardHead({ is_head: true }), true);

  assert.equal(isSiteDashboardHead({ role: "Site Incharge" }), false);
  assert.equal(isSiteDashboardHead({ role: "Site Incharge", is_head: true }), false);
  assert.equal(isSiteDashboardHead({ role: "Site Coordinator" }), false);
  assert.equal(isSiteDashboardHead({ role: "Admin" }), false);
  assert.equal(isSiteDashboardHead({ role: "Site Engineer" }), false);
});
