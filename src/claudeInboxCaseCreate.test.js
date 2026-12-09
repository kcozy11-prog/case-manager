import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBatch,
  validateBatch,
  planBatch,
  planCaseCreates,
  planJournalItems,
  normalizeItem,
  describeItem,
  defaultSelectedIds,
  claudeCaseId,
  findCreatedClaudeCase,
  buildLedgerPatch,
  itemFingerprint,
  MAX_TEXT_LENGTH,
  DEFAULT_CASE_TYPE,
  DEFAULT_CASE_STATUS,
} from './claudeInbox.js';
import { resolveClaudeGuard, claudeLedgerEntries } from './claudeGuard.js';
import { diffCase, applyCaseDiff } from './caseMerge.js';
import { createCaseWriter } from './caseWriter.js';
import { buildBridgeSnapshot } from './localBridge.js';

// 시험 자료는 모두 가공 사건이다 (공개 저장소).
const TODAY = '2026-10-18';
const J = (v) => JSON.stringify(v);

function makeExistingCases() {
  return [
    {
      id: 'c1000000000001',
      title: '가나다 물품대금',
      type: '민사',
      status: '진행중',
      client: '가나다',
      clientContact: '010-0000-0001',
      opponent: '라마바',
      court: '가상지방법원',
      caseNumber: '2026가단10000',
      hearings: [], timeline: [], memos: [], documents: [], todos: [], briefs: [],
    },
    {
      id: 'c1000000000002',
      title: '사바아 자문',
      type: '자문',
      status: '종결',
      client: '사바아',
      opponent: '자차카',
      court: '—',
      caseNumber: '—',
      hearings: [], timeline: [], memos: [], documents: [], todos: [], briefs: [],
    },
    {
      id: 'c1000000000003',
      title: '타파하 종결 민사',
      type: '민사',
      status: '종결',
      client: '타파하',
      opponent: '거너더',
      court: '가상지방법원',
      caseNumber: '2025가합90000',
      hearings: [], timeline: [], memos: [], documents: [], todos: [], briefs: [],
    },
  ];
}

const batchOf = (items, batchId = '261018-0930-new1') => ({
  format: 'cm-update-v1',
  batchId,
  createdAt: '2026-10-18T09:30:00+09:00',
  source: { folder: '가공 신건 폴더', pc: '사무실' },
  items,
});

const createItem = (fields = {}, extra = {}) => ({
  id: 'nc1',
  op: 'case.create',
  title: '아자차 손해배상 청구',
  basis: '가공 수임계약서',
  ...fields,
  ...extra,
});

test('case.create: cmCaseId 없이 최소 필드로 정상 파싱·검증되고 기본값이 채워진다', () => {
  const b = parseBatch(J(batchOf([createItem()])));
  const { errors, norm } = normalizeItem(b.items[0], { today: TODAY });
  assert.deepEqual(errors, []);
  assert.equal(norm.type, DEFAULT_CASE_TYPE);
  assert.equal(norm.status, DEFAULT_CASE_STATUS);
  assert.equal(norm.cmCaseId, '');
  assert.equal(norm.retainer, null);

  const report = validateBatch(b, makeExistingCases(), null, { today: TODAY });
  assert.equal(report.items[0].status, 'ok');
  assert.equal(report.groups.length, 1);
  assert.equal(report.groups[0].key, 'create');
  assert.equal(report.groups[0].create, true);
  assert.deepEqual(defaultSelectedIds(report), ['nc1']);
});

