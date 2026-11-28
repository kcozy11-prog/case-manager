import test from "node:test";
import assert from "node:assert/strict";
import { buildBridgeSnapshot } from "./localBridge.js";

test("buildBridgeSnapshot collects bindings, schedules, todos, and briefs cleanly", () => {
  const cases = [
    {
      id: "c100",
      title: "가나다 물품대금",
      caseNumber: "2026가단10000",
      client: "가나다",
      opponent: "마바사",
      court: "서울중앙지방법원",
      status: "진행중",
      hearings: [{ id: 1, date: "2026-11-30", time: "10:00", type: "변론기일" }],
      memos: [{ id: 2, category: "불변기간", title: "보정기한", date: "2026-11-29", checked: false }],
      todos: [{ id: 3, text: "가나다 준비서면 작성", dueDate: "2026-11-28", priority: "높음", done: false }],
      briefs: [{ id: 4, title: "답변서", status: "pending", preparedDate: "2026-11-27" }],
    },
  ];
  const standalone = [{ id: 50, text: "등기부 발급", dueDate: "2026-11-28", priority: "보통", done: false }];
  const journal = [{ id: "journal:today:j1", text: "의뢰인 통화", journalList: "today", done: false, cmCaseId: "c100", cmCaseTitle: "가나다 물품대금" }];

  const snap = buildBridgeSnapshot({ cases, standaloneTodos: standalone, journalTasks: journal, today: "2026-11-28" });
  assert.equal(snap.format, "cm-bridge-snapshot-v1");
  assert.equal(snap.cases.length, 1);
  assert.equal(snap.cases[0].cmCaseId, "c100");
  assert.equal(snap.sticky.urgentSchedules.length, 2);
  assert.equal(snap.sticky.urgentSchedules[0].kind, "deadline");
  assert.equal(snap.sticky.todos.length, 3);
  assert.equal(snap.sticky.todos.some((t) => t.actionType === "toggleJournalTodo" && t.rawId === "j1"), true);
  assert.equal(snap.sticky.pendingBriefs.length, 1);
});
