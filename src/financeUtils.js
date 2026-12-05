// ─────────────────────────────────────────────────────────────────────────────
//  수임 및 회계 현황 집계 + 현금영수증/세금계산서 발행 기한 계산기 (순수 헬퍼)
//  - 기존 retainer 필드(amount, paidAmount, date, successFee, successFeeAmount,
//    successFeeCollected)와 100% 호환
//  - 선택 확장 필드: dueDate(납부약속일), paidDate(입금일), refundAmount(환불액),
//    receiptType(현금영수증/세금계산서/카드/미지정), receiptIssued, receiptIssuedDate,
//    receiptApprovalNo
// ─────────────────────────────────────────────────────────────────────────────

import { shiftIsoDays, nextBusinessDay, parseIsoDate } from "./deadlineRules.js";
import { diffDaysStr } from "./briefing.js";

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * 현금영수증(입금일로부터 5일 이내) 또는 세금계산서(공급월 다음 달 10일) 발행 기한 계산
 */
export function calculateReceiptDeadline(receiptType, paidDate) {
  const dt = parseIsoDate(paidDate);
  if (!dt) return "";
  if (receiptType === "현금영수증") {
    const raw = shiftIsoDays(paidDate, 5);
    return nextBusinessDay(raw);
  }
  if (receiptType === "세금계산서") {
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth(); // 0-based
    const nextYear = m === 11 ? y + 1 : y;
    const nextMonth = String(((m + 1) % 12) + 1).padStart(2, "0");
    return nextBusinessDay(`${nextYear}-${nextMonth}-10`);
  }
  return "";
}

/**
 * 전체 사건 목록에서 수임/회계 요약, 미수금 목록, 미발행 증빙 목록을 산출한다.
 */
export function buildFinanceSummary(cases = [], todayStr = "") {
  const monthPrefix = String(todayStr || "").slice(0, 7); // YYYY-MM
  const list = Array.isArray(cases) ? cases.filter(Boolean) : [];

  let monthBilled = 0;
  let monthPaid = 0;
  let totalOutstanding = 0;
  let overdueCount = 0;

  const outstandingItems = [];
  const pendingReceipts = [];
  const issuedReceipts = [];

  for (const c of list) {
    const r = c.retainer || {};
    const amount = num(r.amount);
    const paid = num(r.paidAmount);
    const refund = num(r.refundAmount);
    const successCollected = num(r.successFeeCollected);
    const netPaid = Math.max(0, paid - refund) + successCollected;
    const outstanding = Math.max(0, amount - paid);

    const billDate = String(r.date || "");
    const paidDate = String(r.paidDate || (paid > 0 ? r.date || "" : ""));

    if (monthPrefix && billDate.startsWith(monthPrefix)) {
      monthBilled += amount;
    }
    if (monthPrefix && paidDate.startsWith(monthPrefix)) {
      monthPaid += netPaid;
    }

    if (outstanding > 0 && c.status !== "종결") {
      totalOutstanding += outstanding;
      const dueDate = String(r.dueDate || "");
      const overdueDays = dueDate && todayStr ? Math.max(0, -(diffDaysStr(dueDate, todayStr) ?? 0)) : 0;
      if (overdueDays > 0) overdueCount += 1;
      outstandingItems.push({
        caseId: c.id,
        caseTitle: c.title,
        caseType: c.type,
        caseNumber: c.caseNumber || "",
        client: c.client || "",
        clientContact: c.clientContact || "",
        amount,
        paid,
        outstanding,
        dueDate,
        overdueDays,
      });
    }

    const rType = String(r.receiptType || "");
    if ((rType === "현금영수증" || rType === "세금계산서") && paid > 0) {
      const deadline = calculateReceiptDeadline(rType, paidDate);
      const dday = deadline && todayStr ? diffDaysStr(deadline, todayStr) : null;
      const item = {
        caseId: c.id,
        caseTitle: c.title,
        caseNumber: c.caseNumber || "",
        client: c.client || "",
        clientContact: c.clientContact || "",
        receiptType: rType,
        amount: paid,
        paidDate,
        deadline,
        dday,
        issued: Boolean(r.receiptIssued),
        issuedDate: r.receiptIssuedDate || "",
        approvalNo: r.receiptApprovalNo || "",
      };
      if (item.issued) issuedReceipts.push(item);
      else pendingReceipts.push(item);
    }
  }

  outstandingItems.sort((a, b) => {
    if (a.overdueDays !== b.overdueDays) return b.overdueDays - a.overdueDays;
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;
    return b.outstanding - a.outstanding;
  });

  pendingReceipts.sort((a, b) => {
    const da = a.dday === null ? 999 : a.dday;
    const db = b.dday === null ? 999 : b.dday;
    return da - db;
  });

  const urgentReceiptCount = pendingReceipts.filter((x) => x.dday !== null && x.dday <= 3).length;

  return {
    monthPrefix,
    monthBilled,
    monthPaid,
    totalOutstanding,
    overdueCount,
    pendingReceiptCount: pendingReceipts.length,
    urgentReceiptCount,
    outstandingItems,
    pendingReceipts,
    issuedReceipts,
  };
}
