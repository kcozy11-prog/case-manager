// ─────────────────────────────────────────────────────────────────────────────
//  불변기간 및 법정기한 자동 계산 엔진 (순수 헬퍼)
//  - 민사, 가사, 행정, 형사, 회생/파산 등 25개 실무 규칙 지원
//  - 초일 불산입 원칙, 0시 도달(전자송달 간주 등) 초일 산입 예외, 형사 구속기간 예외
//  - 말일 토요일/일요일/대한민국 법정공휴일(대체공휴일 포함) 자동 연장 (민법 제161조)
//  - 모든 자동 계산 결과는 계산식과 근거 조문을 함께 제공하고, 변호사 확인 체크 전까지
//    미확인(confirmed: false) 상태로 표시해 실수를 방지한다.
// ─────────────────────────────────────────────────────────────────────────────

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// 대한민국 고정 법정공휴일 (MM-DD)
const FIXED_HOLIDAYS = {
  "01-01": "신정",
  "03-01": "삼일절",
  "05-05": "어린이날",
  "06-06": "현충일",
  "08-15": "광복절",
  "10-03": "개천절",
  "10-09": "한글날",
  "12-25": "성탄절",
};

// 음력 공휴일, 대체공휴일, 선거일 등 연도별 변동 공휴일 (2024 ~ 2029)
const VARIABLE_HOLIDAYS = {
  // 2024
  "2024-02-09": "설날 연휴",
  "2024-02-10": "설날",
  "2024-02-11": "설날 연휴",
  "2024-02-12": "대체공휴일(설날)",
  "2024-04-10": "국회의원선거일",
  "2024-05-06": "대체공휴일(어린이날)",
  "2024-05-15": "부처님오신날",
  "2024-09-16": "추석 연휴",
  "2024-09-17": "추석",
  "2024-09-18": "추석 연휴",
  "2024-10-01": "국군의 날(임시공휴일)",

  // 2025
  "2025-01-27": "임시공휴일",
  "2025-01-28": "설날 연휴",
  "2025-01-29": "설날",
  "2025-01-30": "설날 연휴",
  "2025-03-03": "대체공휴일(삼일절)",
  "2025-05-05": "어린이날/부처님오신날",
  "2025-05-06": "대체공휴일(어린이날)",
  "2025-06-03": "대통령선거일",
  "2025-10-05": "추석 연휴",
  "2025-10-06": "추석",
  "2025-10-07": "추석 연휴",
  "2025-10-08": "대체공휴일(추석)",

  // 2026
  "2026-02-16": "설날 연휴",
  "2026-02-17": "설날",
  "2026-02-18": "설날 연휴",
  "2026-03-02": "대체공휴일(삼일절)",
  "2026-05-24": "부처님오신날",
  "2026-05-25": "대체공휴일(부처님오신날)",
  "2026-06-03": "전국동시지방선거일",
  "2026-08-17": "대체공휴일(광복절)",
  "2026-09-24": "추석 연휴",
  "2026-09-25": "추석",
  "2026-09-26": "추석 연휴",
  "2026-10-05": "대체공휴일(개천절)",

  // 2027
  "2027-02-06": "설날 연휴",
  "2027-02-07": "설날",
  "2027-02-08": "설날 연휴",
  "2027-02-09": "대체공휴일(설날)",
  "2027-05-13": "부처님오신날",
  "2027-08-16": "대체공휴일(광복절)",
  "2027-09-14": "추석 연휴",
  "2027-09-15": "추석",
  "2027-09-16": "추석 연휴",
  "2027-10-04": "대체공휴일(개천절)",
  "2027-10-11": "대체공휴일(한글날)",
  "2027-12-27": "대체공휴일(성탄절)",

  // 2028
  "2028-01-26": "설날 연휴",
  "2028-01-27": "설날",
  "2028-01-28": "설날 연휴",
  "2028-04-12": "국회의원선거일",
  "2028-05-02": "부처님오신날",
  "2028-10-02": "추석 연휴",
  "2028-10-03": "추석/개천절",
  "2028-10-04": "추석 연휴",
  "2028-10-05": "대체공휴일(추석)",

  // 2029
  "2029-02-12": "설날 연휴",
  "2029-02-13": "설날",
  "2029-02-14": "설날 연휴",
  "2029-05-07": "대체공휴일(어린이날)",
  "2029-05-20": "부처님오신날",
  "2029-05-21": "대체공휴일(부처님오신날)",
  "2029-09-21": "추석 연휴",
  "2029-09-22": "추석",
  "2029-09-23": "추석 연휴",
  "2029-09-24": "대체공휴일(추석)",
};

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

