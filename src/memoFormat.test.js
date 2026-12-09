import test from "node:test";
import assert from "node:assert/strict";
import { formatMemoSentences } from "./memoFormat.js";

test("한 덩어리 한글 메모를 문장 단위로 줄바꿈하고 날짜와 괄호 안 마침표는 유지한다", () => {
  const raw = "청평 협업 사건(민사 60 대 40 구조). 2026. 12. 9. 쌍방 날인 완료 약정서 수령(2026. 11. 27. 선고, 12. 11. 마감). 2026. 12. 10. 1심 기록 정리 완료. 미확보 자료 추가 확인 필요.";
  const expected = [
    "청평 협업 사건(민사 60 대 40 구조).",
    "2026. 12. 9. 쌍방 날인 완료 약정서 수령(2026. 11. 27. 선고, 12. 11. 마감).",
    "2026. 12. 10. 1심 기록 정리 완료.",
    "미확보 자료 추가 확인 필요.",
  ].join("\n");

  assert.equal(formatMemoSentences(raw), expected);
});

test("숫자 항목, 한글 목차(가. 나.), 영문 약어, 소수점은 끊지 않는다", () => {
  const raw = "1. 첫째 항목 확인\n가. 계약 체결 경위 및 v1.2 문서 검토\nNo. 3 자료 4.71억 원 확인 완료.";
  assert.equal(formatMemoSentences(raw), raw);
});

test("괄호 번호 (1), (2), (3) 나열 항목 앞에서 줄바꿈한다", () => {
  const raw = "통화 질문지 참조. (1) 과태료 통지서 수령 (2) 항소 인지대 확인 (3) 가압류 결정문 확보.";
  const expected = [
    "통화 질문지 참조.",
    "(1) 과태료 통지서 수령",
    "(2) 항소 인지대 확인",
    "(3) 가압류 결정문 확보.",
  ].join("\n");

  assert.equal(formatMemoSentences(raw), expected);
});

test("이미 줄바꿈된 메모와 빈 값은 안전하게 유지한다", () => {
  assert.equal(formatMemoSentences(""), "");
  assert.equal(formatMemoSentences(null), "");
  assert.equal(formatMemoSentences("첫째 줄.\n둘째 줄."), "첫째 줄.\n둘째 줄.");
});
