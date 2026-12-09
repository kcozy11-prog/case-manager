export const HEARING_TYPE_OPTIONS = [
  "변론기일",
  "변론준비기일",
  "조정기일",
  "심문기일",
  "공판기일",
  "선고기일",
  "피의자신문",
  "고소인신문",
  "회의",
  "직접 입력",
];

export function hearingMemoText(hearing) {
  return String(hearing?.memo || "");
}

export function setHearingMemo(hearings = [], hearingId, memoText = "") {
  const nextMemo = String(memoText || "").trim();
  return (hearings || []).map((hearing) => {
    if (hearing?.id !== hearingId) return hearing;
    const next = { ...hearing };
    if (nextMemo) {
      next.memo = nextMemo;
    } else {
      delete next.memo;
    }
    return next;
  });
}
