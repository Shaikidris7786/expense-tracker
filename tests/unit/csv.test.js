import test from 'node:test';
import assert from 'node:assert/strict';
import { CSV_HEADER, toCSV, parseCSV } from '../../src/csv.js';

const H = CSV_HEADER;

test('header constant', () => {
  assert.equal(H, 'date,kind,category,amount,avoidable,note,paidWith');
});

test('toCSV sorts by date then createdAt, formats amount and avoidable', () => {
  const entries = [
    { id: 'c', date: '2026-12-02', kind: 'earning', category: 'Salary', amount: 5000000, avoidable: false, note: '', createdAt: 1 },
    { id: 'b', date: '2026-12-01', kind: 'spend', category: 'Food', amount: 125050, avoidable: true, note: 'x', createdAt: 5 },
    { id: 'a', date: '2026-12-01', kind: 'spend', category: 'Food', amount: 50000, avoidable: false, note: '', createdAt: 2 },
  ];
  assert.equal(
    toCSV(entries),
    `${H}\n2026-12-01,spend,Food,500,no,,\n2026-12-01,spend,Food,1250.50,yes,x,\n2026-12-02,earning,Salary,50000,no,,\n`,
  );
});

test('toCSV of nothing is header plus newline', () => {
  assert.equal(toCSV([]), `${H}\n`);
});

test('round trip keeps notes with comma, quote and newline', () => {
  const note = 'a, "b"\nsecond line';
  const entries = [{ id: '1', date: '2026-12-01', kind: 'spend', category: 'Food', amount: 12345, avoidable: true, note, createdAt: 1 }];
  const { rows, errors } = parseCSV(toCSV(entries));
  assert.deepEqual(errors, []);
  assert.equal(rows.length, 1);
  assert.deepEqual(
    { ...rows[0], line: undefined },
    { line: undefined, date: '2026-12-01', kind: 'spend', category: 'Food', amount: 12345, avoidable: true, note, paidWith: '' },
  );
});

test('7-column round trip keeps paidWith for card spends and cardbill rows', () => {
  const entries = [
    { id: '1', date: '2026-12-01', kind: 'spend', category: 'Food', amount: 12345, avoidable: false, note: 'dinner', paidWith: 'HDFC', createdAt: 1 },
    { id: '2', date: '2026-12-02', kind: 'cardbill', category: 'HDFC', amount: 50000, avoidable: false, note: '', createdAt: 2 },
    { id: '3', date: '2026-12-03', kind: 'spend', category: 'Food', amount: 100, avoidable: false, note: '', createdAt: 3 },
  ];
  const text = toCSV(entries);
  assert.equal(text.split('\n')[0], H);
  const { rows, errors } = parseCSV(text);
  assert.deepEqual(errors, []);
  assert.deepEqual(
    rows.map(({ line, ...r }) => r),
    [
      { date: '2026-12-01', kind: 'spend', category: 'Food', amount: 12345, avoidable: false, note: 'dinner', paidWith: 'HDFC' },
      { date: '2026-12-02', kind: 'cardbill', category: 'HDFC', amount: 50000, avoidable: false, note: '', paidWith: '' },
      { date: '2026-12-03', kind: 'spend', category: 'Food', amount: 100, avoidable: false, note: '', paidWith: '' },
    ],
  );
});

test('6-column legacy CSV (no paidWith column) imports every row with paidWith empty', () => {
  const text = 'date,kind,category,amount,avoidable,note\n2026-12-01,spend,Food,10,no,tea\n2026-12-02,earning,Salary,20,no,\n';
  const { rows, errors } = parseCSV(text);
  assert.deepEqual(errors, []);
  assert.deepEqual(rows.map((r) => r.paidWith), ['', '']);
});

test('cardbill is an accepted kind; the kind error lists it', () => {
  const ok = parseCSV(`${H}\n2026-12-01,cardbill,HDFC,500,no,,`);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.rows[0].kind, 'cardbill');
  const bad = parseCSV(`${H}\n2026-12-01,gift,Food,10,no,,`);
  assert.deepEqual(bad.errors, [{ line: 2, reason: 'kind must be earning, spend, investment, saving, khairat or cardbill' }]);
});

test('handles BOM, CRLF, header case, trailing blank lines, missing note', () => {
  const text = '\uFEFFDate,Kind,Category,Amount,Avoidable,Note\r\n2026-12-01,SPEND, Food ,250,Yes,lunch\r\n2026-12-02,earning,Salary\r\n\r\n\r\n';
  const r = parseCSV(text);
  assert.equal(r.rows.length, 1);
  assert.deepEqual(r.rows[0], { line: 2, date: '2026-12-01', kind: 'spend', category: 'Food', amount: 25000, avoidable: true, note: 'lunch', paidWith: '' });
  assert.deepEqual(r.errors, [{ line: 3, reason: 'expected 5 to 7 columns' }]);
});

