import test from "node:test";
import assert from "node:assert/strict";
import {
  DISMISSED_STORAGE_KEY,
  clearBatchDismissedKeys,
  dismissItemKey,
  filterReportByDismissed,
  loadDismissedKeys,
  saveDismissedKeys,
  summarizeQueuedBatch,
} from "./claudeInboxDismiss.js";

function makeStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
  };
}

test("dismissItemKey prefers itemId and falls back to index when id is missing", () => {
  assert.equal(dismissItemKey("261205-0220-test", "item-1", 0), "261205-0220-test::id::item-1");
  assert.equal(dismissItemKey("261205-0220-test", "", 2), "261205-0220-test::idx::2");
});

test("loadDismissedKeys and saveDismissedKeys round-trip safely", () => {
  const storage = makeStorage();
  assert.deepEqual([...loadDismissedKeys(storage)], []);

  saveDismissedKeys(new Set(["b1::id::i1", "b1::id::i2"]), storage);
  assert.deepEqual([...loadDismissedKeys(storage)], ["b1::id::i1", "b1::id::i2"]);

  storage.setItem(DISMISSED_STORAGE_KEY, "{broken json");
  assert.deepEqual([...loadDismissedKeys(storage)], []);
});

test("filterReportByDismissed hides deleted items, recalculates counts, and drops empty groups", () => {
  const report = {
    items: [
      { id: "i1", index: 0, status: "error" },
      { id: "i2", index: 1, status: "ok" },
      { id: "i3", index: 2, status: "warn" },
    ],
    groups: [
      { key: "g1", items: [{ id: "i1", index: 0, status: "error" }] },
      { key: "g2", items: [{ id: "i2", index: 1, status: "ok" }, { id: "i3", index: 2, status: "warn" }] },
    ],
    counts: { ok: 1, warn: 1, error: 1, applied: 0 },
  };

  const dismissed = new Set([dismissItemKey("b1", "i1", 0)]);
  const filtered = filterReportByDismissed(report, "b1", dismissed);

  assert.equal(filtered.items.length, 2);
  assert.equal(filtered.groups.length, 1);
  assert.equal(filtered.groups[0].key, "g2");
  assert.deepEqual(filtered.counts, { ok: 1, warn: 1, error: 0, applied: 0 });
  assert.equal(filtered.dismissedCount, 1);
  assert.equal(filtered.totalCount, 3);
});

test("clearBatchDismissedKeys removes only keys belonging to the target batch", () => {
  const keys = new Set(["b1::id::i1", "b1::idx::2", "b2::id::i1"]);
  const next = clearBatchDismissedKeys(keys, "b1");
  assert.deepEqual([...next], ["b2::id::i1"]);
});

test("summarizeQueuedBatch extracts batchId, short folder, and itemCount, and tolerates invalid JSON", () => {
  const ok = summarizeQueuedBatch({
    fileName: "261210-0001-demo.cm.json",
    raw: JSON.stringify({
      batchId: "261210-0001-demo",
      source: { folder: "00_수임검토/협업/가나다_사건" },
      items: [{ id: "1" }, { id: "2" }],
    }),
  });
  assert.deepEqual(ok, {
    fileName: "261210-0001-demo.cm.json",
    batchId: "261210-0001-demo",
    folder: "가나다_사건",
    itemCount: 2,
    invalid: false,
  });

  const broken = summarizeQueuedBatch({
    fileName: "broken.cm.json",
    raw: "{not json",
  });
  assert.deepEqual(broken, {
    fileName: "broken.cm.json",
    batchId: "broken",
    folder: "",
    itemCount: 0,
    invalid: true,
  });
});