test('case.create: 전체 필드 정규화·미리보기(describeItem)·생성 문서 모양이 앱 모델과 일치한다', () => {
  const b = parseBatch(J(batchOf([createItem({
    type: '형사(고소)',
    status: '진행중',
    court: '가상지방검찰청',
    caseNumber: '2026형제50000',
    client: '아자차',
    clientContact: '010-0000-0002',
    opponent: '카타파',
    collaboration: '청평 협업',
    manager: '홍길동',
    managerOrg: '가상법무법인',
    managerContact: '02-000-0000',
    retainer: {
      amount: 3300000,
      paidAmount: '1100000',
      date: '2026-10-18',
      successFee: '기소 시 200만원',
      successFeeAmount: 2000000,
      successFeeCollected: 0,
    },
    memo: '고소장 초안 검토 완료',
  })])));

  const report = validateBatch(b, makeExistingCases(), null, { today: TODAY });
  assert.equal(report.items[0].status, 'ok');

  const d = describeItem(report.items[0].norm);
  assert.equal(d.title, '아자차 손해배상 청구');
  assert.equal(d.meta, '형사(고소) · 진행중 · 가상지방검찰청 · 2026형제50000');
  assert.match(d.body, /의뢰인 아자차 \(010-0000-0002\)/);
  assert.match(d.body, /상대방 카타파/);
  assert.match(d.body, /협업: 청평 협업/);
  assert.match(d.body, /담당자: 홍길동 · 가상법무법인 · 02-000-0000/);
  assert.match(d.body, /착수금 3,300,000원/);
  assert.match(d.body, /입금 1,100,000원/);
  assert.match(d.body, /수금 0원/);
  assert.match(d.body, /메모: 고소장 초안 검토 완료/);

  // 기존 사건 수정 계획·업무일지 계획에는 들어가지 않고 planCaseCreates 로만 간다
  assert.deepEqual(planBatch(b, makeExistingCases(), ['nc1'], { today: TODAY }), []);
  assert.deepEqual(planJournalItems(b, makeExistingCases(), ['nc1'], { today: TODAY }).items, []);

  const plan = planCaseCreates(b, makeExistingCases(), ['nc1'], { today: TODAY });
  assert.equal(plan.length, 1);
  const { caseId, newCase, guard, fp } = plan[0];
  assert.equal(caseId, claudeCaseId(b.batchId, 'nc1'));
  assert.match(caseId, /^c_cl_[0-9a-f]{16}$/);
  assert.equal(newCase.id, caseId);
  assert.equal(newCase.title, '아자차 손해배상 청구');
  assert.equal(newCase.type, '형사(고소)');
  assert.equal(newCase.status, '진행중');
  assert.equal(newCase.court, '가상지방검찰청');
  assert.equal(newCase.caseNumber, '2026형제50000');
  assert.equal(newCase.client, '아자차');
  assert.equal(newCase.clientContact, '010-0000-0002');
  assert.equal(newCase.opponent, '카타파');
  assert.equal(newCase.collaboration, '청평 협업');
  assert.equal(newCase.manager, '홍길동');
  assert.equal(newCase.managerOrg, '가상법무법인');
  assert.equal(newCase.managerContact, '02-000-0000');
  assert.deepEqual(newCase.retainer, {
    amount: 3300000,
    date: '2026-10-18',
    successFee: '기소 시 200만원',
    successFeeAmount: 2000000,
    paidAmount: 1100000,
    successFeeCollected: 0,
  });
  assert.equal(newCase.timeline.length, 1);
  assert.deepEqual(newCase.timeline[0], {
    id: `cl:${b.batchId}:nc1:memo`,
    date: TODAY,
    content: '신건 등록 메모',
    detail: '고소장 초안 검토 완료',
    activityType: 'other',
    claude: { batchId: b.batchId, itemId: 'nc1', fp },
  });
  assert.deepEqual(newCase.claude, { batchId: b.batchId, itemId: 'nc1', fp });
  assert.deepEqual(guard, { batchId: b.batchId, mode: 'create', items: [{ itemId: 'nc1', fp }] });
});

