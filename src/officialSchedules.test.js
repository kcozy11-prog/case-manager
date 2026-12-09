import test from "node:test";
import assert from "node:assert/strict";
import { syncEventsWithCases, mergeCalendarEventIntoCase } from "./calendarSync.js";
import {
  inferOfficialCategory,
  isNonHearingEventType,
  isOfficialScheduleSummary,
  officialFromEvent,
  officialPatch,
  officialsForDate,
} from "./officialSchedules.js";
import { buildMonthCalendar, buildMonthScheduleCsv } from "./calendarExport.js";

const lbox = (over) => ({ _src: "LBOX", start: { dateTime: "2026-12-10T14:00:00+09:00" }, ...over });

test("회의/공적 일정 키워드 판별과 법원 기일 보호", () => {
  assert.equal(inferOfficialCategory("법무법인 이신 주간 파트너 회의"), "회의");
  assert.equal(inferOfficialCategory("한남더힐 입대의 정기총회"), "회의");
  assert.equal(inferOfficialCategory("대한변협 부동산 세미나"), "공적 일정");
  assert.equal(inferOfficialCategory("현장방문 출장"), "공적 일정");
  assert.equal(isOfficialScheduleSummary("법무법인 이신 회의"), true);
  assert.equal(isOfficialScheduleSummary("대한변협 세미나"), true);
  // 법원명이나 변론/조정 등 기일 낱말이 있으면 공적 일정으로 오분류하지 않는다
  assert.equal(isOfficialScheduleSummary("박제군, 변론, 수원지방법원 안양지원 회의실 11:20"), false);
  // 식사/단순 약속은 자동 분류하지 않고 수동 확인에 남긴다
  assert.equal(isOfficialScheduleSummary("김영희 식사"), false);
});

test("LBOX 동기화: 법원 기일, 회의/공적 일정, 상담, 수동 확인을 정확히 분리한다", () => {
  const cases = [
    { id: "c1", title: "손해배상", caseNumber: "2026가합12345", status: "진행중", hearings: [], memos: [], timeline: [] },
  ];
  const events = [
    lbox({ id: "ev-hearing", summary: "홍길동, 변론, 서울중앙지방법원 2026가합12345 동관 101호 10:00" }),
    lbox({ id: "ev-meeting", summary: "법무법인 이신 파트너 회의", location: "대회의실" }),
    lbox({ id: "ev-seminar", summary: "서울지방변호사회 세미나" }),
    lbox({ id: "ev-consult", summary: "이서연 이혼 상담" }),
    lbox({ id: "ev-other", summary: "김대표 점심 약속" }),
  ];

  const r = syncEventsWithCases(events, cases, { today: "2026-12-05" });
  assert.equal(r.newHearingCount, 1);
  assert.deepEqual(r.officialEvents.map((x) => [x.id, x.category]), [
    ["ev-meeting", "회의"],
    ["ev-seminar", "공적 일정"],
  ]);
  assert.deepEqual(r.consultEvents.map((x) => x.id), ["ev-consult"]);
  assert.deepEqual(r.unmatchedEvents.map((x) => x.id), ["ev-other"]);

  // 수동으로 '공적 일정'으로 지정한 일정(officialEventIds)은 다음 동기화부터 자동 분리된다
  const r2 = syncEventsWithCases([events[4]], cases, { today: "2026-12-05", officialEventIds: new Set(["ev-other"]) });
  assert.deepEqual(r2.officialEvents.map((x) => x.id), ["ev-other"]);
  assert.equal(r2.unmatchedEvents.length, 0);
});

test("사건에 수동 연결된 LBOX 회의 일정은 scheduleKind=official과 유형 '회의'로 구분된다", () => {
  const base = { id: "c1", title: "한남더힐 사건", hearings: [], memos: [], timeline: [] };
  const ev = lbox({ id: "ev-m", summary: "한남더힐 입대의 회의", location: "관리사무소" });
  const r = mergeCalendarEventIntoCase(base, ev, { today: "2026-12-05", makeId: () => 1 });
  assert.equal(r.added, true);
  assert.equal(r.caseObj.hearings[0].type, "회의");
  assert.equal(r.caseObj.hearings[0].scheduleKind, "official");
});

test("officialPatch는 기존 메모와 사용자가 바꾼 분류를 보존한다", () => {
  const existing = {
    a: { id: "a", summary: "주간 회의", date: "2026-12-10", time: "14:00", location: "", category: "공적 일정", memo: "안건 정리", start: { dateTime: "2026-12-10T14:00:00+09:00" } },
  };
  const incoming = [officialFromEvent(lbox({ id: "a", summary: "주간 회의", start: { dateTime: "2026-12-10T15:00:00+09:00" } }))];
  const patch = officialPatch(existing, incoming, { now: "2026-12-05T00:00:00Z" });
  assert.equal(patch.a.time, "15:00");
  assert.equal("memo" in patch.a, false);
  assert.equal("category" in patch.a, false);
  assert.equal(officialsForDate(existing, "2026-12-10").length, 1);
});

test("월간 캘린더와 CSV에서 기일, 회의/공적 일정, 상담이 별도 구분으로 표시된다", () => {
  const cases = [
    {
      id: "c1", title: "손해배상", client: "홍길동", status: "진행중",
      hearings: [{ id: 1, date: "2026-12-10", time: "10:00", type: "변론기일", result: "101호" }],
      memos: [],
    },
  ];
  const officials = {
    o1: { id: "o1", summary: "파트너 회의", date: "2026-12-10", time: "14:00", location: "회의실", category: "회의" },
  };
  const consults = {
    k1: { id: "k1", summary: "박영수 상담", date: "2026-12-10", time: "16:00", location: "사무실" },
  };

  const cal = buildMonthCalendar(2026, 12, cases, "2026-12-05", { officialSchedules: officials, consultations: consults });
  const dec10 = cal.cells.find((c) => c.dateStr === "2026-12-10");
  assert.deepEqual(dec10.events.map((e) => e.kind), ["hearing", "official", "consult"]);

  const csv = buildMonthScheduleCsv(2026, 12, cases, "2026-12-05", { officialSchedules: officials, consultations: consults });
  assert.match(csv, /기일/);
  assert.match(csv, /회의/);
  assert.match(csv, /상담/);
});

test("피의자신문과 고소인신문은 기일로 보호되고 회의는 사건 내 회의 일정으로 구분된다", () => {
  assert.equal(isOfficialScheduleSummary("홍길동 피의자신문 협의"), false);
  assert.equal(isOfficialScheduleSummary("김철수 고소인신문 면담"), false);
  assert.equal(isNonHearingEventType({ type: "피의자신문" }), false);
  assert.equal(isNonHearingEventType({ type: "고소인신문" }), false);
  assert.equal(isNonHearingEventType({ type: "회의" }), true);

  const base = { id: "c1", title: "사기 고소", hearings: [], memos: [], timeline: [] };
  const r1 = mergeCalendarEventIntoCase(base, lbox({ id: "ev-p", summary: "홍길동 피의자신문" }), { today: "2026-12-10", makeId: () => 1 });
  assert.equal(r1.caseObj.hearings[0].type, "피의자신문");
  assert.equal(r1.caseObj.hearings[0].scheduleKind, undefined);

  const r2 = mergeCalendarEventIntoCase(base, lbox({ id: "ev-c", summary: "김철수 고소인신문" }), { today: "2026-12-10", makeId: () => 2 });
  assert.equal(r2.caseObj.hearings[0].type, "고소인신문");
  assert.equal(r2.caseObj.hearings[0].scheduleKind, undefined);
});
