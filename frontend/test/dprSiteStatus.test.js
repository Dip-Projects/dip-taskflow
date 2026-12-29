import assert from "node:assert/strict";
import test from "node:test";
import { buildSiteDprRows } from "../src/pages/mdo/dprSiteStatus.js";

const dateKey = (value) => String(value || "").slice(0, 10);

test("site-wise statuses count submissions without exposing or filtering the submitter", () => {
  const rows = buildSiteDprRows(
    ["Site A"],
    ["2026-12-28"],
    [
      { site: "site a", engineer: "Another team", report_type: "morning", date: "2026-12-28" },
      { site: "SITE A", engineer: "Different person", report_type: "evening", date: "2026-12-28" },
    ],
    dateKey,
  );

  assert.equal(rows.length, 1);
  assert.equal("engineer" in rows[0], false);
  assert.deepEqual(rows[0].days, [{ morning: "DONE", evening: "DONE" }]);
});

test("sites without a submission remain visible as pending", () => {
  const rows = buildSiteDprRows(
    ["Site A", "Site B"],
    ["2026-12-28"],
    [{ site: "Site A", report_type: "morning", date: "2026-12-28" }],
    dateKey,
  );

  assert.deepEqual(rows[1], {
    srNo: 2,
    site: "Site B",
    days: [{ morning: "PEND", evening: "PEND" }],
  });
});

test("submissions outside the selected site and date range do not count", () => {
  const rows = buildSiteDprRows(
    ["Site A"],
    ["2026-12-28"],
    [
      { site: "Site A", report_type: "morning", date: "2026-12-27" },
      { site: "Site B", report_type: "evening", date: "2026-12-28" },
    ],
    dateKey,
  );

  assert.deepEqual(rows[0].days, [{ morning: "PEND", evening: "PEND" }]);
});