test('case.create: 스키마 검증(필수값, 미허용 필드, cmCaseId 금지, 2000자 제한, retainer·종결 규칙)', () => {
  const long = '가'.repeat(MAX_TEXT_LENGTH + 1);
  const items = [
    createItem({ title: '' }, { id: 'e1' }),
    createItem({ cmCaseId: 'c1000000000001' }, { id: 'e2' }),
    createItem({ type: '없는분류' }, { id: 'e3' }),
    createItem({ status: '보류' }, { id: 'e4' }),
    createItem({ unknownField: 'x' }, { id: 'e5' }),
    createItem({ memo: long }, { id: 'e6' }),
    createItem({ retainer: '330만원' }, { id: 'e7' }),
    createItem({ retainer: { amount: -100 } }, { id: 'e8' }),
    createItem({ retainer: { amount: '330만원' } }, { id: 'e9' }),
    createItem({ retainer: { date: '2026-02-30' } }, { id: 'e10' }),
    createItem({ retainer: { extra: 1 } }, { id: 'e11' }),
    createItem({ closeResult: '승소' }, { id: 'e12' }), // 진행중인데 종결 결과
    createItem({ status: '종결', closeResult: '없는결과' }, { id: 'e13' }),
    createItem({ status: '종결', closedDate: '2026.10.18' }, { id: 'e14' }),
  ];
  const report = validateBatch(batchOf(items), makeExistingCases(), null, { today: TODAY });
  const msg = (id) => report.items.find((r) => r.id === id).errors.join(' ');
  for (const r of report.items) assert.equal(r.status, 'error', `${r.id} should be error`);
  assert.match(msg('e1'), /필수 값 없음: title/);
  assert.match(msg('e2'), /cmCaseId를 넣을 수 없음/);
  assert.match(msg('e3'), /type은/);
  assert.match(msg('e4'), /status는/);
  assert.match(msg('e5'), /알 수 없는 필드: unknownField/);
  assert.match(msg('e6'), /글자 수 초과/);
  assert.match(msg('e7'), /retainer는/);
  assert.match(msg('e8'), /0 이상의 정수/);
  assert.match(msg('e9'), /0 이상의 정수/);
  assert.match(msg('e10'), /날짜 형식 오류/);
  assert.match(msg('e11'), /retainer에 알 수 없는 필드.*extra/);
  assert.match(msg('e12'), /종결 정보.*'종결'일 때만/);
  assert.match(msg('e13'), /closeResult는/);
  assert.match(msg('e14'), /날짜 형식 오류/);
});

test('case.create: 중복 경고(동일 사건번호, 동일 사건명, 동일 의뢰인+상대방, 묶음 내 중복)는 기본 선택 해제된다', () => {
  const cases = makeExistingCases();
  const report = validateBatch(batchOf([
    // 1. 기존 사건과 같은 사건번호 (진행중)
    createItem({ title: '다른 사건명 1', caseNumber: '2026가단 10000' }, { id: 'w-num' }),
    // 2. 기존 종결 사건과 같은 사건번호도 경고
    createItem({ title: '다른 사건명 2', caseNumber: '2025가합90000' }, { id: 'w-closed-num' }),
    // 3. 기존 진행중 사건과 같은 사건명 (공백 무시)
    createItem({ title: '가나다  물품대금', client: '새의뢰인' }, { id: 'w-title' }),
    // 4. 기존 진행중 사건과 같은 의뢰인+상대방
    createItem({ title: '전혀 다른 제목', client: '가나다', opponent: '라마바' }, { id: 'w-parties' }),
    // 5. 기존 종결 사건과 같은 사건명·당사자는 경고하지 않음 (진행중 사건 기준)
    createItem({ title: '사바아 자문', client: '사바아', opponent: '자차카', caseNumber: '' }, { id: 'ok-closed' }),
    // 6. 의뢰인만 같고 상대방이 다르면 경고하지 않음
    createItem({ title: '가나다 임대차 보증금', client: '가나다', opponent: '새상대방' }, { id: 'ok-client-only' }),
    // 7. 같은 묶음 안에서 중복 신건 (첫 건은 정상, 두 번째 건은 경고)
    createItem({ title: '묶음 안 신건', caseNumber: '2026가단77777' }, { id: 'ok-first' }),
    createItem({ title: '묶음 안 신건 2', caseNumber: '2026가단77777' }, { id: 'w-dup-num' }),
    createItem({ title: '묶음 안 신건', client: '새사람' }, { id: 'w-dup-title' }),
    // 8. 종결 상태로 신건 등록
    createItem({ title: '이미 종결된 사건', status: '종결', closeResult: '조정·화해', closedDate: '2026-10-15' }, { id: 'w-status-closed' }),
    // 9. 근거 없음
    createItem({ title: '근거 없는 신건', basis: '' }, { id: 'w-basis' }),
  ]), cases, null, { today: TODAY });

  const byId = (id) => report.items.find((r) => r.id === id);
  assert.equal(byId('w-num').status, 'warn');
  assert.match(byId('w-num').warnings.join(' '), /같은 사건번호/);
  assert.equal(byId('w-closed-num').status, 'warn');
  assert.match(byId('w-closed-num').warnings.join(' '), /같은 사건번호.*종결/);
  assert.equal(byId('w-title').status, 'warn');
  assert.match(byId('w-title').warnings.join(' '), /같은 사건명의 진행중 사건/);
  assert.equal(byId('w-parties').status, 'warn');
  assert.match(byId('w-parties').warnings.join(' '), /같은 의뢰인·상대방\(가나다 \/ 라마바\)의 진행중 사건/);
  assert.equal(byId('ok-closed').status, 'ok');
  assert.equal(byId('ok-client-only').status, 'ok');
  assert.equal(byId('ok-first').status, 'ok');
  assert.equal(byId('w-dup-num').status, 'warn');
  assert.match(byId('w-dup-num').warnings.join(' '), /같은 묶음 안에 같은 사건번호/);
  assert.equal(byId('w-dup-title').status, 'warn');
  assert.match(byId('w-dup-title').warnings.join(' '), /같은 묶음 안에 같은 내용/);
  assert.equal(byId('w-status-closed').status, 'warn');
  assert.match(byId('w-status-closed').warnings.join(' '), /종결 상태로 신건/);
  assert.equal(byId('w-basis').status, 'warn');
  assert.match(byId('w-basis').warnings.join(' '), /근거\(basis\) 없음/);

  // 기본 선택은 ok 항목만 (경고는 기본 선택 해제)
  assert.deepEqual(defaultSelectedIds(report), ['ok-closed', 'ok-client-only', 'ok-first']);
});

