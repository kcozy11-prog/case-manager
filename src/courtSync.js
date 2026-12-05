// ─────────────────────────────────────────────────────────────────────────────
//  대법원 나의사건검색 진행내용/기일내용 표 붙여넣기 증분 파서 (순수 헬퍼)
//  - 이미 들어간 진행내역은 중복 건너뛰기, 상태가 달라진 줄(발송 -> 송달됨 등)만 갱신
//  - 송달, 선고, 명령 내역에서 불변기간 후보를 자동 제안 (0시 도달 자동 감지 포함)
//  - 사건번호 복사 및 나의사건검색/전자소송 바로가기 URL 제공
// ─────────────────────────────────────────────────────────────────────────────

import { calculateStatutoryDeadline, defaultAppealRuleForCase } from "./deadlineRules.js";

export const COURT_SEARCH_URL = "https://www.scourt.go.kr/portal/information/events/search/search.jsp";
export const ECFS_URL = "https://ecfs.scourt.go.kr/";

const LINE_DATE_RE = /^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:\s+(\d{1,2}:\d{2}))?(.*)$/;
const INLINE_DATE_RE = /(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/;
const TIME_RE = /\b(\d{1,2}:\d{2})\b/;
const HEARING_RE = /(변론준비기일|변론기일|조정기일|심문기일|공판준비기일|공판기일|선고기일|감정기일|증인신문기일|화해기일|채권자집회기일)/;
const ZERO_HOUR_RE = /(0시\s*도달|00시\s*도달|0시\s*송달|간주\s*송달|전자송달\s*간주)/;

function pad2(n) {
  return String(Number(n)).padStart(2, "0");
}

function toIsoDate(y, m, d) {
  const yr = Number(y);
  const mo = Number(m);
  const da = Number(d);
  if (yr < 2000 || yr > 2100 || mo < 1 || mo > 12 || da < 1 || da > 31) return "";
  return `${yr}-${pad2(mo)}-${pad2(da)}`;
}

function normText(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

function compactKey(s) {
  return String(s || "").replace(/[\s()[\]{},.\-_/]/g, "").toLowerCase();
}

function extractLocation(text) {
  const m = text.match(/((?:서관|동관|별관|본관|신관|제?\d+별관)?\s*(?:제?\d+호\s*법정|\d+호|조정실|심문실))/);
  return m ? normText(m[1]) : "";
}

function detectDeadlineRule(content, result, caseObj) {
  const combined = `${content} ${result}`;
  const isDelivery = /송달|도달|통지|발송/.test(combined);
  const onlySentNotDelivered = /발송/.test(result) && !/도달|송달됨/.test(result);
  // 단순 발송만 되고 아직 도달 전이면 송달일 확정이 안 되어 자동 제안하지 않음 (단, 내용 자체에 '송달'이고 결과 비어있으면 송달 완료로 간주)
  if (onlySentNotDelivered) return null;

  const isCriminal = /형사/.test(String(caseObj?.type || ""));
  const isFamily = /가사/.test(String(caseObj?.type || ""));
  const isAdmin = /행정/.test(String(caseObj?.type || ""));

  if (/지급명령/.test(content) && isDelivery) return "payment_order_objection";
  if (/이행권고결정/.test(content) && isDelivery) return "performance_rec_objection";
  if (/화해권고결정/.test(content) && isDelivery) return "reconciliation_objection";
  if (/조정을\s*갈음하는\s*결정|강제조정/.test(content) && isDelivery) return "mediation_objection";
  if (/소송비용액확정/.test(content) && isDelivery) return "cost_fix_appeal";
  if (/약식명령/.test(content) && isDelivery) return "summary_order_trial";
  if (/소송기록접수통지/.test(content) && isDelivery) {
    return isCriminal ? "criminal_appeal_brief" : "civil_appeal_brief";
  }
  if (/판결(?:서|정본|등본)?.*송달|송달.*판결/.test(content) && !isCriminal) {
    if (isFamily) return "family_appeal";
    if (isAdmin) return "admin_appeal";
    return "civil_appeal";
  }
  if (/판결\s*선고/.test(content) && isCriminal) {
    return "criminal_appeal";
  }
  if (/심판(?:서|정본)?.*송달/.test(content) && isFamily) {
    return "family_immediate_appeal";
  }
  if (/소장\s*부본.*송달|소장부본.*송달/.test(content)) {
    return "civil_answer";
  }
  if (/보정명령|보정권고/.test(content) && (isDelivery || /보정/.test(content))) {
    return /회생|파산/.test(String(caseObj?.type || "")) ? "rehab_correction" : "civil_correction";
  }
  if (/불기소.*통지/.test(content)) {
    return "prosecution_review";
  }
  if (/결정(?:서|정본|등본)?.*송달/.test(content)) {
    if (isCriminal) return "criminal_immediate_appeal";
    if (isFamily) return "family_immediate_appeal";
    if (/강제집행/.test(String(caseObj?.type || ""))) return "execution_immediate_appeal";
    return "civil_immediate_appeal";
  }
  return null;
}

/**
 * 붙여넣은 나의사건검색 표 문자열을 분석해
 * 진행내역(신규/변경/이미 있음), 기일, 불변기간 제안 목록을 만든다.
 */
export function parseCourtPaste(rawText = "", caseObj = null) {
  const lines = String(rawText || "").split(/\r?\n/);
  const existingTimeline = Array.isArray(caseObj?.timeline) ? caseObj.timeline : [];
  const existingHearings = Array.isArray(caseObj?.hearings) ? caseObj.hearings : [];
  const existingDeadlines = (Array.isArray(caseObj?.memos) ? caseObj.memos : [])
    .filter((m) => m && m.category === "불변기간" && !m.checked);

  const progress = [];
  const hearings = [];
  const deadlines = [];
  const seenProgressKeys = new Set();
  const seenHearingKeys = new Set();
  const seenDeadlineKeys = new Set();

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 탭 구분 우선, 없으면 2칸 이상 공백으로 열 분리
    const cols = trimmed.includes("\t")
      ? trimmed.split("\t").map((s) => normText(s)).filter((_, idx, arr) => idx < arr.length)
      : trimmed.split(/\s{2,}/).map((s) => normText(s));

    let date = "";
    let time = "";
    let content = "";
    let result = "";
    let location = "";

    const firstMatch = LINE_DATE_RE.exec(cols[0] || "");
    if (!firstMatch) continue;
    date = toIsoDate(firstMatch[1], firstMatch[2], firstMatch[3]);
    if (!date) continue;

    const firstTime = firstMatch[4] || "";
    const firstRest = normText(firstMatch[5] || "");

    if (cols.length >= 4 && TIME_RE.test(cols[1]) && HEARING_RE.test(cols[2])) {
      // 기일내용 표 형식: 일자 | 시각 | 기일구분 | 기일장소 | 결과
      time = cols[1].match(TIME_RE)[1].padStart(5, "0");
      content = cols[2];
      location = cols[3] || "";
      result = cols.slice(4).filter(Boolean).join(" ");
    } else if (cols.length >= 2) {
      // 진행내용 표 형식: 일자 | 내용 | 결과
      const col1 = firstRest ? `${firstRest} ${cols[1]}`.trim() : cols[1];
      content = col1;
      result = cols.slice(2).filter(Boolean).join(" ");
      time = firstTime || (content.match(TIME_RE)?.[1] || "");
      location = extractLocation(content);
    } else if (firstRest) {
      // 한 줄 공백 분리 형식
      content = firstRest;
      time = firstTime || (content.match(TIME_RE)?.[1] || "");
      location = extractLocation(content);
    }

    content = normText(content);
    result = normText(result);
    if (!content) continue;

    // 1) 진행내역 분류 (신규 / 변경 / 이미 있음)
    const pKey = `${date}|${compactKey(content)}`;
    if (!seenProgressKeys.has(pKey)) {
      seenProgressKeys.add(pKey);
      const matched = existingTimeline.find((t) => {
        if (!t || t.date !== date) return false;
        const ck = compactKey(t.content);
        const target = compactKey(content);
        return ck === target || ck.includes(target) || target.includes(ck);
      });

      let status = "new";
      let existingId = null;
      let prevResult = "";
      if (matched) {
        existingId = matched.id;
        prevResult = normText(matched.detail || "");
        if (result && result !== prevResult && !prevResult.includes(result)) {
          status = "updated";
        } else {
          status = "existing";
        }
      }

      progress.push({
        key: pKey,
        date,
        content,
        result,
        prevResult,
        status, // "new" | "updated" | "existing"
        existingId,
        selected: status !== "existing",
      });
    }

    // 2) 기일 추출
    const hMatch = content.match(HEARING_RE);
    if (hMatch) {
      const hType = hMatch[1];
      const normTime = time ? time.padStart(5, "0") : "";
      const hPlace = location || result;
      const hKey = `${date}|${hType}`;
      if (!seenHearingKeys.has(hKey)) {
        seenHearingKeys.add(hKey);
        const existingH = existingHearings.find(
          (h) => h && h.date === date && (compactKey(h.type) === compactKey(hType) || compactKey(h.type).includes(compactKey(hType))),
        );
        let hStatus = "new";
        if (existingH) {
          const changedTime = normTime && existingH.time !== normTime;
          const changedRes = hPlace && normText(existingH.result) !== normText(hPlace);
          hStatus = (changedTime || changedRes) ? "updated" : "existing";
        }
        hearings.push({
          key: hKey,
          date,
          time: normTime,
          type: hType,
          result: hPlace,
          status: hStatus,
          existingId: existingH ? existingH.id : null,
          selected: hStatus !== "existing",
        });
      }
    }

    // 3) 불변기간 자동 제안
    const ruleId = detectDeadlineRule(content, result, caseObj);
    if (ruleId) {
      // 결과 열에 실제 도달/송달일이 적혀 있으면 그 날짜를 기산일로 우선 사용
      const resDateMatch = INLINE_DATE_RE.exec(result);
      const baseDate = resDateMatch
        ? (toIsoDate(resDateMatch[1], resDateMatch[2], resDateMatch[3]) || date)
        : date;
      const zeroHour = ZERO_HOUR_RE.test(`${content} ${result}`);
      const calc = calculateStatutoryDeadline({ ruleId, baseDate, zeroHour });
      if (calc) {
        const dKey = `${calc.ruleId}|${calc.dueDate}|${calc.baseDate}`;
        if (!seenDeadlineKeys.has(dKey)) {
          seenDeadlineKeys.add(dKey);
          const alreadyExists = existingDeadlines.some(
            (m) => m.date === calc.dueDate && (
              m.ruleId === calc.ruleId || compactKey(m.title).includes(compactKey(calc.title.slice(0, 4)))
            ),
          );
          deadlines.push({
            key: dKey,
            ...calc,
            sourceLine: `${date} ${content}${result ? ` (${result})` : ""}`,
            alreadyExists,
            selected: !alreadyExists,
          });
        }
      }
    }
  }

  return { progress, hearings, deadlines };
}

/**
 * 선택된 나의사건검색 항목을 사건 객체에 반영한다 (원본 불변).
 */
export function applyCourtSyncSelection(
  caseObj,
  { progress = [], hearings = [], deadlines = [] } = {},
  nowIso = new Date().toISOString(),
  makeId = (() => { let seq = Date.now(); return () => ++seq; })(),
) {
  let nextTimeline = Array.isArray(caseObj?.timeline) ? [...caseObj.timeline] : [];
  let nextHearings = Array.isArray(caseObj?.hearings) ? [...caseObj.hearings] : [];
  let nextMemos = Array.isArray(caseObj?.memos) ? [...caseObj.memos] : [];

  for (const item of progress) {
    if (!item || !item.selected) continue;
    if (item.status === "updated" && item.existingId != null) {
      nextTimeline = nextTimeline.map((t) =>
        t && t.id === item.existingId
          ? { ...t, detail: item.result || t.detail || "", courtResult: item.result || "", source: t.source || "courtSync" }
          : t,
      );
    } else if (item.status === "new") {
      const activityType = /제출/.test(item.content)
        ? "document"
        : /판결|결정|명령/.test(item.content)
          ? "ruling"
          : /송달|도달|발송|통지/.test(item.content)
            ? "receipt"
            : HEARING_RE.test(item.content)
              ? "hearing"
              : "other";
      nextTimeline.push({
        id: makeId(),
        date: item.date,
        content: item.content,
        detail: item.result || "",
        activityType,
        source: "courtSync",
      });
    }
  }

  for (const h of hearings) {
    if (!h || !h.selected) continue;
    if (h.status === "updated" && h.existingId != null) {
      nextHearings = nextHearings.map((cur) =>
        cur && cur.id === h.existingId
          ? { ...cur, time: h.time || cur.time || "", result: h.result || cur.result || "" }
          : cur,
      );
    } else if (h.status === "new") {
      nextHearings.push({
        id: makeId(),
        date: h.date,
        time: h.time || "",
        type: h.type,
        result: h.result || "",
        source: "courtSync",
      });
    }
  }

  for (const d of deadlines) {
    if (!d || !d.selected) continue;
    nextMemos.push({
      id: makeId(),
      category: "불변기간",
      title: d.title,
      content: d.formula,
      date: d.dueDate,
      checked: false,
      confirmed: false,
      ruleId: d.ruleId,
      baseDate: d.baseDate,
      zeroHour: Boolean(d.zeroHour),
      basis: d.basis,
      formula: d.formula,
      source: "courtSync",
    });
  }

  return {
    ...caseObj,
    timeline: nextTimeline,
    hearings: nextHearings,
    memos: nextMemos,
    courtSyncedAt: nowIso,
  };
}

export function buildAppealDeadlineFromHearing(caseObj, hearing) {
  const ruleId = defaultAppealRuleForCase(caseObj);
  return calculateStatutoryDeadline({
    ruleId,
    baseDate: hearing?.date || "",
    zeroHour: false,
  });
}
