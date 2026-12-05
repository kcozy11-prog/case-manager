import { useMemo, useState } from "react";
import { buildFinanceSummary } from "../financeUtils";
import { fmtDate, fmtMoney } from "../utils";
import { formatDotDateWithDay } from "../deadlineRules";
import { TypeBadge } from "./Badges";

function formatDdayText(n) {
  if (n === null || n === undefined) return "";
  if (n === 0) return "D-day";
  if (n > 0) return `D-${n}`;
  return `D+${Math.abs(n)}`;
}

export default function FinanceView({ cases = [], todayDateStr, onSelectCase, onUpdateCase }) {
  const summary = useMemo(() => buildFinanceSummary(cases, todayDateStr), [cases, todayDateStr]);
  const [approvalDrafts, setApprovalDrafts] = useState({});
  const [showIssued, setShowIssued] = useState(false);

  const monthLabel = useMemo(() => {
    const m = /^(\d{4})-(\d{2})/.exec(String(todayDateStr || ""));
    return m ? `${m[1]}년 ${Number(m[2])}월` : "";
  }, [todayDateStr]);

  // 입금은 되었으나 증빙유형이 아직 미지정인 사건 (빠른 설정용)
  const unsetReceiptCases = useMemo(
    () =>
      (cases || []).filter((c) => {
        if (!c || c.status === "종결") return false;
        const paid = Number(c.retainer?.paidAmount) || 0;
        const rt = String(c.retainer?.receiptType || "");
        return paid > 0 && (!rt || rt === "미지정");
      }),
    [cases],
  );

  const markPaidFull = (caseId) => {
    const target = cases.find((c) => c.id === caseId);
    if (!target) return;
    if (!window.confirm(`"${target.title}" 사건의 착수금을 완납 처리할까요?`)) return;
    onUpdateCase({
      ...target,
      retainer: {
        ...(target.retainer || {}),
        paidAmount: target.retainer?.amount || 0,
        paidDate: target.retainer?.paidDate || todayDateStr,
      },
    }, target);
  };

  const markReceiptIssued = (item) => {
    const target = cases.find((c) => c.id === item.caseId);
    if (!target) return;
    const approvalNo = String(approvalDrafts[item.caseId] ?? item.approvalNo ?? "").trim();
    onUpdateCase({
      ...target,
      retainer: {
        ...(target.retainer || {}),
        receiptIssued: true,
        receiptIssuedDate: todayDateStr,
        receiptApprovalNo: approvalNo,
      },
    }, target);
  };

  const revertReceiptIssued = (item) => {
    const target = cases.find((c) => c.id === item.caseId);
    if (!target) return;
    onUpdateCase({
      ...target,
      retainer: {
        ...(target.retainer || {}),
        receiptIssued: false,
        receiptIssuedDate: "",
      },
    }, target);
  };

  const assignReceiptType = (c, receiptType) => {
    onUpdateCase({
      ...c,
      retainer: {
        ...(c.retainer || {}),
        receiptType,
        paidDate: c.retainer?.paidDate || c.retainer?.date || todayDateStr,
      },
    }, c);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">수임과 회계</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            착수금 청구와 입금 현황, 미수금 연체, 현금영수증(5일 내)과 세금계산서(익월 10일) 발행 기한을 한눈에 관리합니다.
          </p>
        </div>
        <span className="text-sm font-medium text-slate-500">{monthLabel}</span>
      </div>

      {/* 상단 4 KPI 카드 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-xl border border-slate-200/90 px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {summary.monthBilled.toLocaleString()}원
          </div>
          <div className="text-xs text-slate-500 mt-1.5">이번 달 청구 (부가세 포함)</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="text-2xl font-bold text-emerald-700 tabular-nums">
            {summary.monthPaid.toLocaleString()}원
          </div>
          <div className="text-xs text-slate-500 mt-1.5">이번 달 입금 (환불 차감)</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className={`text-2xl font-bold tabular-nums ${summary.totalOutstanding > 0 ? "text-rose-600" : "text-slate-900"}`}>
            {summary.totalOutstanding.toLocaleString()}원
          </div>
          <div className="text-xs text-slate-500 mt-1.5">
            미수금 합계 (연체 {summary.overdueCount}건)
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className={`text-2xl font-bold tabular-nums ${summary.pendingReceiptCount > 0 ? "text-rose-600" : "text-slate-900"}`}>
            {summary.pendingReceiptCount}
          </div>
          <div className="text-xs text-slate-500 mt-1.5">
            발행할 증빙 (기한 임박 {summary.urgentReceiptCount}건)
          </div>
        </div>
      </div>

      {/* 미수금 테이블 */}
      <section className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">미수금 ({summary.outstandingItems.length}건)</h2>
          <span className="text-xs text-slate-400">납부 약속일 순 / 행을 누르면 사건으로 이동</span>
        </div>

        {summary.outstandingItems.length === 0 ? (
          <div className="text-xs text-slate-400 py-6 text-center">진행 중 사건에 미수금이 없습니다.</div>
        ) : (
          <>
            {/* 모바일 미수금 카드 리스트 */}
            <div className="md:hidden divide-y divide-slate-100">
              {summary.outstandingItems.map((item) => (
                <div
                  key={item.caseId}
                  onClick={() => onSelectCase(item.caseId, "overview")}
                  className="py-3 space-y-2 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <TypeBadge type={item.caseType} />
                        <span className="text-sm font-bold text-slate-900 truncate">{item.client || "—"}</span>
                        {item.overdueDays > 0 && (
                          <span className="text-[11px] font-bold text-rose-600">연체 {item.overdueDays}일</span>
                        )}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5 truncate">{item.caseTitle}</div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="text-sm font-bold text-rose-600 tabular-nums">{fmtMoney(item.outstanding)}</div>
                      <div className="text-[11px] text-slate-400">잔액</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="tabular-nums">
                      청구 {fmtMoney(item.amount)} / 입금 {fmtMoney(item.paid)}
                      {item.dueDate ? ` / 약속 ${formatDotDateWithDay(item.dueDate).slice(5)}` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        markPaidFull(item.caseId);
                      }}
                      className="text-xs px-2.5 py-1 rounded-md border border-slate-200 hover:border-slate-400 text-slate-700 bg-white flex-shrink-0"
                    >
                      완납 처리
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* 데스크톱 미수금 테이블 */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[760px]">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 pr-3">의뢰인</th>
                    <th className="py-2.5 px-3">사건</th>
                    <th className="py-2.5 px-3 text-right">청구액</th>
                    <th className="py-2.5 px-3 text-right">입금액</th>
                    <th className="py-2.5 px-3 text-right">잔액</th>
                    <th className="py-2.5 px-3">약속일</th>
                    <th className="py-2.5 px-3">연체</th>
                    <th className="py-2.5 pl-3 text-right">처리</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {summary.outstandingItems.map((item) => (
                    <tr
                      key={item.caseId}
                      onClick={() => onSelectCase(item.caseId, "overview")}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="py-3 pr-3 font-medium text-slate-800 whitespace-nowrap">{item.client || "—"}</td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <TypeBadge type={item.caseType} />
                          <span className="font-medium text-slate-800">{item.caseTitle}</span>
                          {item.caseNumber && item.caseNumber !== "—" && (
                            <span className="text-xs text-slate-400">{item.caseNumber}</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-600">{fmtMoney(item.amount)}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-600">{fmtMoney(item.paid)}</td>
                      <td className="py-3 px-3 text-right tabular-nums font-bold text-slate-900">{fmtMoney(item.outstanding)}</td>
                      <td className="py-3 px-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {item.dueDate ? formatDotDateWithDay(item.dueDate).slice(5) : "—"}
                      </td>
                      <td className="py-3 px-3 text-xs tabular-nums whitespace-nowrap">
                        {item.overdueDays > 0 ? (
                          <span className="text-rose-600 font-bold">{item.overdueDays}일</span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="py-3 pl-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => markPaidFull(item.caseId)}
                          className="text-xs px-2.5 py-1 rounded-md border border-slate-200 hover:border-slate-400 text-slate-700 bg-white whitespace-nowrap"
                        >
                          완납 처리
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* 발행할 세금계산서와 현금영수증 */}
      <section className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-base font-bold text-slate-900">발행할 세금계산서와 현금영수증</h2>
          <span className="text-xs text-slate-400">현금영수증: 입금일부터 5일 이내 / 세금계산서: 다음 달 10일</span>
        </div>
        <p className="text-xs text-slate-500">
          홈택스에서 발행한 뒤 승인번호를 적고 발행 완료로 기록해 두면 누락을 막을 수 있습니다.
        </p>

        {summary.pendingReceipts.length === 0 ? (
          <div className="text-xs text-slate-400 py-6 text-center">
            현재 발행 대기 중인 현금영수증이나 세금계산서가 없습니다.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {summary.pendingReceipts.map((item) => (
              <div key={item.caseId} className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onSelectCase(item.caseId, "overview")}
                  className="grid grid-cols-2 md:flex md:items-center gap-x-3 gap-y-2 md:gap-4 min-w-0 text-left flex-1"
                >
                  <div className="md:w-28 md:flex-shrink-0">
                    <div className="text-sm font-bold text-slate-900">{item.receiptType}</div>
                    <div className="text-[11px] text-slate-400 truncate">{item.caseNumber || item.caseTitle}</div>
                  </div>
                  <div className="md:w-28 md:flex-shrink-0 text-right md:text-left">
                    <div className="text-sm font-medium text-slate-800 truncate">{item.client || "—"}</div>
                    <div className="text-[11px] text-slate-400 truncate">{item.clientContact || ""}</div>
                  </div>
                  <div className="md:w-28 md:flex-shrink-0 md:text-right">
                    <div className="text-sm font-bold text-slate-900 tabular-nums">{fmtMoney(item.amount)}</div>
                    <div className="text-[11px] text-slate-400 tabular-nums">입금 {item.paidDate ? fmtDate(item.paidDate).slice(5) : "—"}</div>
                  </div>
                  <div className="md:w-28 md:flex-shrink-0 text-right md:text-left">
                    <div className={`text-xs font-bold tabular-nums ${item.dday !== null && item.dday <= 2 ? "text-rose-600" : "text-amber-600"}`}>
                      {formatDdayText(item.dday)}
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      {item.deadline ? `${formatDotDateWithDay(item.deadline).slice(5)}까지` : "기한 확인"}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-2 flex-shrink-0">
                  <input
                    className="input-sm flex-1 md:flex-none md:w-40"
                    placeholder="국세청 승인번호"
                    value={approvalDrafts[item.caseId] ?? ""}
                    onChange={(e) => setApprovalDrafts((p) => ({ ...p, [item.caseId]: e.target.value }))}
                  />
                  <button
                    type="button"
                    onClick={() => markReceiptIssued(item)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300 hover:bg-slate-50 text-slate-800 whitespace-nowrap"
                  >
                    발행 완료로 기록
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 입금은 되었으나 증빙유형 미지정인 사건 */}
        {unsetReceiptCases.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="text-xs font-semibold text-slate-600">
              입금 기록이 있으나 증빙 유형이 미지정인 사건 ({unsetReceiptCases.length}건)
            </div>
            <div className="space-y-1.5">
              {unsetReceiptCases.slice(0, 8).map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2 text-xs py-1.5 px-3 rounded-lg bg-slate-50">
                  <button
                    type="button"
                    onClick={() => onSelectCase(c.id, "overview")}
                    className="text-left min-w-0 truncate text-slate-700 hover:text-indigo-700"
                  >
                    <strong>{c.client || c.title}</strong> ({c.title}) / 입금 {fmtMoney(c.retainer?.paidAmount)}
                  </button>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {["현금영수증", "세금계산서", "카드"].map((rt) => (
                      <button
                        key={rt}
                        type="button"
                        onClick={() => assignReceiptType(c, rt)}
                        className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:border-slate-400 text-slate-600"
                      >
                        {rt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 발행 완료 기록 */}
        {summary.issuedReceipts.length > 0 && (
          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowIssued((v) => !v)}
              className="text-xs text-slate-400 hover:text-slate-700"
            >
              {showIssued ? "▼" : "▶"} 발행 완료 증빙 {summary.issuedReceipts.length}건
            </button>
            {showIssued && (
              <div className="mt-2 divide-y divide-slate-100 text-xs">
                {summary.issuedReceipts.map((item) => (
                  <div key={item.caseId} className="py-2 flex items-center justify-between gap-2 text-slate-600">
                    <span>
                      <strong>{item.receiptType}</strong> {item.client} ({item.caseTitle}) {fmtMoney(item.amount)}
                      {item.approvalNo ? ` / 승인번호 ${item.approvalNo}` : ""}
                      {item.issuedDate ? ` / 발행 ${fmtDate(item.issuedDate)}` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => revertReceiptIssued(item)}
                      className="text-slate-400 hover:text-rose-600 flex-shrink-0"
                    >
                      미발행으로 되돌리기
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
