import test from "node:test";
import assert from "node:assert/strict";
import { buildClientNotice } from "./clientNotice.js";

test("의뢰인 기일 지정 안내: 변호사 문체 준수(가운뎃점/낫표/맺음안부 없음)", () => {
  const res = buildClientNotice({
    kind: "hearing_scheduled",
    caseObj: {
      title: "손해배상(기)",
      caseNumber: "2026가합12345",
      court: "서울중앙지방법원",
      client: "홍길동",
      clientEmail: "hong@example.com",
      type: "민사",
    },
    hearing: { date: "2026-11-25", time: "14:00", type: "변론기일", result: "서관 101호" },
  });

  assert.match(res.kakaoText, /홍길동님, 안녕하세요/);
  assert.match(res.kakaoText, /2026년 11월 25일\(수\) 오후 2시/);
  assert.match(res.kakaoText, /직접 나오실 필요는 없구요/);
  assert.equal(res.kakaoText.includes("·"), false);
  assert.equal(res.kakaoText.includes("「"), false);
  assert.equal(res.emailBody.includes("·"), false);
  assert.match(res.mailtoUrl, /^mailto:hong%40example\.com\?subject=/);
});

test("형사 공판기일은 자동으로 의뢰인 출석 안내 문구로 생성한다", () => {
  const res = buildClientNotice({
    kind: "hearing_scheduled",
    caseObj: { title: "업무상 횡령", type: "형사(재판)", client: "최영호", court: "서울중앙지방법원" },
    hearing: { date: "2026-12-10", time: "10:30", type: "공판기일" },
  });
  assert.match(res.kakaoText, /함께 출석하셔야 하는 자리/);
  assert.match(res.kakaoText, /오전 10시 30분/);
});

test("피의자신문과 고소인신문은 사건유형과 무관하게 의뢰인 출석 안내 문구로 생성한다", () => {
  for (const hType of ["피의자신문", "고소인신문"]) {
    const res = buildClientNotice({
      kind: "hearing_scheduled",
      caseObj: { title: "사기 고소", type: "형사(고소)", client: "김철수", court: "강남경찰서" },
      hearing: { date: "2026-12-15", time: "14:00", type: hType },
    });
    assert.match(res.kakaoText, /함께 출석하셔야 하는 자리/);
  }
});

test("수임료 입금 안내: 법인 의뢰인은 세금계산서 문구로 자동 생성하고 금지 기호가 없다", () => {
  const res = buildClientNotice({
    kind: "fee_deposit",
    caseObj: {
      title: "중개수수료",
      caseNumber: "2026가단212297",
      client: "주식회사 나스필코리아",
      clientEmail: "naspil@naspil.co.kr",
      retainer: { amount: 4400000, receiptType: "세금계산서" },
    },
  });
  assert.match(res.kakaoText, /4,400,000원\(부가가치세 포함\)/);
  assert.match(res.kakaoText, /KEB하나은행 102-910063-57904 \(예금주 법무법인 이신\)/);
  assert.match(res.kakaoText, /전자세금계산서/);
  assert.equal(res.kakaoText.includes(":"), false);
  assert.equal(res.kakaoText.includes("·"), false);
  assert.equal(res.kakaoText.includes("「"), false);
  assert.equal(res.emailBody.includes(":"), false);
  assert.match(res.emailSubject, /사건위임약정서 송부 및 착수금 입금 안내/);
});

test("수임료 입금 안내: 개인 의뢰인은 현금영수증 문구로 자동 생성한다", () => {
  const res = buildClientNotice({
    kind: "fee_deposit",
    caseObj: {
      title: "대여금",
      client: "홍길동",
      retainer: { amount: 3300000 },
    },
  });
  assert.match(res.kakaoText, /3,300,000원\(부가가치세 포함\)/);
  assert.match(res.kakaoText, /현금영수증/);
});