test('case.create: 멱등성(반영 기록 · 생성 사건 표시 · 묶음 id 재사용 오류 · 다음 날 재붙여넣기)', () => {
  const b = batchOf([createItem({ caseNumber: '2026가합30000', memo: '초기 메모' })], '261018-1000-idem');
  const existing = makeExistingCases();
  const [planned] = planCaseCreates(b, existing, ['nc1'], { today: TODAY });
  const ledger = buildLedgerPatch(b.batchId, { nc1: { fp: planned.fp, caseId: planned.caseId } }, '2026-10-18T10:00:00Z');
  const withCreated = [...existing, planned.newCase];

  // 1. 반영 기록만 있어도(사용자가 생성된 사건을 지웠더라도) 이미 반영됨 → 재생성 방지
  const rLedger = validateBatch(b, existing, ledger, { today: TODAY });
  assert.equal(rLedger.items[0].status, 'applied');
  assert.deepEqual(planCaseCreates(b, existing, ['nc1'], { today: TODAY, ledger }), []);

  // 2. 생성된 사건이 목록에 있으면 반영 기록이 없어도 이미 반영됨
  assert.ok(findCreatedClaudeCase(withCreated, b.batchId, 'nc1'));
  const rCase = validateBatch(b, withCreated, null, { today: TODAY });
  assert.equal(rCase.items[0].status, 'applied');
  assert.deepEqual(planCaseCreates(b, withCreated, ['nc1'], { today: TODAY }), []);

  // 3. 다음 날 같은 묶음을 다시 넣어도(memo 포함) 지문이 같아 이미 반영됨
  const rNextDay = validateBatch(b, withCreated, ledger, { today: '2026-10-25' });
  assert.equal(rNextDay.items[0].status, 'applied');

  // 4. 같은 batchId + itemId 로 내용(사건번호 포함)이 달라지면 묶음 id 재사용 오류
  const changedCaseNo = batchOf([createItem({ caseNumber: '2026가합30001', memo: '초기 메모' })], b.batchId);
  assert.notEqual(
    itemFingerprint(normalizeItem(b.items[0], { today: TODAY }).norm),
    itemFingerprint(normalizeItem(changedCaseNo.items[0], { today: TODAY }).norm),
  );
  const rReused = validateBatch(changedCaseNo, existing, ledger, { today: TODAY });
  assert.equal(rReused.items[0].status, 'error');
  assert.match(rReused.items[0].errors.join(' '), /묶음 id 재사용/);
  assert.deepEqual(planCaseCreates(changedCaseNo, existing, ['nc1'], { today: TODAY, ledger }), []);
});

