// Drives the real editor in the installed Google Chrome, with a throwaway profile:
// loads the user's own FFLResHigh.dat through the picker, checks the preview appears,
// that it survives a reload (IndexedDB) and goes away on request, and that the file is
// never sent anywhere. Skips without the archive or Chrome. Not part of `pnpm test`.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const archive = process.env.MII_FFLRES_FILE ?? '/Users/ewan/Documents/Mii-assets/FFLResHigh.dat';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const skip = !existsSync(archive) ? 'local FFLResHigh.dat not present' : !existsSync(chrome) ? 'Google Chrome not found' : false;
const port = 5191;
const base = `http://127.0.0.1:${port}/mii`;

async function startServer() {
	const child = spawn('pnpm', ['exec', 'vite', 'dev', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
		cwd: fileURLToPath(new URL('..', import.meta.url)),
		detached: true,
		stdio: 'ignore'
	});
	for (let i = 0; i < 60; i++) {
		try {
			if ((await fetch(`${base}/editor`)).ok) return child;
		} catch {
			// not up yet
		}
		await sleep(500);
	}
	stop(child);
	throw new Error('dev server did not start');
}
const stop = (child) => {
	try {
		process.kill(-child.pid);
	} catch {
		// already gone
	}
};

test('face library: load, preview, survive a reload, remove, never uploaded', { skip, timeout: 180000 }, async () => {
	const server = await startServer();
	const browser = await chromium.launch({ executablePath: chrome, headless: true });
	try {
		const context = await browser.newContext();
		const page = await context.newPage();
		const sent = [];
		page.on('request', (r) => {
			const body = r.postDataBuffer();
			if (body && body.length > 1000) sent.push(`${r.method()} ${r.url()} ${body.length}`);
		});
		const errors = [];
		page.on('pageerror', (e) => errors.push(String(e)));

		await page.goto(`${base}/editor`);
		// The page is server-rendered; wait for hydration so the file input has its handler.
		await page.waitForLoadState('networkidle');
		const library = page.locator('section.library');
		await library.waitFor();
		assert.match(await library.innerText(), /never uploaded/);

		// An unreadable file is refused and nothing is kept.
		await library.locator('input[type=file]').setInputFiles({ name: 'x.dat', mimeType: 'application/octet-stream', buffer: Buffer.from('not a face library '.repeat(10)) });
		await library.locator('[role=alert]').waitFor();
		assert.match(await library.locator('[role=alert]').innerText(), /doesn.t look like a face library/);

		// The real archive loads, and the portrait and style pictures become real heads.
		const portrait = page.locator('.portrait canvas');
		assert.equal(await portrait.count(), 0);
		await library.locator('input[type=file]').setInputFiles(archive);
		await library.getByText(/Loaded: .* MB, \d+ textures and \d+ shapes/).waitFor({ timeout: 30000 });
		await portrait.waitFor({ timeout: 30000 });
		const pixels = () => portrait.evaluate((c) => c.toDataURL());
		const covered = await portrait.evaluate((c) => {
			const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
			let n = 0;
			for (let i = 3; i < px.length; i += 4) if (px[i] > 0) n++;
			return n / (c.width * c.height);
		});
		assert.ok(covered > 0.2 && covered < 0.8, `the head should fill part of the portrait: ${covered}`);
		await page.getByRole('tab', { name: 'Hair', exact: true }).click();
		const cells = await page.locator('.cells button').count();
		await page.waitForFunction((n) => document.querySelectorAll('.cells canvas').length === n, cells, { timeout: 30000 });
		// Let the finer drawing land first, so that a change below can only come from the new style.
		await sleep(2000);
		const before = await pixels();
		await page.getByRole('radio', { checked: false, disabled: false }).last().click();
		await page.waitForFunction((was) => document.querySelector('.portrait canvas').toDataURL() !== was, before, { timeout: 30000 });

		// Turning the head, by slider and by dragging, redraws it; it isn't an edit to undo.
		await sleep(2000);
		const turn = page.getByLabel('Turn head');
		const forwards = await pixels();
		await turn.fill('90');
		await page.waitForFunction((was) => document.querySelector('.portrait canvas').toDataURL() !== was, forwards, { timeout: 30000 });
		const box = await page.locator('.portrait').boundingBox();
		await page.mouse.move(box.x + 50, box.y + 100);
		await page.mouse.down();
		await page.mouse.move(box.x + 150, box.y + 100, { steps: 5 });
		await page.mouse.up();
		assert.notEqual(await turn.inputValue(), '90');

		if (process.env.MII_E2E_SCREENSHOT) await page.screenshot({ path: process.env.MII_E2E_SCREENSHOT, fullPage: true });

		// It was kept in IndexedDB, so a reload finds it again.
		await page.reload();
		await page.waitForLoadState('networkidle');
		await page.locator('section.library').getByText(/Loaded: /).waitFor({ timeout: 30000 });
		await portrait.waitFor({ timeout: 30000 });

		// Removing it clears the store.
		await page.getByRole('button', { name: 'Remove from this browser' }).click();
		await page.locator('section.library input[type=file]').waitFor({ state: 'attached' });
		await page.reload();
		await page.waitForLoadState('networkidle');
		await page.locator('section.library').waitFor();
		await sleep(1500);
		assert.equal(await page.locator('section.library').getByText(/Loaded: /).count(), 0, 'removed library must not come back');
		assert.equal(await portrait.count(), 0, 'the sketch is back');

		assert.deepEqual(sent, [], 'no request carried a body over 1 KB; the archive is never uploaded');
		assert.deepEqual(errors, [], 'no uncaught page errors');
	} finally {
		await browser.close();
		stop(server);
	}
});
