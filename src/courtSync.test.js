import test from "node:test";
import assert from "node:assert/strict";
import { parseCourtPaste, applyCourtSyncSelection } from "./courtSync.js";

test("나의사건검색 표 붙여넣기: 신규/변경/이미 있음 구분, 기일 추출, 0시 도달 불변기간 제안", () => {
  const caseObj = {
    id: "c1",
    type: "민사",
    timeline: [
      { id: 1, date: "2026-10-16", content: "판결정본 송달 (원고)", detail: "발송" },
      { id: 2, date: "2026-10-26", content: "원고 준비서면 제출", detail: "" },
    ],
    hearings: [],
    memos: [],
  };

  const pasted = [
    "일자\t내용\t결과",
    "2026.10.16\t판결정본 송달 (원고)\t2026.10.20 송달됨",
    "2026.10.23\t피고 소송대리인 판결정본 송달\t2026.10.23 0시 도달",
    "2026.12.10\t변론기일(서관 101호 15:00)\t",
    "2026.10.26\t원고 준비서면 제출\t",
  ].join("\n");

  const parsed = parseCourtPaste(pasted, caseObj);

  // 진행내역 4건: 10/16은 결과 변경(updated), 10/26은 이미 있음(existing), 나머지 2건은 신규(new)
  assert.equal(parsed.progress.length, 4);
  const p16 = parsed.progress.find((p) => p.date === "2026-10-16");
  const p26 = parsed.progress.find((p) => p.date === "2026-10-26");
  const p23 = parsed.progress.find((p) => p.date === "2026-10-23");
  assert.equal(p16.status, "updated");
  assert.equal(p16.selected, true);
  assert.equal(p26.status, "existing");
  assert.equal(p26.selected, false);
  assert.equal(p23.status, "new");

  // 기일 1건 추출
  assert.equal(parsed.hearings.length, 1);
  assert.equal(parsed.hearings[0].date, "2026-12-10");
  assert.equal(parsed.hearings[0].time, "15:00");
  assert.equal(parsed.hearings[0].type, "변론기일");

  // 불변기간 2건 제안: 10/20 송달됨 -> 11/03 마감, 10/23 0시 도달 -> 11/05 마감
  assert.equal(parsed.deadlines.length, 2);
  const d1 = parsed.deadlines.find((d) => d.baseDate === "2026-10-20");
  const d2 = parsed.deadlines.find((d) => d.baseDate === "2026-10-23");
  assert.equal(d1.dueDate, "2026-11-03");
  assert.equal(d1.zeroHour, false);
  assert.equal(d2.dueDate, "2026-11-05");
  assert.equal(d2.zeroHour, true);

  // 반영 시 중복 없이 갱신되고 새 기한은 confirmed: false로 생성된다
  let seq = 100;
  const updated = applyCourtSyncSelection(caseObj, parsed, "2026-12-05T03:00:00Z", () => ++seq);
  assert.equal(updated.timeline.length, 4); // 기존 2 + 신규 2
  assert.equal(updated.timeline.find((t) => t.id === 1).detail, "2026.10.20 송달됨");
  assert.equal(updated.hearings.length, 1);
  assert.equal(updated.memos.length, 2);
  assert.equal(updated.memos[0].confirmed, false);
  assert.equal(updated.courtSyncedAt, "2026-12-05T03:00:00Z");
});

test("단순 발송 상태(아직 송달 전)는 불변기간을 조기 제안하지 않는다", () => {
  const parsed = parseCourtPaste("2026.11.01\t판결정본 송달\t발송", { type: "민사" });
  assert.equal(parsed.progress.length, 1);
  assert.equal(parsed.deadlines.length, 0);
});
