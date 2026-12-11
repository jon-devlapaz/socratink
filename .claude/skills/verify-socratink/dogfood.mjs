#!/usr/bin/env node
// UX dogfood: walk the pages a learner opens and list what a design review would flag. It asserts nothing; it
// writes evidence/<run>/dogfood/report.json and screenshots, and prints the findings. Use it for a "dogfood it
// like a UX expert" ask, then turn each real finding into a journey assertion and a fix.
//
//   node .claude/skills/verify-socratink/dogfood.mjs [--run id]
//
// Each page gets: axe (WCAG 2.2 AA + best practice), tap targets under 44px, controls with no keyboard focus cue,
// content wider than the screen at 320px with 200% text (Your maps), console errors and failed requests. The cold
// phone load also records layout shift and time until the composer can be used.
// Pages: cold Home on a throttled phone, then Home, menu, Settings, History, Your maps and the first library
// preview at 390 and 1440, light and dark. For a feature's own path, import the probes and add steps.
import AxeBuilder from '@axe-core/playwright';
import { writeFileSync } from 'node:fs';
import { connect, controlsWithoutFocusCue } from './learner.mjs';

const run = process.argv.includes('--run') ? process.argv[process.argv.indexOf('--run') + 1] : undefined;

/** Pass to page.addInitScript to record layout shifts from the first paint; read window.__shifts. */
export const watchShifts = () => {
	window.__shifts = [];
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__shifts.push(Number(entry.value.toFixed(4)));
	}).observe({ type: 'layout-shift', buffered: true });
};

/** Everything a review flags on one page, scoped to a selector. */
export async function probe(page, scope) {
	const axe = await new AxeBuilder({ page }).include(scope).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
	const smallTaps = await page.evaluate((scope) => [...document.querySelector(scope).querySelectorAll('a[href], button, input, [role=button]')]
		.map((element) => ({ element, box: element.getBoundingClientRect() }))
		.filter(({ box }) => box.height > 0 && (box.width < 44 || box.height < 44))
		.map(({ element, box }) => `${(element.getAttribute('aria-label') || element.innerText || element.id).trim().slice(0, 40)} ${Math.round(box.width)}x${Math.round(box.height)}`), scope);
	return {
		axe: axe.violations.map(({ id, impact, nodes }) => ({ id, impact, targets: nodes.slice(0, 4).map(({ target }) => target.join(' ')) })),
		smallTaps,
		noFocusCue: await controlsWithoutFocusCue(page, scope),
	};
}

/** Elements wider than a 320px screen with the text at 200%. */
export async function reflow(page, scope) {
	await page.setViewportSize({ width: 320, height: 640 });
	await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
	await page.waitForTimeout(300);
	const over = await page.evaluate((scope) => [...document.querySelector(scope).querySelectorAll('*')]
		.filter((element) => element.getBoundingClientRect().right > innerWidth + 1 && !element.closest('[data-scrolls-x], #maps-library'))
		.slice(0, 6).map((element) => `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}.${String(element.className).split(' ')[0]}`), scope);
	await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
	return over;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const session = await connect({ run });
	const report = { run: session.state.runId, builtFrom: session.state.commit, pages: {}, console: [], failed: [] };
	const settle = (page, ms = 450) => page.waitForTimeout(ms);
	const tab = async (options) => {
		const page = await (await session.newLearner(options)).newTab();
		page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) report.console.push(message.text().slice(0, 200)); });
		page.on('response', (response) => { if (response.status() >= 400) report.failed.push(`${response.status()} ${response.url()}`); });
		return page;
	};
	const look = async (page, name, scope) => {
		await page.locator(scope).waitFor();
		await settle(page);
		await page.screenshot({ path: session.evidence('dogfood', `${name}.png`) });
		report.pages[name] = await probe(page, scope);
	};

	// A first visit on a slow phone: how long until the page can be used, and does it jump?
	const cold = await (await session.newLearner({ viewport: { width: 390, height: 844 } })).context.newPage();
	await cold.addInitScript(watchShifts);
	const cdp = await cold.context().newCDPSession(cold);
	await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 562, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
	await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
	const started = Date.now();
	await cold.goto(session.origin);
	await cold.locator('#message[placeholder]:enabled').waitFor({ timeout: 60_000 });
	report.coldPhone = { usableMs: Date.now() - started, shift: await cold.evaluate(() => window.__shifts.reduce((sum, value) => sum + value, 0)) };
	await cold.screenshot({ path: session.evidence('dogfood', 'cold-phone.png') });

	for (const colorScheme of ['light', 'dark']) for (const width of [390, 1440]) {
		const size = `${width}-${colorScheme}`;
		const page = await tab({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme, reducedMotion: colorScheme === 'dark' ? 'reduce' : 'no-preference' });
		await look(page, `${size}-home`, 'body');
		await page.locator('#settings-trigger').click();
		await look(page, `${size}-settings`, '#settings-dialog');
		await page.keyboard.press('Escape');
		await page.locator('#menu-trigger').click();
		await look(page, `${size}-menu`, '#menu-dialog');
		await page.locator('#history-trigger').click();
		await look(page, `${size}-history`, '#history-dialog');
		await page.keyboard.press('Escape');
		await page.locator('#history-dialog').waitFor({ state: 'detached' });
		await page.locator('#menu-trigger').click();
		await page.locator('#map-trigger').click();
		await look(page, `${size}-your-maps`, '#maps-dialog');
		if (size === '390-light') report.pages[`${size}-your-maps`].reflow320 = await reflow(page, '#maps-dialog');
		// A library card opens its map on Home, the one way into the library (map consolidation PR 6).
		const card = page.locator('#maps-dialog .maps-question').first();
		if (await card.count()) {
			await Promise.all([page.waitForNavigation(), card.click()]);
			await look(page, `${size}-library-preview`, '.discovery-preview');
		}
	}
	await session.close();
	writeFileSync(session.evidence('dogfood', 'report.json'), JSON.stringify(report, null, '\t'));
	for (const [name, found] of Object.entries(report.pages)) {
		const lines = [...found.axe.map(({ id, targets }) => `axe ${id}: ${targets.join(', ')}`),
			...found.noFocusCue.map((control) => `no focus cue: ${control}`), ...found.smallTaps.map((tap) => `small tap: ${tap}`),
			...(found.reflow320 ?? []).map((element) => `wider than 320px: ${element}`)];
		if (lines.length) console.log(`${name}\n  ${lines.join('\n  ')}`);
	}
	console.log(`cold phone: usable in ${report.coldPhone.usableMs} ms, layout shift ${report.coldPhone.shift}`);
	console.log(`console: ${report.console.length}, failed requests: ${report.failed.length}`);
	console.log(`report: ${session.evidence('dogfood', 'report.json')}`);
}
