#!/usr/bin/env node
/* What the admin's scripts (server/.../wwwroot/admin) promise, checked in a browser against the sample of tools/admin-demo.mjs:
   a press that changes something is sent once and always answered, an open page finds its way back after a deploy, a lost connection,
   and the end of the sign-in, and the keyboard keeps its place. It changes the sample, and puts back what it changed.

     node tools/admin-demo.mjs --fill --serve        (in another window)
     node tools/admin-check.mjs [--port 5230] */
import assert from 'node:assert/strict';
import http from 'node:http';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { takeSlot } from './slot.mjs';

const { values: { port } } = parseArgs({ options: { port: { type: 'string', default: '5230' } } });
await takeSlot('admin check');

/* Stands where nginx does. It can be slow, and it answers 502 while the server is away. */
/* slow: how long a press takes; late: how long a page does */
const front = { away: false, slow: 0, late: 0, open: new Set(), posts: 0 };
const proxy = http.createServer((q, a) => {
  if (q.method === 'POST') front.posts++;
  if (front.away) { a.writeHead(502, { 'content-type': 'text/html' }); return a.end('<h1>502 Bad Gateway</h1>'); }
  front.open.add(a); a.on('close', () => front.open.delete(a));
  setTimeout(() => {
    const up = http.request({ host: '127.0.0.1', port, path: q.url, method: q.method, headers: q.headers }, r => { if (!a.destroyed) { a.writeHead(r.statusCode, r.headers); a.flushHeaders(); r.pipe(a); } });
    up.on('error', () => a.destroy()); a.on('close', () => up.destroy()); q.pipe(up);
  }, q.method === 'POST' ? front.slow : front.late);
});
await new Promise(ready => proxy.listen(0, '127.0.0.1', ready));
const base = `http://127.0.0.1:${proxy.address().port}/admin`;
const leave = () => { front.away = true; for (const a of front.open) a.destroy(); };

const browser = await chromium.launch(), context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), page = await context.newPage(), broken = [];
page.on('pageerror', e => broken.push(e.message)); page.setDefaultTimeout(15000);
const at = () => new URL(page.url()).pathname, bar = page.locator('#undo'), open = async path => { await page.goto(base + path); await page.waitForSelector('.row'); };
const says = async (text, where = bar) => { await where.filter({ hasText: text }).waitFor(); }, goes = path => page.waitForFunction(p => location.pathname === p, path);
const signIn = async p => { await p.fill('#token', 'demo'); await p.click('button[type=submit]'); await p.waitForSelector('#desk'); };
const check = async (name, what) => { await what(); assert.deepEqual(broken, []); console.log('ok  ', name); };