test('case.create: 화면에서 정상으로 본 뒤 그 사이 중복 사건이 생기면(ok → warn) 반영을 건너뛴다', () => {
  const b = batchOf([createItem({ title: '아자차 신건', caseNumber: '2026가단88888' })]);
  const before = makeExistingCases();
  const seen = { nc1: validateBatch(b, before, null, { today: TODAY }).items[0].status };
  assert.equal(seen.nc1, 'ok');

  const after = [...before, { id: 'c999', title: '다른 기기에서 먼저 등록', status: '진행중', caseNumber: '2026가단88888' }];
  assert.deepEqual(planCaseCreates(b, after, ['nc1'], { today: TODAY, seen }), []);
  assert.equal(planCaseCreates(b, after, ['nc1'], { today: TODAY, seen: { nc1: 'warn' } }).length, 1);
});

test('case.create: 저장 순간 보호(claudeGuard)와 caseWriter·로컬 브리지 스냅샷 연동', async () => {
  const b = batchOf([createItem({
    title: '아자차 임대차 분쟁',
    type: '민사',
    court: '가상지방법원',
    caseNumber: '2026가단40000',
    client: '아자차',
    opponent: '카타파',
  })]);
  const [planned] = planCaseCreates(b, makeExistingCases(), ['nc1'], { today: TODAY });
  const guardedDiff = { ...diffCase({ id: planned.caseId }, planned.newCase), claude: planned.guard };

  // 1. 서버에 문서 없고 반영 기록도 없으면 생성 허용
  const fresh = resolveClaudeGuard(null, guardedDiff, { skipItemIds: [] });
  assert.deepEqual(fresh.applied, ['nc1']);
  assert.deepEqual(fresh.skipped, []);
  assert.deepEqual(claudeLedgerEntries(planned.guard, fresh.applied, fresh.skipped, planned.caseId), {
    nc1: { fp: planned.fp, caseId: planned.caseId },
  });

  // 2. 반영 기록에 이미 있으면 생성 건너뜀(지운 사건을 되살리지 않음)
  const inLedger = resolveClaudeGuard(null, guardedDiff, { skipItemIds: ['nc1'] });
  assert.deepEqual(inLedger.applied, []);
  assert.deepEqual(inLedger.skipped, [{ itemId: 'nc1', reason: 'ledger' }]);
  assert.deepEqual(claudeLedgerEntries(planned.guard, inLedger.applied, inLedger.skipped, planned.caseId), {});

  // 3. 다른 기기에서 이미 생성해 수정한 사건이 서버에 있으면 덮어쓰지 않음
  const editedOnOtherDevice = { ...planned.newCase, title: '다른 기기에서 수정한 사건명' };
  const present = resolveClaudeGuard(editedOnOtherDevice, guardedDiff, { skipItemIds: [] });
  assert.deepEqual(present.applied, []);
  assert.deepEqual(present.skipped, [{ itemId: 'nc1', reason: 'present' }]);
  assert.deepEqual(applyCaseDiff(editedOnOtherDevice, guardedDiff), editedOnOtherDevice);
  assert.deepEqual(claudeLedgerEntries(planned.guard, present.applied, present.skipped, planned.caseId), {
    nc1: { fp: planned.fp, caseId: planned.caseId },
  });

  // 4. caseWriter 경로로 제출하면 즉시 overlay 와 로컬 브리지 스냅샷에 새 사건(cmCaseId)이 포함된다
  const writer = createCaseWriter({
    commit: async () => ({ result: 'created', committedDiff: { set: {}, arrays: {} } }),
  });
  const submitWork = writer.submit(planned.caseId, guardedDiff, { newCase: planned.newCase });
  const visibleImmediately = writer.overlay(makeExistingCases());
  assert.ok(visibleImmediately.some((c) => c.id === planned.caseId));
  const snap = buildBridgeSnapshot({ cases: visibleImmediately, today: TODAY });
  const snapCase = snap.cases.find((c) => c.cmCaseId === planned.caseId);
  assert.ok(snapCase);
  assert.equal(snapCase.title, '아자차 임대차 분쟁');
  assert.equal(snapCase.caseNumber, '2026가단40000');
  assert.equal(snapCase.client, '아자차');
  assert.equal(snapCase.opponent, '카타파');
  assert.equal(snapCase.court, '가상지방법원');
  assert.equal(snapCase.status, '진행중');

  const commitRes = await submitWork;
  assert.equal(commitRes, 'created');
  // 서버 스냅샷에 다른 기기 수정본이 도착하면 reconcile 로 정리되고 수정본을 덮어쓰지 않는다
  const serverAfter = [...makeExistingCases(), editedOnOtherDevice];
  assert.equal(writer.reconcile(serverAfter), true);
  assert.equal(writer.overlay(serverAfter).find((c) => c.id === planned.caseId).title, '다른 기기에서 수정한 사건명');
  writer.dispose();
});

