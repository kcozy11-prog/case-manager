import test from "node:test";
import assert from "node:assert/strict";
import { buildAllBindingsExport, CM_BINDINGS_LIST_FORMAT } from "./claudeInbox.js";

test("buildAllBindingsExport exports cm-bindings-v1 cleanly", () => {
  const raw = buildAllBindingsExport(
    [
      { id: "c1", caseNumber: "2026가단10000", title: "가나다 물품대금", client: "가나다", opponent: "마바사", court: "서울중앙지방법원", status: "진행중" },
      { id: "c2", caseNumber: "—", title: "자문 건", client: "주식회사 예시", opponent: "", court: "—", status: "종결" },
    ],
    "2026-11-28T12:00:00Z",
  );
  const parsed = JSON.parse(raw);
  assert.equal(parsed.format, CM_BINDINGS_LIST_FORMAT);
  assert.equal(parsed.cases.length, 2);
  assert.equal(parsed.cases[0].cmCaseId, "c1");
  assert.equal(parsed.cases[1].caseNumber, "");
  assert.equal(parsed.cases[1].court, "");
});
