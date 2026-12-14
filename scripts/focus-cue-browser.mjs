import assert from 'node:assert/strict';

/** Reads the fill, border and shadow a control paints, once its transitions settle. */
export async function readFocusPaint(locator) {
	return locator.evaluate(async (node) => {
		await Promise.all(node.getAnimations().map((animation) => animation.finished.catch(() => {})));
		const style = getComputedStyle(node);
		return {
			backgroundColor: style.backgroundColor,
			borderColor: style.borderColor,
			boxShadow: style.boxShadow,
		};
	});
}

// Keyboard focus (#263, DESIGN.md): a key (buttons.css) gets a 2px teal outline, and a menu orb, an icon key, draws it
// around its round face; other words underline, an icon or the wordmark gets a 2px rule under it, and a text field
// shows its caret. Nothing changes fill, border or shadow.
export async function assertFocusCue(control, paintTarget, before, cue, words = control) {
	assert.equal(await control.evaluate((node) => node.matches(':focus-visible')), true,
		`${control} receives keyboard focus`);
	if (cue === 'outline') {
		const outline = await control.evaluate((node) => { const style = getComputedStyle(node); return [style.outlineStyle, style.outlineWidth]; });
		assert.deepEqual(outline, ['solid', '2px'], `${control} draws a 2px focus outline`);
		assert.deepEqual(await readFocusPaint(paintTarget), before, `${paintTarget} keeps its fill, border, and shadow on keyboard focus`);
		return;
	}
	if (cue === 'ring') {
		// paintTarget is the orb's face: the ring sits on it, not round the label, and no rule is drawn under the orb.
		assert.equal(await control.evaluate((node) => getComputedStyle(node).outlineStyle), 'none',
			`${control} has no outline of its own`);
		const ring = await paintTarget.evaluate((node) => { const style = getComputedStyle(node); return [style.outlineStyle, style.outlineWidth]; });
		assert.deepEqual(ring, ['solid', '2px'], `${paintTarget} draws a 2px focus ring`);
		assert.ok(['none', 'normal'].includes(await control.evaluate((node) => getComputedStyle(node, '::after').content)),
			`${control} draws no focus rule under it`);
		assert.deepEqual(await readFocusPaint(paintTarget), before, `${paintTarget} keeps its fill, border, and shadow on keyboard focus`);
		return;
	}
	assert.equal(await control.evaluate((node) => getComputedStyle(node).outlineStyle), 'none',
		`${control} has no focus outline`);
	assert.deepEqual(await readFocusPaint(paintTarget), before, `${paintTarget} keeps its fill, border, and shadow on keyboard focus`);
	if (cue === 'caret') {
		assert.notEqual(await control.evaluate((node) => getComputedStyle(node).caretColor), 'rgba(0, 0, 0, 0)', `${control} shows its caret`);
		return;
	}
	if (cue === 'underline') {
		assert.match(await words.evaluate((node) => getComputedStyle(node).textDecorationLine), /underline/, `${words} is underlined`);
		return;
	}
	const rule = await control.evaluate((node) => {
		const style = getComputedStyle(node, '::after');
		const box = node.getBoundingClientRect();
		return { content: style.content, height: style.height, color: style.backgroundColor, width: parseFloat(style.width), boxWidth: box.width };
	});
	assert.notEqual(rule.content, 'none', `${control} draws a focus rule`);
	assert.equal(rule.height, '2px', `${control} focus rule is 2px`);
	assert.notEqual(rule.color, 'rgba(0, 0, 0, 0)', `${control} focus rule has ink`);
	// Computed widths serialize rounded, so a rule the full width of the control can read a hair wider.
	assert.ok(rule.width >= 16 && rule.width <= rule.boxWidth + 0.5,
		`${control} focus rule sits under the control (rule ${rule.width}px, control ${rule.boxWidth}px)`);
}
