import test from "node:test";
import assert from "node:assert/strict";
import { extractPhoneNumbers, formatPhoneDisplay } from "./phoneUtils.js";

test("재판부/담당 수사관 문구에서 지역번호와 휴대폰 번호를 정확히 추출한다", () => {
  assert.deepEqual(
    extractPhoneNumbers("경제2팀 홍길동 경위 02-530-1234"),
    [{ raw: "02-530-1234", tel: "025301234", display: "02-530-1234" }],
  );
  assert.deepEqual(
    extractPhoneNumbers("수사관 박지훈 (031) 222-3333 / 휴대폰 010.1234.5678"),
    [
      { raw: "(031) 222-3333", tel: "0312223333", display: "031-222-3333" },
      { raw: "010.1234.5678", tel: "01012345678", display: "010-1234-5678" },
    ],
  );
  assert.deepEqual(
    extractPhoneNumbers("강남서 지능팀 김수사관 02)3673-9900 (내선 123)"),
    [{ raw: "02)3673-9900", tel: "0236739900", display: "02-3673-9900" }],
  );
});

test("하이픈 없는 번호, 070·050 안심번호, 대표번호를 지원한다", () => {
  assert.deepEqual(
    extractPhoneNumbers("의뢰인 01098765432"),
    [{ raw: "01098765432", tel: "01098765432", display: "010-9876-5432" }],
  );
  assert.deepEqual(
    extractPhoneNumbers("안심번호 0507-1234-5678, 인터넷 070-5555-6666, 콜센터 1588-1234"),
    [
      { raw: "0507-1234-5678", tel: "050712345678", display: "0507-1234-5678" },
      { raw: "070-5555-6666", tel: "07055556666", display: "070-5555-6666" },
      { raw: "1588-1234", tel: "15881234", display: "1588-1234" },
    ],
  );
});

test("사건번호, 접수번호, 날짜, 긴 숫자열은 전화번호로 오인하지 않는다", () => {
  assert.deepEqual(extractPhoneNumbers("사건번호 2026-004512 접수 2026-12-19"), []);
  assert.deepEqual(extractPhoneNumbers("계좌 110-123-456789, 주민 900101-1234567"), []);
  assert.deepEqual(extractPhoneNumbers("형사11단독 서관 422호"), []);
});

test("같은 전화번호가 중복 기재되어 있으면 한 번만 반환한다", () => {
  assert.deepEqual(
    extractPhoneNumbers("010-1234-5678 / 01012345678"),
    [{ raw: "010-1234-5678", tel: "01012345678", display: "010-1234-5678" }],
  );
});

test("formatPhoneDisplay는 숫자를 표준 하이픈 형식으로 정리한다", () => {
  assert.equal(formatPhoneDisplay("0212345678"), "02-1234-5678");
  assert.equal(formatPhoneDisplay("021234567"), "02-123-4567");
  assert.equal(formatPhoneDisplay("0312345678"), "031-234-5678");
  assert.equal(formatPhoneDisplay("01012345678"), "010-1234-5678");
});