export function parseIsoDate(dateStr) {
  const m = ISO_RE.exec(String(dateStr || "").trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

export function formatIsoDate(dt) {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function shiftIsoDays(dateStr, deltaDays) {
  const dt = parseIsoDate(dateStr);
  if (!dt) return "";
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatIsoDate(dt);
}

export function shiftIsoMonths(dateStr, months) {
  const dt = parseIsoDate(dateStr);
  if (!dt) return "";
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth();
  const d = dt.getUTCDate();
  const targetMonthIndex = m + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const normMonth = ((targetMonthIndex % 12) + 12) % 12;
  // 해당 월에 같은 일자가 없으면 그 월의 말일 (민법 제160조 제3항)
  const lastDay = new Date(Date.UTC(targetYear, normMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDay);
  return formatIsoDate(new Date(Date.UTC(targetYear, normMonth, clampedDay)));
}

export function getWeekdayKo(dateStr) {
  const dt = parseIsoDate(dateStr);
  if (!dt) return "";
  return WEEKDAYS[dt.getUTCDay()];
}

export function formatDotDateWithDay(dateStr) {
  const dt = parseIsoDate(dateStr);
  if (!dt) return String(dateStr || "");
  return `${dateStr.replace(/-/g, ".")}(${WEEKDAYS[dt.getUTCDay()]})`;
}

export function getKoreanHolidayName(dateStr) {
  const s = String(dateStr || "").trim();
  if (!ISO_RE.test(s)) return "";
  if (VARIABLE_HOLIDAYS[s]) return VARIABLE_HOLIDAYS[s];
  const mmdd = s.slice(5);
  return FIXED_HOLIDAYS[mmdd] || "";
}

export function isKoreanNonBusinessDay(dateStr) {
  const dt = parseIsoDate(dateStr);
  if (!dt) return false;
  const dow = dt.getUTCDay();
  if (dow === 0 || dow === 6) return true;
  return Boolean(getKoreanHolidayName(dateStr));
}

export function getNonBusinessReason(dateStr) {
  const dt = parseIsoDate(dateStr);
  if (!dt) return "";
  const hol = getKoreanHolidayName(dateStr);
  if (hol) return hol;
  const dow = dt.getUTCDay();
  if (dow === 6) return "토요일";
  if (dow === 0) return "일요일";
  return "";
}

export function nextBusinessDay(dateStr) {
  let cur = dateStr;
  let guard = 0;
  while (isKoreanNonBusinessDay(cur) && guard < 30) {
    cur = shiftIsoDays(cur, 1);
    guard += 1;
  }
  return cur;
}

// ── 25개 법정기한 규칙 ────────────────────────────────────────────────────────
export const DEADLINE_RULES = [
  // 민사
  { id: "civil_appeal", category: "민사", label: "민사 항소장 제출", triggerLabel: "판결서 송달", amount: 14, unit: "days", periodLabel: "2주", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "민사소송법 제396조" },
  { id: "civil_final_appeal", category: "민사", label: "민사 상고장 제출", triggerLabel: "판결서 송달", amount: 14, unit: "days", periodLabel: "2주", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "민사소송법 제425조, 제396조" },
  { id: "civil_appeal_brief", category: "민사", label: "민사 상고이유서 제출", triggerLabel: "소송기록접수통지서 송달", amount: 20, unit: "days", periodLabel: "20일", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "민사소송법 제427조" },
  { id: "civil_immediate_appeal", category: "민사", label: "민사 즉시항고", triggerLabel: "결정/명령 송달", amount: 7, unit: "days", periodLabel: "1주", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "민사소송법 제444조" },
  { id: "payment_order_objection", category: "민사", label: "지급명령 이의신청", triggerLabel: "지급명령 정본 송달", amount: 14, unit: "days", periodLabel: "2주", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "민사소송법 제470조" },
  { id: "performance_rec_objection", category: "민사", label: "이행권고결정 이의신청", triggerLabel: "이행권고결정 송달", amount: 14, unit: "days", periodLabel: "2주", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "소액사건심판법 제5조의4" },
  { id: "reconciliation_objection", category: "민사", label: "화해권고결정 이의신청", triggerLabel: "화해권고결정 송달", amount: 14, unit: "days", periodLabel: "2주", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "민사소송법 제226조" },
  { id: "mediation_objection", category: "민사", label: "조정을 갈음하는 결정 이의신청", triggerLabel: "결정조서 정본 송달", amount: 14, unit: "days", periodLabel: "2주", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "민사조정법 제34조" },
  { id: "cost_fix_appeal", category: "민사", label: "소송비용액확정결정 즉시항고", triggerLabel: "결정 정본 송달", amount: 7, unit: "days", periodLabel: "1주", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "민사소송법 제110조 제3항" },
  { id: "civil_answer", category: "민사", label: "답변서 제출", triggerLabel: "소장 부본 송달", amount: 30, unit: "days", periodLabel: "30일", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "민사소송법 제256조" },
  { id: "civil_correction", category: "민사", label: "보정명령 이행", triggerLabel: "보정명령 송달", amount: 7, unit: "days", periodLabel: "7일", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "민사소송법 제254조" },
  { id: "civil_retrial", category: "민사", label: "재심의 소 제기", triggerLabel: "재심사유 안 날", amount: 30, unit: "days", periodLabel: "30일", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: false, basis: "민사소송법 제456조" },
  { id: "execution_immediate_appeal", category: "강제집행", label: "강제집행 즉시항고", triggerLabel: "재판 고지/송달", amount: 7, unit: "days", periodLabel: "1주", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "민사집행법 제15조" },

  // 가사
  { id: "family_appeal", category: "가사", label: "가사 항소장 제출", triggerLabel: "판결서 송달", amount: 14, unit: "days", periodLabel: "2주", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "가사소송법 제19조" },
  { id: "family_immediate_appeal", category: "가사", label: "가사 심판 즉시항고", triggerLabel: "심판서 정본 송달", amount: 14, unit: "days", periodLabel: "2주", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "가사소송법 제43조" },

  // 행정
  { id: "admin_appeal", category: "행정", label: "행정소송 항소장 제출", triggerLabel: "판결서 송달", amount: 14, unit: "days", periodLabel: "2주", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "행정소송법 제8조, 민사소송법 제396조" },
  { id: "admin_filing", category: "행정", label: "취소소송 제소기간", triggerLabel: "처분 있음을 안 날", amount: 90, unit: "days", periodLabel: "90일", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: false, basis: "행정소송법 제20조" },

  // 형사
  { id: "criminal_appeal", category: "형사", label: "형사 항소장 제출", triggerLabel: "판결 선고", amount: 7, unit: "days", periodLabel: "7일", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: false, basis: "형사소송법 제358조" },
  { id: "criminal_final_appeal", category: "형사", label: "형사 상고장 제출", triggerLabel: "판결 선고", amount: 7, unit: "days", periodLabel: "7일", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: false, basis: "형사소송법 제374조" },
  { id: "criminal_appeal_brief", category: "형사", label: "형사 항소/상고이유서 제출", triggerLabel: "소송기록접수통지서 송달", amount: 20, unit: "days", periodLabel: "20일", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "형사소송법 제361조의3, 제379조" },
  { id: "criminal_immediate_appeal", category: "형사", label: "형사 즉시항고", triggerLabel: "재판 고지/송달", amount: 7, unit: "days", periodLabel: "7일", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "형사소송법 제405조" },
  { id: "summary_order_trial", category: "형사", label: "약식명령 정식재판청구", triggerLabel: "약식명령 송달", amount: 7, unit: "days", periodLabel: "7일", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "형사소송법 제453조" },
  { id: "prosecution_review", category: "형사", label: "재정신청 제기", triggerLabel: "불기소처분 통지", amount: 10, unit: "days", periodLabel: "10일", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: false, basis: "형사소송법 제260조" },
  { id: "criminal_detention_invest", category: "형사", label: "수사단계 구속기간 만료", triggerLabel: "구속일", amount: 10, unit: "days", periodLabel: "10일", extendHoliday: false, defaultIncludeStart: true, allowZeroHour: false, basis: "형사소송법 제66조, 제202조, 제203조" },
  { id: "criminal_detention_court", category: "형사", label: "법원 구속기간 만료", triggerLabel: "구속일", amount: 2, unit: "months", periodLabel: "2개월", extendHoliday: false, defaultIncludeStart: true, allowZeroHour: false, basis: "형사소송법 제66조, 제92조" },

  // 회생/파산
  { id: "rehab_correction", category: "회생/파산", label: "개인회생/파산 보정 이행", triggerLabel: "보정권고/명령 송달", amount: 14, unit: "days", periodLabel: "14일", extendHoliday: true, defaultIncludeStart: false, allowZeroHour: true, basis: "채무자 회생 및 파산에 관한 법률" },
];

export function getDeadlineRule(ruleId) {
  return DEADLINE_RULES.find((r) => r.id === ruleId) || null;
}

/**
 * 법정기한을 계산하고 근거 설명(formula)을 함께 반환한다.
 * @param {object} params
 * @param {string} params.ruleId - DEADLINE_RULES의 id
 * @param {string} params.baseDate - 기산일 (YYYY-MM-DD)
 * @param {boolean} [params.zeroHour=false] - 0시 도달(전자송달 간주 등) 여부 -> 초일 산입
 * @param {number|null} [params.customDays=null] - 기간 일수를 직접 지정할 때 (예: 보정명령 10일)
 */
export function calculateStatutoryDeadline({ ruleId, baseDate, zeroHour = false, customDays = null }) {
  const rule = getDeadlineRule(ruleId);
  if (!rule || !parseIsoDate(baseDate)) return null;

  const includeStart = rule.defaultIncludeStart || (rule.allowZeroHour && Boolean(zeroHour));
  const useCustomDays = Number.isInteger(customDays) && customDays > 0;
  const amount = useCustomDays ? customDays : rule.amount;
  const unit = useCustomDays ? "days" : rule.unit;
  const periodText = useCustomDays ? `${customDays}일` : rule.periodLabel;

  let rawDueDate = "";
  if (unit === "months") {
    const shifted = shiftIsoMonths(baseDate, amount);
    rawDueDate = includeStart ? shiftIsoDays(shifted, -1) : shifted;
  } else {
    rawDueDate = shiftIsoDays(baseDate, includeStart ? amount - 1 : amount);
  }

  let dueDate = rawDueDate;
  let extendedFrom = "";
  let extendedReason = "";
  if (rule.extendHoliday && isKoreanNonBusinessDay(rawDueDate)) {
    extendedFrom = rawDueDate;
    extendedReason = getNonBusinessReason(rawDueDate);
    dueDate = nextBusinessDay(rawDueDate);
  }

  const startRuleText = rule.defaultIncludeStart
    ? "초일 산입, 휴일 연장 없음"
    : includeStart
      ? "0시 도달 초일 산입"
      : "초일 불산입";

  const parts = [
    `${rule.triggerLabel} ${baseDate.replace(/-/g, ".")}`,
    `${periodText}(${startRuleText})`,
    extendedFrom
      ? `마감 ${dueDate.replace(/-/g, ".")} (${extendedFrom.replace(/-/g, ".")} ${extendedReason} 연장)`
      : `마감 ${dueDate.replace(/-/g, ".")}`,
  ];
  const formula = `${parts.join(" -> ")} / 근거: ${rule.basis}`;

  return {
    ruleId: rule.id,
    title: rule.label,
    baseDate,
    zeroHour: Boolean(zeroHour),
    includeStart,
    rawDueDate,
    dueDate,
    extendedFrom,
    extendedReason,
    basis: rule.basis,
    formula,
  };
}

/**
 * 사건 유형에 맞춰 선고/판결 시 기본 상소 규칙을 고른다.
 */
export function defaultAppealRuleForCase(caseObj) {
  const t = String(caseObj?.type || "");
  if (/형사/.test(t)) return "criminal_appeal";
  if (/가사/.test(t)) return "family_appeal";
  if (/행정/.test(t)) return "admin_appeal";
  return "civil_appeal";
}

/**
 * 불변기간 메모가 아직 변호사 확인 체크 전인지 판별한다.
 * - 기존 수동 입력 불변기간(confirmed 필드 없음)은 이미 확인된 것으로 본다(하위 호환).
 * - 자동 계산/나의사건검색 제안 등 confirmed === false 로 생성된 기한만 미확인으로 본다.
 */
export function isDeadlineUnconfirmed(memo) {
  return Boolean(memo && memo.category === "불변기간" && !memo.checked && memo.confirmed === false);
}
