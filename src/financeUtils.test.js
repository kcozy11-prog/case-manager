import test from "node:test";
import assert from "node:assert/strict";
import { calculateReceiptDeadline, buildFinanceSummary } from "./financeUtils.js";

test("현금영수증(5일 내)과 세금계산서(익월 10일) 발행 기한 계산 및 휴일 연장", () => {
  // 2026-10-27(화) + 5일 = 2026-11-01(일) -> 2026-11-02(월)
  assert.equal(calculateReceiptDeadline("현금영수증", "2026-10-27"), "2026-11-02");
  // 2026-12-15 공급 -> 다음 달 2027-01-10(일) -> 2027-01-11(월)
  assert.equal(calculateReceiptDeadline("세금계산서", "2026-12-15"), "2027-01-11");
});

test("수임/회계 요약: 이번 달 청구/입금, 미수금/연체, 미발행 증빙 집계", () => {
  const cases = [
    {
      id: "c1", title: "정한빛 형사", type: "형사(고소)", status: "진행중", client: "정한빛",
      retainer: {
        amount: 5500000, paidAmount: 2000000, date: "2026-11-05", paidDate: "2026-11-05",
        dueDate: "2026-11-10", receiptType: "현금영수증", receiptIssued: false,
      },
    },
    {
      id: "c2", title: "윤가람 파산", type: "민사", status: "진행중", client: "윤가람",
      retainer: {
        amount: 1650000, paidAmount: 0, date: "2026-11-08", dueDate: "2026-11-30",
      },
    },
    {
      id: "c3", title: "완납 사건", type: "민사", status: "진행중", client: "김철수",
      retainer: {
        amount: 3300000, paidAmount: 3300000, date: "2026-10-20", paidDate: "2026-10-20",
        receiptType: "세금계산서", receiptIssued: true, receiptApprovalNo: "NTS-001",
      },
    },
  ];

  const sum = buildFinanceSummary(cases, "2026-11-12");
  assert.equal(sum.monthBilled, 7150000);
  assert.equal(sum.monthPaid, 2000000);
  assert.equal(sum.totalOutstanding, 5150000);
  assert.equal(sum.overdueCount, 1);
  assert.equal(sum.outstandingItems[0].overdueDays, 2);
  assert.equal(sum.pendingReceiptCount, 1);
  assert.equal(sum.pendingReceipts[0].deadline, "2026-11-10");
  assert.equal(sum.pendingReceipts[0].dday, -2);
  assert.equal(sum.issuedReceipts.length, 1);
});