test('missing note value and 5-column header', () => {
  const r = parseCSV('date,kind,category,amount,avoidable\n2026-12-01,spend,Food,10,no\n2026-12-01,spend,Food,10,no,');
  assert.deepEqual(r.errors, []);
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].note, '');
  assert.equal(r.rows[1].note, '');
});

test('avoidable values', () => {
  const cases = [['yes', true], ['NO', false], ['true', true], ['False', false], ['1', true], ['0', false], ['', false]];
  for (const [v, want] of cases) {
    const r = parseCSV(`${H}\n2026-12-01,spend,Food,10,${v},`);
    assert.deepEqual(r.errors, [], v);
    assert.equal(r.rows[0].avoidable, want, v);
  }
});

test('avoidable forced false for non-spend rows', () => {
  const r = parseCSV(`${H}\n2026-12-01,earning,Salary,10,yes,\n2026-12-01,investment,Stocks,10,true,`);
  assert.deepEqual(r.rows.map((x) => x.avoidable), [false, false]);
});

test('errors carry physical line numbers and good rows survive', () => {
  const text = [
    H,
    '01/11/2026,spend,Food,10,no,',
    '2026-12-01,gift,Food,10,no,',
    '2026-12-01,spend,Food,abc,no,',
    '2026-12-01,spend,  ,10,no,',
    '2026-12-01,spend,Food,10,no,ok',
  ].join('\n');
  const r = parseCSV(text);
  assert.deepEqual(r.errors, [
    { line: 2, reason: 'date must be YYYY-MM-DD' },
    { line: 3, reason: 'kind must be earning, spend, investment, saving, khairat or cardbill' },
    { line: 4, reason: 'amount must be a positive number with at most 2 decimals' },
    { line: 5, reason: 'category is required' },
  ]);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].line, 6);
});

test('line numbers account for newlines inside quoted notes', () => {
  const text = `${H}\n2026-12-01,spend,Food,10,no,"a\nb\nc"\nbad,spend,Food,10,no,`;
  const r = parseCSV(text);
  assert.equal(r.rows[0].line, 2);
  assert.deepEqual(r.errors, [{ line: 5, reason: 'date must be YYYY-MM-DD' }]);
});

test('wrong header gives one error and no rows', () => {
  const r = parseCSV('when,what\n2026-12-01,spend');
  assert.deepEqual(r.rows, []);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].line, 1);
});

test('empty text gives one header error', () => {
  const r = parseCSV('');
  assert.deepEqual(r.rows, []);
  assert.equal(r.errors.length, 1);
});

test('unterminated quote reports an error at its start line and drops only that record', () => {
  const text = `${H}\n2026-12-01,spend,Food,5,no,ok\n2026-12-02,spend,Food,10,no,"abc\n2026-12-03,spend,Food,20,no,x\n`;
  const r = parseCSV(text);
  assert.deepEqual(r.errors, [{ line: 3, reason: 'unterminated quote' }]);
  assert.deepEqual(r.rows.map((x) => x.line), [2]);
});

test('Excel-style trailing empty header and row cells are ignored', () => {
  const { rows, errors } = parseCSV(`${H},,\n2026-12-01,spend,Food,10,no,tea,,\n2026-12-02,earning,Salary,20,no,,,\n`);
  assert.deepEqual(errors, []);
  assert.deepEqual(rows.map((r) => [r.date, r.note]), [['2026-12-01', 'tea'], ['2026-12-02', '']]);
});

test('trailing non-empty extra cells are still rejected', () => {
  const { rows, errors } = parseCSV(`${H}\n2026-12-01,spend,Food,10,no,tea,HDFC,extra\n`);
  assert.equal(rows.length, 0);
  assert.equal(errors.length, 1);
});

test('round trip keeps saving and khairat rows', () => {
  const entries = [
    { id: '1', date: '2026-12-01', kind: 'saving', category: 'General savings', amount: 50000, avoidable: true, note: 'pot', createdAt: 1 },
    { id: '2', date: '2026-12-02', kind: 'khairat', category: 'Mosque', amount: 1251, avoidable: false, note: '', createdAt: 2 },
  ];
  const { rows, errors } = parseCSV(toCSV(entries));
  assert.deepEqual(errors, []);
  assert.deepEqual(
    rows.map(({ line, ...r }) => r),
    [
      { date: '2026-12-01', kind: 'saving', category: 'General savings', amount: 50000, avoidable: false, note: 'pot', paidWith: '' },
      { date: '2026-12-02', kind: 'khairat', category: 'Mosque', amount: 1251, avoidable: false, note: '', paidWith: '' },
    ],
  );
});

test('saving and khairat kinds parse case-insensitively', () => {
  const r = parseCSV(`${H}\n2026-12-01,SAVING,Pot,10,no,\n2026-12-01,Khairat,Welfare,10,no,`);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.rows.map((x) => x.kind), ['saving', 'khairat']);
});
