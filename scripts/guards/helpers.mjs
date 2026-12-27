// What the rules in this folder and in scripts/check-guards.mjs read a file with.
export const CODE = /\.[cm]?[jt]sx?$/;
export const isTest = (file) => /\.test\.[cm]?[jt]sx?$/.test(file);
export const source = (file) => /^(?:src|api)\//.test(file) && CODE.test(file) && !/\.d\.ts$/.test(file) && !isTest(file);
export const ui = (file) => file.startsWith('src/ui/') && source(file);
export const server = (file) => source(file) && !ui(file);
export const tool = (file) => /^(?:scripts|evals|\.claude\/skills\/verify-socratink)\//.test(file) && CODE.test(file);
export const styles = (file) => /^src\/ui\/.*\.css$/.test(file);
export const page = (file) => /^src\/ui\/.*\.html$/.test(file);
export const workflow = (file) => /^\.github\/.*\.ya?ml$/.test(file);

/** Calls `visit(node, parents)` on every syntax node. */
export function walk(node, visit, parents = []) {
	if (Array.isArray(node)) { for (const each of node) walk(each, visit, parents); return; }
	if (!node || typeof node !== 'object') return;
	const inner = typeof node.type === 'string' ? [...parents, node] : parents;
	if (inner !== parents) visit(node, parents);
	for (const key in node) if (typeof node[key] === 'object') walk(node[key], visit, inner);
}

export const isFunction = (node) => /^(?:ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/.test(node?.type ?? '');
export const method = (node) => (node?.type === 'CallExpression' && node.callee.type === 'MemberExpression' ? node.callee.property.name : undefined);

/** A value that says "nothing": undefined, null, false, '', [] or {}. */
export function nothing(node) {
	if (!node) return true;
	if (node.type === 'ParenthesizedExpression') return nothing(node.expression);
	if (node.type === 'Identifier') return node.name === 'undefined';
	if (node.type === 'Literal') return !node.regex && !node.value && node.value !== 0;
	return (node.type === 'ArrayExpression' && !node.elements.length) || (node.type === 'ObjectExpression' && !node.properties.length);
}
export const returnsNothing = (body) => (body.type === 'BlockStatement'
	? body.body.every((line) => line.type === 'ReturnStatement' && nothing(line.argument)) : nothing(body));

/** The function given to `.catch(f)` or as the second argument of `.then(ok, f)`. */
export function rejectionHandler(node) {
	const handler = method(node) === 'catch' || (method(node) === 'then' && node.arguments.length === 2) ? node.arguments.at(-1) : undefined;
	return isFunction(handler) ? handler : undefined;
}
/** Work whose failure is already the answer: a body that is not JSON, a stream or database that is closing anyway. */
export const CLOSING = /\.(?:json|cancel|end|close|stop)\(\)$|ROLLBACK|^delay\(/;

/** A rule over the syntax of one file: `test(node, parents, text)` says which nodes break it. */
export const nodes = (test) => ({ text, program }) => {
	const found = [];
	walk(program(), (node, parents) => { if (test(node, parents, text)) found.push({ at: node.start, what: text.slice(node.start, node.end) }); });
	return found;
};
export const words = (pattern) => ({ text }) => [...text.matchAll(pattern)].map((match) => ({ at: match.index, what: match[0] }));

export const blank = (text, pattern) => text.replace(pattern, (part) => part.replace(/[^\n]/g, ' '));
export const plainCss = (text) => blank(text, /\/\*[\s\S]*?\*\//g);
/** Innermost CSS rules: { selector, body, at }. */
const cssRules = (text) => [...plainCss(text).matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((match) => ({ selector: match[1].trim(), body: match[2], at: match.index }));
export const css = (test) => ({ text }) => cssRules(text).filter(test).map(({ selector, at }) => ({ at, what: selector }));
export const declarations = (pattern) => ({ text }) => words(pattern)({ text: plainCss(text) });

/** Words a learner may read: a string, template or JSX text with a space in it. */
export const copy = (pattern) => nodes((node, parents) => {
	const value = node.type === 'JSXText' || (node.type === 'Literal' && typeof node.value === 'string') ? node.value
		: node.type === 'TemplateElement' ? node.value.cooked : undefined;
	return Boolean(value) && /[a-z]’?[a-z]* [a-z]/i.test(value) && pattern.test(value) && !/^(?:Import|Export|TSLiteral)/.test(parents.at(-1)?.type);
});

/** Splits at the commas (or spaces) that no bracket holds. */
export function split(text, at = ',') {
	const parts = [''];
	let depth = 0;
	for (const char of text) {
		if (/[([]/.test(char)) depth++; else if (/[)\]]/.test(char)) depth--;
		if (char === at && !depth) parts.push(''); else parts[parts.length - 1] += char;
	}
	return parts.map((part) => part.trim()).filter(Boolean);
}
/** `:is(.a, .b) .c` as `.a .c` and `.b .c`. */
export function spread(selector) {
	const open = selector.search(/:(?:is|where)\(/);
	if (open === -1) return [selector];
	const from = selector.indexOf('(', open);
	let depth = 0;
	let to = from;
	for (; to < selector.length; to++) if (selector[to] === '(') depth++; else if (selector[to] === ')' && --depth === 0) break;
	return split(selector.slice(from + 1, to)).flatMap((each) => spread(selector.slice(0, open) + each + selector.slice(to + 1)));
}
/** Every CSS rule with the @-rules around it: { around, selector, body, at }. */
export function sheet(text) {
	const css = plainCss(text);
	const open = [];
	const found = [];
	let from = 0;
	for (let index = 0; index < css.length; index++) {
		if (css[index] === ';') from = index + 1;
		else if (css[index] === '{') { open.push({ head: css.slice(from, index).trim().replace(/\s+/g, ' '), at: index, body: index + 1 }); from = index + 1; }
		else if (css[index] === '}') {
			const { head, at, body } = open.pop() ?? {};
			if (head && !/^@/.test(head)) found.push({ around: open.map((each) => each.head).join(' '), selector: head, body: css.slice(body, index), at });
			from = index + 1;
		}
	}
	return found;
}
/** The class, id or tag names of the element a selector ends on. `::before` and `::after` are elements of their own. */
export const subject = (selector) => {
	const last = split(selector.replace(/\s*[>+~]\s*/g, ' '), ' ').at(-1) ?? '';
	return (last.replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '').match(/::[\w-]+|[.#][\w-]+|^[a-z][\w-]*|\[[^\]]*\]/g) ?? []);
};
/** Every class and id a selector asks for, outside :not(). */
export const named = (selector) => selector.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '').match(/[.#][\w-]+/g) ?? [];

/** Every rule of every stylesheet, once for each selector it names: { file, selector, body, around, at }. */
export const everyRule = (files) => [...files].filter(([file]) => styles(file)).flatMap(([file, text]) => sheet(text).filter(({ around }) => !/@keyframes/.test(around))
	.flatMap(({ selector, ...rule }) => split(selector).flatMap(spread).map((each) => ({ file, selector: each, ...rule }))));
