import test from "node:test";
import assert from "node:assert/strict";
import {
  DEADLINE_RULES,
  calculateStatutoryDeadline,
  getKoreanHolidayName,
  isKoreanNonBusinessDay,
  defaultAppealRuleForCase,
  isDeadlineUnconfirmed,
} from "./deadlineRules.js";

test("DEADLINE_RULES covers 25 statutory rules across civil, family, admin, criminal, rehab", () => {
  assert.ok(DEADLINE_RULES.length >= 25);
  const categories = new Set(DEADLINE_RULES.map((r) => r.category));
  for (const cat of ["민사", "가사", "행정", "형사", "강제집행", "회생/파산"]) {
    assert.ok(categories.has(cat), `missing category ${cat}`);
  }
});

test("민사 항소장 제출: 초일 불산입 2주 계산 및 근거 조문", () => {
  const r = calculateStatutoryDeadline({ ruleId: "civil_appeal", baseDate: "2026-10-16", zeroHour: false });
  assert.equal(r.dueDate, "2026-10-30");
  assert.equal(r.extendedFrom, "");
  assert.match(r.formula, /초일 불산입/);
  assert.match(r.formula, /민사소송법 제396조/);
});

test("0시 도달(전자송달 간주)은 초일 산입하여 하루 앞당긴다", () => {
  const r = calculateStatutoryDeadline({ ruleId: "civil_appeal", baseDate: "2026-10-23", zeroHour: true });
  // 10/23부터 1일차 -> 14일차는 11/05 (목요일)
  assert.equal(r.dueDate, "2026-11-05");
  assert.equal(r.includeStart, true);
  assert.match(r.formula, /0시 도달 초일 산입/);
});

test("말일이 토요일, 일요일, 대체공휴일이면 다음 영업일로 연장한다", () => {
  // 2026-10-03은 토요일(개천절), 2026-10-04 일요일, 2026-10-05 대체공휴일(개천절) -> 2026-10-06(화)로 연장
  const r = calculateStatutoryDeadline({ ruleId: "civil_appeal", baseDate: "2026-09-19", zeroHour: false });
  assert.equal(r.rawDueDate, "2026-10-03");
  assert.equal(r.dueDate, "2026-10-06");
  assert.equal(r.extendedFrom, "2026-10-03");
  assert.match(r.formula, /연장/);
  assert.equal(getKoreanHolidayName("2026-10-05"), "대체공휴일(개천절)");
  assert.equal(isKoreanNonBusinessDay("2026-10-05"), true);
  assert.equal(isKoreanNonBusinessDay("2026-10-06"), false);
});

test("형사 구속기간은 초일 산입하고 말일이 휴일이어도 연장하지 않는다", () => {
  // 2026-09-25(금) + 10일 초일 산입 -> 2026-10-04(일요일) 그대로 만료
  const r = calculateStatutoryDeadline({ ruleId: "criminal_detention_invest", baseDate: "2026-09-25" });
  assert.equal(r.dueDate, "2026-10-04");
  assert.equal(r.extendedFrom, "");
  assert.match(r.formula, /초일 산입, 휴일 연장 없음/);

  // 법원 2개월 구속기간: 2026-01-15 -> 2026-03-14 (초일 산입)
  const r2 = calculateStatutoryDeadline({ ruleId: "criminal_detention_court", baseDate: "2026-01-15" });
  assert.equal(r2.dueDate, "2026-03-14");
});

test("형사 즉시항고는 개정 형사소송법 제405조 기준 7일이다", () => {
  const r = calculateStatutoryDeadline({ ruleId: "criminal_immediate_appeal", baseDate: "2026-11-02" });
  assert.equal(r.dueDate, "2026-11-09");
  assert.match(r.basis, /제405조/);
});

test("사건 유형별 기본 상소 규칙과 미확인 판별", () => {
  assert.equal(defaultAppealRuleForCase({ type: "형사(재판)" }), "criminal_appeal");
  assert.equal(defaultAppealRuleForCase({ type: "가사" }), "family_appeal");
  assert.equal(defaultAppealRuleForCase({ type: "행정" }), "admin_appeal");
  assert.equal(defaultAppealRuleForCase({ type: "민사" }), "civil_appeal");

  // 기존 수동 입력(confirmed 미지정)은 확인 완료로 호환 처리
  assert.equal(isDeadlineUnconfirmed({ category: "불변기간", checked: false }), false);
  assert.equal(isDeadlineUnconfirmed({ category: "불변기간", checked: false, confirmed: false }), true);
  assert.equal(isDeadlineUnconfirmed({ category: "불변기간", checked: false, confirmed: true }), false);
  assert.equal(isDeadlineUnconfirmed({ category: "불변기간", checked: true, confirmed: false }), false);
});
