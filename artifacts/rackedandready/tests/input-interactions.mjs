import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const baseUrl = process.env.INPUT_TEST_BASE_URL ?? 'http://localhost:80';
const chromiumPath = process.env.CHROMIUM_PATH ?? '/repl/tools/bin/chromium';
const portServer = createServer();
await new Promise((resolve, reject) => {
  portServer.once('error', reject);
  portServer.listen(0, '127.0.0.1', resolve);
});
const debugPort = portServer.address().port;
await new Promise((resolve) => portServer.close(resolve));
const profileDir = mkdtempSync(join(tmpdir(), 'racked-ready-input-tests-'));

const browser = spawn(chromiumPath, [
  '--headless=new',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--disable-gpu',
  `--remote-debugging-port=${debugPort}`,
  '--remote-allow-origins=*',
  `--user-data-dir=${profileDir}`,
  'about:blank',
], { stdio: 'ignore' });

let socket;
try {
  let version;
  for (let i = 0; i < 60; i++) {
    try {
      version = await fetch(`http://127.0.0.1:${debugPort}/json/version`).then((r) => r.json());
      break;
    } catch {
      await delay(200);
    }
  }
  assert.ok(version, `Could not start Chromium at ${chromiumPath}`);

  const targetUrl = `${baseUrl}/settings`;
  const target = await fetch(
    `http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(targetUrl)}`,
    { method: 'PUT' },
  ).then((r) => r.json());
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

  let nextId = 0;
  const pending = new Map();
  const consoleErrors = [];
  const badResponses = [];
  const failedRequests = [];
  const requestUrls = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const resolve = pending.get(message.id);
      pending.delete(message.id);
      resolve(message);
    }
    if (message.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(message.params.exceptionDetails.text);
    }
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      consoleErrors.push(message.params.entry.text);
    }
    if (message.method === 'Network.responseReceived') {
      const response = message.params.response;
      if (response.status >= 400) badResponses.push(`${response.status} ${response.url}`);
    }
    if (message.method === 'Network.requestWillBeSent') {
      requestUrls.set(message.params.requestId, message.params.request.url);
    }
    if (message.method === 'Network.loadingFailed' && message.params.errorText !== 'net::ERR_ABORTED') {
      failedRequests.push(`${message.params.errorText} ${requestUrls.get(message.params.requestId) ?? message.params.requestId}`);
    }
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, (message) => {
      if (message.error) reject(new Error(message.error.message));
      else resolve(message);
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (response.result.exceptionDetails) {
      throw new Error(response.result.exceptionDetails.text);
    }
    return response.result.result?.value;
  };
  const waitFor = async (expression, description) => {
    for (let i = 0; i < 80; i++) {
      if (await evaluate(expression)) return;
      await delay(150);
    }
    throw new Error(`Timed out waiting for ${description}`);
  };
  const visible = (selector) => `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0})()`;
  const click = async (selector) => {
    await waitFor(visible(selector), selector);
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',inline:'center'})`);
    await delay(80);
    const point = await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
    await delay(180);
  };
  const typeInto = async (selector, text) => {
    await click(selector);
    await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.focus();e.select()})()`);
    await send('Input.insertText', { text });
    await waitFor(
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e?.value===${JSON.stringify(text)}&&document.activeElement===e})()`,
      `${selector} to accept text and retain focus`,
    );
    return evaluate(`JSON.stringify({value:document.querySelector(${JSON.stringify(selector)}).value,focused:document.activeElement===document.querySelector(${JSON.stringify(selector)})})`);
  };
  const navigate = async (path, selector) => {
    await send('Page.navigate', { url: `${baseUrl}${path}` });
    await waitFor(`location.pathname===${JSON.stringify(path)}&&(${visible(selector)})`, `${path} ${selector}`);
  };
  const chooseOption = async (label) => {
    const point = await evaluate(`(()=>{const e=[...document.querySelectorAll('[role="option"]')].find(x=>x.innerText.trim()===${JSON.stringify(label)});if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    assert.ok(point, `Dropdown option "${label}" was not rendered`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
    await delay(250);
  };
  const press = async (key, code, keyCode) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode });
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
  await delay(1500);

  const clubName = JSON.parse(await typeInto('[data-testid="input-club-name"]', 'Regression Club'));
  assert.equal(clubName.value, 'Regression Club');
  const cleaningStandard = JSON.parse(await typeInto('[data-testid="input-cleaning-standard"]', 'Use a clean towel'));
  assert.equal(cleaningStandard.value, 'Use a clean towel');
  await click('[data-testid="button-add-staff"]');
  const staffName = JSON.parse(await typeInto('[data-testid="input-staff-name"]', 'Regression Staff Name'));
  assert.equal(staffName.value, 'Regression Staff Name');
  assert.equal(staffName.focused, true);
  await click('[data-testid="select-staff-role"]');
  await waitFor(`document.querySelectorAll('[role="option"]').length===3`, 'staff role options');
  await chooseOption('Supervisor');
  assert.match(await evaluate(`document.querySelector('[data-testid="select-staff-role"]').innerText`), /Supervisor/);
  assert.ok(await evaluate(`!!document.querySelector('[data-testid="input-staff-email"]')`));
  console.log('PASS staff dialog typing and Radix role selection');

  await navigate('/tee-sheet', '[data-testid="input-paste"]');
  const teeRows = 'Player\tTime\tMember #\nRegression Player\t7:15 AM\t1042';
  const paste = JSON.parse(await typeInto('[data-testid="input-paste"]', teeRows));
  assert.equal(paste.value, teeRows);
  assert.equal(paste.focused, true);
  await click('[data-testid="button-parse-paste"]');
  await waitFor(visible('[data-testid="select-map-playerName"]'), 'tee-sheet column mapping');
  await click('[data-testid="select-map-playerName"]');
  await waitFor(`document.querySelectorAll('[role="option"]').length>=3`, 'tee-sheet mapping options');
  await chooseOption('Time');
  assert.match(await evaluate(`document.querySelector('[data-testid="select-map-playerName"]').innerText`), /Time/);
  console.log('PASS tee-sheet textarea typing, focus, and mapping dropdown');

  await navigate('/reports', '[data-testid="button-new-report"]');
  await click('[data-testid="button-new-report"]');
  const note = JSON.parse(await typeInto('[data-testid="input-report-note"]', 'Regression report note'));
  assert.equal(note.value, 'Regression report note');
  assert.equal(note.focused, true);
  console.log('PASS report dialog typing and focus');

  await navigate('/registry', '[data-testid="input-registry-search"]');
  const search = JSON.parse(await typeInto('[data-testid="input-registry-search"]', 'Regression search'));
  assert.equal(search.value, 'Regression search');
  assert.equal(search.focused, true);
  await click('[data-testid="button-add-bag"]');
  const bagName = JSON.parse(await typeInto('[data-testid="input-bag-name"]', 'Regression Member'));
  assert.equal(bagName.value, 'Regression Member');
  assert.equal(bagName.focused, true);
  console.log('PASS registry search and add-bag dialog typing');

  await navigate('/racked-ai', '[data-testid="input-question"]');
  const question = JSON.parse(await typeInto('[data-testid="input-question"]', 'Regression AI question'));
  assert.equal(question.value, 'Regression AI question');
  assert.equal(question.focused, true);
  await delay(5200);
  assert.equal(
    await evaluate(`JSON.stringify({value:document.querySelector('[data-testid="input-question"]').value,focused:document.activeElement===document.querySelector('[data-testid="input-question"]')})`),
    JSON.stringify({ value: 'Regression AI question', focused: true }),
  );
  const warningMinutes = JSON.parse(await typeInto('[data-testid="input-warning-minutes"]', '45'));
  assert.equal(warningMinutes.value, '45');
  console.log('PASS Racked AI text and numeric preference inputs');

  await navigate('/pull-list', '[data-testid="input-search"]');
  const pullSearch = JSON.parse(await typeInto('[data-testid="input-search"]', 'Regression pull search'));
  assert.equal(pullSearch.value, 'Regression pull search');
  await click('[data-testid="button-request-bag"]');
  const bagSearch = JSON.parse(await typeInto('[data-testid="input-bag-search"]', 'Regression bag search'));
  const requestLocation = JSON.parse(await typeInto('[data-testid="input-request-location"]', 'Regression delivery location'));
  assert.equal(bagSearch.value, 'Regression bag search');
  assert.equal(requestLocation.value, 'Regression delivery location');
  console.log('PASS request-bag dialog search and delivery fields');
  await navigate('/pull-list', '[data-testid="input-search"]');
  await click('[data-testid="filter-to_pull"]');
  await click('[data-testid="select-pull-sort"]');
  await waitFor(`document.querySelectorAll('[role="option"]').length===3`, 'pull-list sort options');
  await chooseOption('Number Bags');
  assert.match(await evaluate(`document.querySelector('[data-testid="select-pull-sort"]').innerText`), /Number Bags/);
  console.log('PASS pull-list search and sort selection');

  await navigate('/activity', '[data-testid="input-activity-search"]');
  const activitySearch = JSON.parse(await typeInto('[data-testid="input-activity-search"]', 'Regression activity search'));
  assert.equal(activitySearch.value, 'Regression activity search');
  await click('[data-testid="select-action"]');
  await waitFor(`document.querySelectorAll('[role="option"]').length>0`, 'activity action options');
  await chooseOption('All actions');
  assert.match(await evaluate(`document.querySelector('[data-testid="select-action"]').innerText`), /All actions/);
  console.log('PASS activity search and action filter');

  await navigate('/kiosk', '[data-testid="input-kiosk-search"]');
  const kioskSearch = JSON.parse(await typeInto('[data-testid="input-kiosk-search"]', 'Regression kiosk search'));
  assert.equal(kioskSearch.value, 'Regression kiosk search');
  console.log('PASS kiosk search typing and focus');

  await navigate('/staff-sign-in', '[data-testid="input-staff-signin-name"]');
  const accessName = JSON.parse(await typeInto('[data-testid="input-staff-signin-name"]', 'Regression Attendant'));
  const accessPin = JSON.parse(await typeInto('[data-testid="input-staff-signin-pin"]', '1234'));
  const accessCode = JSON.parse(await typeInto('[data-testid="input-staff-signin-code"]', 'ClubCode123'));
  assert.equal(accessName.value, 'Regression Attendant');
  assert.equal(accessPin.value, '1234');
  assert.equal(accessCode.value, 'ClubCode123');
  console.log('PASS staff sign-in name, PIN, and club-code fields');

  await navigate('/bag-room-map', '[data-testid="input-map-search"]');
  const mapSearch = JSON.parse(await typeInto('[data-testid="input-map-search"]', 'Regression map search'));
  assert.equal(mapSearch.value, 'Regression map search');
  assert.equal(mapSearch.focused, true);
  await click('[data-testid="button-mode-edit"]');
  const rackName = JSON.parse(await typeInto('[data-testid="input-rack-name-A1"]', 'Regression Rack'));
  assert.equal(rackName.value, 'Regression Rack');
  assert.equal(rackName.focused, true);
  await click('[data-testid="select-style-A1"]');
  await press('ArrowDown', 'ArrowDown', 40);
  await press('Enter', 'Enter', 13);
  assert.equal(await evaluate(`document.querySelector('[data-testid="select-style-A1"]').value`), 'rowcol');
  console.log('PASS native rack-layout dropdown selection');

  await click('[data-testid="input-rows-A1"]');
  await evaluate(`document.querySelector('[data-testid="input-rows-A1"]').select()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
  await waitFor(`document.querySelector('[data-testid="input-rows-A1"]').value===''`, 'numeric editor to retain a blank draft while editing');
  await send('Input.insertText', { text: '12' });
  await waitFor(`document.querySelector('[data-testid="input-rows-A1"]').value==='12'`, 'numeric editor to accept 12 after clearing');
  assert.equal(await evaluate(`document.activeElement.dataset.testid`), 'input-rows-A1');
  console.log('PASS bag-room search, rack name, and clear-then-type numeric editing');

  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await navigate('/settings', '[data-testid="button-add-staff"]');
  await click('[data-testid="button-add-staff"]');
  const phoneName = JSON.parse(await typeInto('[data-testid="input-staff-name"]', 'Phone Staff Name'));
  assert.equal(phoneName.value, 'Phone Staff Name');
  assert.equal(phoneName.focused, true);
  await click('[data-testid="select-staff-role"]');
  await chooseOption('Admin');
  assert.match(await evaluate(`document.querySelector('[data-testid="select-staff-role"]').innerText`), /Admin/);
  console.log('PASS mobile staff dialog typing and role selection');

  await press('Escape', 'Escape', 27);
  const noOverflow = async (label) => {
    const size = await evaluate(`({page:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth})`);
    assert.ok(size.page <= size.viewport + 1, `${label}: ${size.page}px exceeds ${size.viewport}px`);
  };
  const dialogFits = async () => {
    const size = await evaluate(`(()=>{const d=document.querySelector('[data-testid="dialog-report"]'),r=d.getBoundingClientRect();return{scroll:d.scrollWidth,width:d.clientWidth,left:r.left,right:r.right,viewport:innerWidth}})()`);
    assert.ok(size.scroll <= size.width + 1, `Report content overflows: ${JSON.stringify(size)}`);
    assert.ok(size.left >= 0 && size.right <= size.viewport, 'Report must stay within the phone viewport');
  };
  await navigate('/kiosk', '[data-testid="kiosk-home-report"]');
  await noOverflow('Phone kiosk');
  const exitRect = await evaluate(`(()=>{const r=document.querySelector('[data-testid="button-exit-kiosk"]').getBoundingClientRect();return{right:r.right,viewport:innerWidth}})()`);
  assert.ok(exitRect.right <= exitRect.viewport, 'Supervisor exit must not be clipped');
  console.log('PASS phone kiosk header and document fit');
  await click('[data-testid="kiosk-home-report"]');
  await waitFor(visible('[data-testid="dialog-report"]'), 'kiosk report dialog');
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="button-type-cleaning"]')`), false, 'Demo kiosk must also hide supervisor complaints');
  await dialogFits();
  await press('Escape', 'Escape', 27);
  await waitFor(`!document.querySelector('[data-testid="dialog-report"]')`, 'report closing animation');
  await click('[data-testid="button-exit-kiosk"]');
  await waitFor(visible('[data-testid="button-confirm-exit"]'), 'protected kiosk exit');
  assert.equal(await evaluate(`fetch('/api/workspace').then(r=>r.json()).then(w=>w.demo)`), true, 'Exit test may change only the isolated demo session');
  await click('[data-testid="button-confirm-exit"]');
  await waitFor(`location.pathname==='/overview'&&!!document.querySelector('[data-testid="kpi-to-pull"]')`, 'exit to Overview');
  console.log('PASS kiosk-specific reporting and exit to Overview');
  await click('[data-testid="button-overview-report"]');
  await waitFor(visible('[data-testid="dialog-report"]'), 'overview report dialog');
  await dialogFits();
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="button-type-cleaning"]')`), true, 'Normal demo supervisor retains cleaning complaints');
  await press('Escape', 'Escape', 27);
  console.log('PASS phone report dialog fit and normal supervisor permissions');
  await send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
  await navigate('/cleaning', '[data-testid^="card-task-"]');
  await noOverflow('Tablet cleaning');
  const overlap = await evaluate(`(()=>{for(const c of document.querySelectorAll('[data-testid^="card-task-"]')){const n=c.querySelector('[data-testid^="text-name-"]'),s=[...c.querySelectorAll('span')].find(x=>x.textContent==='Returned');if(!n||!s)continue;const a=n.getBoundingClientRect(),b=s.getBoundingClientRect();if(a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)return true}return false})()`);
  assert.equal(overlap, false, 'Task status must not overlap its bag name');
  console.log('PASS tablet task-card wrapping and document fit');

  await delay(500);
  assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join(' | ')}`);
  const serverErrors = badResponses.filter((entry) => entry.startsWith('5'));
  assert.deepEqual(serverErrors, [], `HTTP 5xx responses: ${serverErrors.join(' | ')}`);
  console.log(`Checked browser/network errors: ${consoleErrors.length} console errors, ${badResponses.length} HTTP 4xx/5xx responses, ${failedRequests.length} failed requests`);
  if (badResponses.length || failedRequests.length) {
    console.log(JSON.stringify({ badResponses, failedRequests }, null, 2));
  }
  console.log('All input and responsive checks passed. Forms were left unsubmitted; only isolated-demo kiosk exit was exercised.');
} finally {
  socket?.close();
  const exited = browser.exitCode !== null
    ? Promise.resolve()
    : new Promise((resolve) => browser.once('exit', resolve));
  browser.kill('SIGTERM');
  await Promise.race([exited, delay(1500)]);
  rmSync(profileDir, { recursive: true, force: true });
}
