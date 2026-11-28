import test from "node:test";
import assert from "node:assert/strict";
import { yesterdayStr, diffDaysStr, buildUnifiedBriefing } from "./briefing.js";

test("yesterdayStr handles month and year boundaries accurately", () => {
  assert.equal(yesterdayStr("2026-03-01"), "2026-02-28");
  assert.equal(yesterdayStr("2026-01-01"), "2025-12-31");
  assert.equal(yesterdayStr("2024-03-01"), "2024-02-29");
  assert.equal(yesterdayStr("invalid"), "");
});

test("diffDaysStr calculates exact day offset", () => {
  assert.equal(diffDaysStr("2026-11-28", "2026-11-28"), 0);
  assert.equal(diffDaysStr("2026-11-29", "2026-11-28"), 1);
  assert.equal(diffDaysStr("2026-11-26", "2026-11-28"), -2);
});

test("buildUnifiedBriefing orders overdue, today, tomorrow, briefs, and 7-day items", () => {
  const cases = [
    {
      id: "c1",
      title: "가나다 물품대금",
      status: "진행중",
      hearings: [
        { id: 1, date: "2026-11-28", time: "14:00", type: "변론기일" },
        { id: 2, date: "2026-12-20", time: "10:00", type: "선고기일" },
      ],
      memos: [
        { id: 10, category: "불변기간", title: "항소기간 만료", date: "2026-11-27", checked: false },
        { id: 11, category: "불변기간", title: "완료된 기한", date: "2026-11-28", checked: true },
      ],
      todos: [
        { id: 20, text: "준비서면 작성", dueDate: "2026-11-29", priority: "보통", done: false },
        { id: 21, text: "여유 할 일", dueDate: "2026-12-25", priority: "보통", done: false },
      ],
      briefs: [
        { id: 30, title: "답변서", status: "pending", preparedDate: "2026-11-27" },
      ],
    },
  ];
  const res = buildUnifiedBriefing(cases, [], [], "2026-11-28");
  assert.equal(res.count, 4);
  assert.deepEqual(
    res.items.map((x) => `${x.kind}:${x.title}`),
    [
      "deadline:항소기간 만료",
      "hearing:변론기일 (14:00)",
      "todo:준비서면 작성",
      "brief:답변서",
    ],
  );
});
