import test from "node:test";
import assert from "node:assert/strict";
import { buildBridgeSnapshot, matchCaseForQuickTodo } from "./localBridge.js";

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

test("matchCaseForQuickTodo matches unique client or caseNumber and avoids ambiguous guesses", () => {
  const cases = [
    { id: "c1", title: "가나다 물품대금", client: "가나다", opponent: "마바사", caseNumber: "2026가단10000", status: "진행중" },
    { id: "c2", title: "홍길동 대여금", client: "홍길동", opponent: "이몽룡", caseNumber: "2026가합20001", status: "진행중" },
    { id: "c3", title: "홍길동 손해배상", client: "홍길동", opponent: "성춘향", caseNumber: "2026가합20002", status: "진행중" },
  ];
  assert.equal(matchCaseForQuickTodo("가나다 가처분신청서", cases)?.id, "c1");
  assert.equal(matchCaseForQuickTodo("2026가합20002 준비서면", cases)?.id, "c3");
  // 홍길동 사건이 2건이라 모호하면 null 반환(업무일지로 보냄)
  assert.equal(matchCaseForQuickTodo("홍길동 준비서면 작성", cases), null);
  // 일반 법률 용어만 있으면 매칭하지 않음
  assert.equal(matchCaseForQuickTodo("가처분신청서 검토", cases), null);
});