let failed = false;
try {
  await page.goto(base); await signIn(page);

  await check('a press is sent once, also when it is pressed twice and one goes on meanwhile', async () => {
    await open('/problems/current'); const ids = await page.locator('#mid .row').evaluateAll(all => all.map(r => r.dataset.id));
    await page.locator('#mid .row').nth(0).click(); await page.waitForSelector('#sheet [data-act=fixed]');
    front.slow = 700; front.posts = 0; await page.locator('#sheet [data-act=fixed]').dblclick(); await page.locator('#mid .row').nth(1).click();
    await goes(`/admin/problems/current/${ids[1]}`); await says(/^Marked fixed.*Undo$/s); assert.equal(at(), `/admin/problems/current/${ids[1]}`); assert.equal(front.posts, 1);
    front.slow = 0; await page.locator('#mid .row').nth(1).click(); await page.keyboard.press('z'); await page.waitForFunction(id => document.querySelector(`#mid .row[data-id="${id}"]`), ids[0]); assert.equal(front.posts, 2);
  });

  await check('an answer leaves what was opened or typed since, and the same press waits, also after a redraw', async () => {
    await open('/people/all'); await page.locator('#mid .row').nth(2).click(); await page.waitForSelector('#sheet [data-name]'); front.slow = 700;
    await page.keyboard.press('n'); await page.fill('#nm', 'First'); await page.keyboard.press('Enter'); await page.waitForTimeout(100); await page.keyboard.type(' and more', { delay: 20 });
    await says(/First/); assert.equal(await page.inputValue('#nm'), 'First and more'); front.slow = 0; await page.keyboard.press('Escape'); await page.waitForSelector('#nm', { state: 'hidden' }); await bar.getByText('Undo').click(); await bar.getByText('First').waitFor({ state: 'detached' }).catch(() => {});
    await open('/problems/current'); const ids = await page.locator('#mid .row').evaluateAll(all => all.map(r => r.dataset.id)), to = i => page.locator(`#mid .row[data-id="${ids[i]}"]`).click().then(() => goes(`/admin/problems/current/${ids[i]}`));
    await to(0); front.slow = 1500; front.posts = 0; await page.keyboard.press('e'); await to(1); await to(0); await page.keyboard.press('e'); await says(/^Marked fixed.*Undo$/s); assert.equal(front.posts, 1); front.slow = 0;
    await page.keyboard.press('z'); await page.waitForFunction(id => document.querySelector(`#mid .row[data-id="${id}"]`), ids[0]);
  });

  await check('E is about the marked problem, also before its page is there, and J goes on to the one after it', async () => {
    await open('/problems/current'); const ids = await page.locator('#mid .row').evaluateAll(all => all.map(r => r.dataset.id)), gone = id => page.waitForFunction(id => !document.querySelector(`#mid .row[data-id="${id}"]`), id);
    front.late = 400; await page.keyboard.press('j'); await goes(`/admin/problems/current/${ids[0]}`); await page.keyboard.press('j'); await page.waitForTimeout(150); await page.keyboard.press('e'); await gone(ids[1]); front.late = 0;
    assert(await page.locator(`#mid .row[data-id="${ids[0]}"]`).count()); await page.keyboard.press('j'); await goes(`/admin/problems/current/${ids[2]}`);
    await page.keyboard.press('z'); await page.waitForFunction(id => document.querySelector(`#mid .row[data-id="${id}"]`), ids[1]);
  });

  await check('an open page goes on after the server was away', async () => {
    await open('/people/all'); const stream = () => page.waitForRequest(r => r.url().endsWith('/admin/live'));
    leave(); await page.waitForTimeout(5000); const again = stream(); front.away = false; await again; assert.equal(await bar.innerText(), '');
  });

  await check('without a connection, Back gets its page as soon as there is one', async () => {
    await open('/people/all'); await page.locator('#mid .row').nth(2).click(); await page.waitForSelector('#sheet [data-close]');
    await context.setOffline(true); await page.goBack(); await says('No connection. This page opens as soon as there is one.'); assert.equal(await page.locator('#sheet [data-close]').count(), 1);
    await context.setOffline(false); await page.waitForSelector('#sheet [data-close]', { state: 'detached' }); assert.equal(at(), '/admin/people/all');
  });

  await check('signed out: what was typed stays, and can be saved after signing in', async () => {
    await open('/settings/all/ProblemNewHours'); const was = await page.inputValue('#v'), now = String(+was + 1);
    await context.clearCookies({ name: 'bk_admin' }); await page.fill('#v', now); await page.keyboard.press('Enter'); await says('You are signed out, and nothing was changed.');
    const [other] = await Promise.all([context.waitForEvent('page'), bar.getByText('Sign in').click()]); await signIn(other); await other.close();
    assert.equal(await page.inputValue('#v'), now); await page.focus('#v'); await page.keyboard.press('Enter'); await says(`It was ${was}`);
    await page.keyboard.press('Tab'); await bar.getByText('Undo').click(); await says(`It was ${now}`);
    await open('/people/all'); const id = await page.locator('#mid .row').nth(1).getAttribute('data-id'); await context.clearCookies({ name: 'bk_admin' }); await page.locator('#mid .row').nth(1).click(); await signIn(page); assert.equal(at(), `/admin/people/all/${id}`);
  });

  await check('the keys go on where they were', async () => {
    await open('/people/all'); const row = () => page.evaluate(() => [...document.querySelectorAll('#mid .row')].indexOf(document.activeElement));
    for (let i = 0; i < 4; i++) await page.keyboard.press('j'); await page.waitForSelector('#sheet [data-close]'); await page.keyboard.press('Escape'); await page.waitForSelector('#sheet [data-close]', { state: 'detached' }); assert.equal(await row(), 3);
    await page.keyboard.press('j'); await page.waitForSelector('#sheet [data-close]'); assert.equal(await row(), 4);
    let stops = 0; do { await page.keyboard.press('Tab'); stops++; } while (!await page.evaluate(() => document.getElementById('sheet').contains(document.activeElement)) && stops < 9); assert(stops < 9, 'the right side is one stop after the list');
  });
} catch (e) { failed = true; console.error('FAIL', e.stack, '\nat', page.url(), '\nbar:', await bar.innerText().catch(() => '')); }
await browser.close(); proxy.close(); leave();
process.exit(failed ? 1 : 0);
