const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync('index.html', 'utf8');
const now = new Date('2026-12-20T08:00:00Z');
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
}
const ctx = vm.createContext({ Date: FixedDate });
vm.runInContext(html.slice(html.indexOf('function vietnamToday('), html.indexOf('//SEARCH HELPERS')), ctx);
for (const date of ['3/1/2027', '03/1/2027', '3/01/2027', '03/01/2027', '2027-01-03']) {
  assert.equal(ctx.normalizeWaitingDate(date, now), '03/01/2027');
}
assert.equal(ctx.normalizeWaitingDate('14 ngày', now), '03/01/2027');
assert.equal(ctx.normalizeWaitingDate('14 ngay', now), '03/01/2027');
assert.equal(ctx.normalizeWaitingDate('0 ngày', now), '20/12/2026');
assert.equal(ctx.normalizeWaitingDate('1 ngày', new Date('2026-12-20T17:00:00Z')), '22/12/2026');
assert.equal(ctx.normalizeWaitingDate('29/2/2028', now), '29/02/2028');
for (const invalid of ['31/2/2027', '29/2/2027', '1/13/2027', '0/1/2027', '3/1/27', '-1 ngày', '1.5 ngày', '99999999999999999999 ngày']) {
  assert.equal(ctx.normalizeWaitingDate(invalid, now), null, invalid);
}
const deadline = ctx.normalizeWaitingDate('14 ngày', now);
assert.equal(ctx.daysUntilDeadline(deadline, new Date('2027-01-02T16:59:59Z')), 1);
assert.equal(ctx.daysUntilDeadline(deadline, new Date('2027-01-02T17:00:00Z')), 0);
assert.equal(ctx.daysUntilDeadline(deadline, new Date('2027-01-04T00:00:00Z')), -1);
const result = ctx.parseWaitingLines('id: 1, ngày: 14 ngày, note: x\nid: 2, ngày: 3/1/2027\n|30|3|14 ngày|legacy\nid: 4, ngày: 31/2/2027', new Set(), now);
assert.equal(result.books.length, 3);
assert.equal(result.errors.length, 1);
for (const book of result.books) assert.equal(book.desired_date, deadline);
assert.equal(result.books[2].desired_chapters, 30);

(async () => {
  const nodes = new Map(), messages = [];
  ctx.CFG = {repo:'test', token:'test'};
  ctx.pendingUpdates = new Map(); ctx.pendingTransNotes = new Map();
  ctx.pendingNotes = new Map(); ctx.pendingWaitingUpdates = new Map();
  ctx.waitingList = [{fanqie_id:'10', desired_date:'01/01/2027', desired_chapters:30}];
  ctx.uploadingList = [];
  ctx.document = {getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, {value:'', classList:{remove(){}}});
    return nodes.get(id);
  }};
  ctx.toast = (...args) => messages.push(args);
  ctx.updateSaveBar = ctx.renderWaiting = ctx.renderUploading = () => {};
  let writes = 0;
  ctx.saveWaiting = async patch => { writes++; ctx.waitingList = patch(structuredClone(ctx.waitingList)); };
  vm.runInContext(html.slice(html.indexOf('async function submitInlineUpdates('), html.indexOf('function discardInlineUpdates(')), ctx);
  ctx.pendingWaitingUpdates.set('10', {desired_date:'31/2/2027'});
  await ctx.submitInlineUpdates();
  assert.equal(writes, 0);
  assert.equal(ctx.pendingWaitingUpdates.size, 1);
  assert.match(messages.at(-1)[0], /không hợp lệ/);
  ctx.pendingWaitingUpdates.set('10', {desired_date:'14 ngày'});
  await ctx.submitInlineUpdates();
  assert.equal(writes, 1);
  assert.equal(ctx.waitingList[0].desired_date, '03/01/2027');
  assert.equal(ctx.pendingWaitingUpdates.size, 0);
  ctx.pendingWaitingUpdates.set('10', {desired_date:'4/1/2027'});
  await ctx.submitInlineUpdates();
  assert.equal(ctx.waitingList[0].desired_date, '04/01/2027');
  console.log('PASS: flexible dates, relative deadlines, Vietnam midnight, real-date validation, bulk and inline save');
})().catch(e => { console.error(e); process.exitCode = 1; });