test('case.create: 일부 일치 사건번호 경고, 대시(—) 사건번호 무경고, 혼합 묶음(신건+기존사건+위임) 분리 계획', () => {
  const cases = [
    ...makeExistingCases(),
    {
      id: 'c1000000000004',
      title: '원심 포함 사건',
      type: '민사',
      status: '진행중',
      client: '하갸냐',
      opponent: '댜랴먀',
      court: '가상고등법원',
      caseNumber: '2027나100 (원심 2026가단55555)',
      hearings: [], timeline: [], memos: [], documents: [], todos: [], briefs: [],
    },
  ];
  const b = batchOf([
    createItem({ title: '일부 일치 테스트', caseNumber: '2026가단55555' }, { id: 'p-partial' }),
    createItem({ title: '사건번호 대시 신건', caseNumber: '—' }, { id: 'p-dash' }),
    { id: 'p-todo', cmCaseId: 'c1000000000001', caseNumber: '2026가단10000', op: 'todo', text: '기존 사건 할 일', basis: '가공' },
    { id: 'p-dlg', op: 'delegated', text: '직원 위임 업무', basis: '가공' },
  ], '261018-1100-mix');

  const report = validateBatch(b, cases, null, { today: TODAY, journalEntries: {} });
  const byId = (id) => report.items.find((r) => r.id === id);
  assert.equal(byId('p-partial').status, 'warn');
  assert.match(byId('p-partial').warnings.join(' '), /비슷한 사건번호/);
  assert.equal(byId('p-dash').status, 'ok');
  assert.equal(byId('p-todo').status, 'ok');
  assert.equal(byId('p-dlg').status, 'ok');
  assert.deepEqual(report.groups.map((g) => g.key), ['create', 'case:c1000000000001', 'journal']);

  const allIds = ['p-partial', 'p-dash', 'p-todo', 'p-dlg'];
  const createPlan = planCaseCreates(b, cases, allIds, { today: TODAY, journalEntries: {} });
  const casePlan = planBatch(b, cases, allIds, { today: TODAY, journalEntries: {} });
  const journalPlan = planJournalItems(b, cases, allIds, { today: TODAY, journalEntries: {} });

  assert.deepEqual(createPlan.map((c) => c.itemId), ['p-partial', 'p-dash']);
  assert.equal(createPlan[1].newCase.caseNumber, ''); // '—' 는 빈 문자열로 저장
  assert.deepEqual(casePlan.flatMap((c) => c.itemIds), ['p-todo']);
  assert.deepEqual(journalPlan.items.map((i) => i.itemId), ['p-dlg']);
});

