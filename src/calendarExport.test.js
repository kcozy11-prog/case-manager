import test from "node:test";
import assert from "node:assert/strict";
import { buildMonthCalendar, buildMonthScheduleCsv, buildCasesTableCsv, buildMonthReportHtml } from "./calendarExport.js";

const SAMPLE = [
  {
    id: "c1", title: "손해배상", type: "민사", status: "진행중", starred: true,
    client: "홍길동", opponent: "한빛건설", court: "서울중앙지방법원", caseNumber: "2026가합12345",
    hearings: [{ id: 1, date: "2026-11-25", time: "14:00", type: "변론기일", result: "서관 101호" }],
    memos: [{ id: 2, category: "불변기간", title: "민사 항소장 제출", date: "2026-11-03", checked: false, confirmed: false }],
    retainer: { amount: 5500000, paidAmount: 2000000 },
  },
];

test("월간 캘린더 그리드 및 기일/불변기간 배치", () => {
  const cal = buildMonthCalendar(2026, 11, SAMPLE, "2026-11-13");
  assert.ok(cal.cells.length === 35 || cal.cells.length === 42);
  assert.equal(cal.monthEvents.length, 2);
  const nov3 = cal.cells.find((c) => c.dateStr === "2026-11-03");
  const nov25 = cal.cells.find((c) => c.dateStr === "2026-11-25");
  assert.equal(nov3.events[0].kind, "deadline");
  assert.equal(nov3.events[0].unconfirmed, true);
  assert.equal(nov25.events[0].kind, "hearing");
  assert.equal(nov25.events[0].display, "14:00 홍길동");
});

test("엑셀 CSV와 월간 리포트 HTML 출력", () => {
  const csv = buildMonthScheduleCsv(2026, 11, SAMPLE, "2026-11-13");
  assert.ok(csv.startsWith("\uFEFF"));
  assert.match(csv, /불변기간/);
  assert.match(csv, /홍길동/);

  const casesCsv = buildCasesTableCsv(SAMPLE);
  assert.match(casesCsv, /★,민사,법원,진행중/);
  assert.match(casesCsv, /3500000/);

  const html = buildMonthReportHtml(2026, 11, SAMPLE, "2026-11-13");
  assert.match(html, /2026년 11월 기일, 불변기간, 공적 일정표/);
  assert.equal(html.includes("·"), false);
});
