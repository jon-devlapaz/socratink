import { createContext, createElement, Fragment, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { endsOnExplain } from '../learning/learner-text.ts';
import type { RevealDefinition } from '../reveal.ts';
import { QuestionCard, QuestionCardSlot } from './question-card.tsx';
import { RevealMark } from './reveal-mark.tsx';
import { compactMarkdownText, isTutorSkillMap, parseInline, parseMarkdownBlocks, safeHref, splitQuestion, tutorMapIdeas, type InlineNode, type MarkdownBlock } from './chat-markdown-parse.ts';

/** Opens this conversation's skill map. Set once the app has drawn one: the tutor's own text map then
 * gives way to a link to it, so the learner sees one map, not two that disagree (#290 decision 3).
 * 'none' while skill maps are on and this conversation has no map: the text map becomes a list of the ideas it names. Its
 * "3/5" levels are the tutor's own and the app shows no level (mastery scope, 2026-12-11, founder: "Hide it in the app"). 'off' while skill
 * maps are off: the text map is then the only map, and stays. */
export const OpenSkillMap = createContext<((event?: { currentTarget: EventTarget | null }) => void) | 'none' | 'off'>('off');

/** `asks` sets the closing question apart, ruled above and below (DESIGN.md), so the learner sees what to
 * answer. A page room's written question is set apart whole, under a hint too: code wrote it (withWrittenEnding).
 * Any other reveal keeps its own marking, and a reply that ends on a list, code or a table stays as written. */
export function Markdown({ text, reveal, streaming, asks }: { text: string; reveal?: RevealDefinition; streaming?: boolean; asks?: boolean }) {
	const blocks = parseMarkdownBlocks(text);
	const split = closingQuestion(blocks, reveal, asks);
	const body: MarkdownBlock[] = split
		? [...blocks.slice(0, -1), ...(split.lead ? [{ type: 'paragraph' as const, text: split.lead }] : [])]
		: blocks;
	// The question the learner answers now is a card they can turn over; any other stays a ruled line.
	const card = useContext(QuestionCardSlot);
	return <div className={text && reveal ? 'turn-markdown reveal-copy' : 'turn-markdown'}
		hidden={!text} aria-hidden={streaming || undefined}>
		{text && reveal && <RevealMark reveal={reveal} />}
		{body.map((block, index) => <Block key={index} block={block} />)}
		{split && (card ? <QuestionCard question={inline(split.question)} asked={compactMarkdownText(split.question)} slot={card} />
			: <p className="turn-question">{inline(split.question)}</p>)}
	</div>;
}

/** The question a reply ends on, set apart as its card, if it ends on one. */
function closingQuestion(blocks: MarkdownBlock[], reveal?: RevealDefinition, asks?: boolean) {
	const last = blocks.at(-1);
	return !asks || last?.type !== 'paragraph' ? undefined
		: endsOnExplain(last.text) ? { lead: '', question: last.text } : reveal ? undefined : splitQuestion(last.text);
}

/** Whether `Markdown` shows this reply's question as a card, so the card, not the turn, carries the reply's Hint. */
export function endsOnQuestion(text: string, reveal?: RevealDefinition, asks?: boolean): boolean {
	return closingQuestion(parseMarkdownBlocks(text), reveal, asks) !== undefined;
}

function Block({ block }: { block: MarkdownBlock }) {
	const openMap = useContext(OpenSkillMap);
	switch (block.type) {
		case 'paragraph': return <p>{inline(block.text)}</p>;
		case 'heading': return createElement(`h${block.level}`, null, inline(block.text));
		case 'code': return openMap && openMap !== 'off' && isTutorSkillMap(block.text)
			? openMap === 'none' ? <ul>{tutorMapIdeas(block.text).filter(Boolean).map((idea) => <li key={idea}>{idea}</li>)}</ul>
				: <p className="turn-map-link"><Button type="button" variant="tint" onClick={openMap}>Open your map</Button></p>
			: <CodeBlock key={block.text} text={block.text} language={block.language} />;
		case 'blockquote': return <blockquote><p>{inline(block.text)}</p></blockquote>;
		case 'list': {
			const List = block.ordered ? 'ol' : 'ul';
			return <List start={block.start}>{block.items.map((item, index) => <li key={index}>{inline(item)}</li>)}</List>;
		}
		case 'table': return <Table className="markdown-table">
			<TableHeader><TableRow>
				{block.header.map((cell, index) => <TableHead key={index}>{inline(cell)}</TableHead>)}
			</TableRow></TableHeader>
			<TableBody>
				{block.rows.map((row, index) => <TableRow key={index}>
					{row.map((cell, column) => <TableCell key={column}>{inline(cell)}</TableCell>)}
				</TableRow>)}
			</TableBody>
		</Table>;
		case 'hr': return <hr />;
	}
}

function inline(text: string) {
	return parseInline(text).map((node, index) => <Inline key={index} node={node} />);
}

function Inline({ node }: { node: InlineNode }): ReactNode {
	if (node.type === 'text') return node.value;
	if (node.type === 'code') return <code>{node.value}</code>;
	const children = node.children.map((child, index) => <Inline key={index} node={child} />);
	switch (node.type) {
		case 'strong': return <strong>{children}</strong>;
		case 'em': return <em>{children}</em>;
		case 'link': {
			const href = safeHref(node.href);
			if (!href) return <Fragment>{children}</Fragment>;
			const external = /^https?:/i.test(href);
			return <Button asChild variant="link">
				<a href={href} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>{children}</a>
			</Button>;
		}
	}
}

function CodeBlock({ text, language }: { text: string; language: string }) {
	const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
	const active = useRef(false);
	const timer = useRef<number | undefined>(undefined);
	useLayoutEffect(() => {
		active.current = true;
		return () => {
			active.current = false;
			window.clearTimeout(timer.current);
		};
	}, []);
	async function copy() {
		let outcome: 'copied' | 'failed' = 'copied';
		try {
			await navigator.clipboard.writeText(text);
		} catch {
			// A refused write says so, so a learner who pastes nothing knows why (#316).
			outcome = 'failed';
		}
		if (!active.current) return;
		window.clearTimeout(timer.current);
		setCopied(outcome);
		timer.current = window.setTimeout(() => setCopied('idle'), 2000);
	}
	return <div className="code-block">
		<div className="code-block-head">
			<span className="code-block-lang">{language || 'text'}</span>
			<Button variant="tint" size="sm" className="code-block-copy" type="button"
				aria-label={copied === 'copied' ? 'Copied code' : copied === 'failed' ? 'Copy failed. Select the code to copy it by hand.' : 'Copy code'} onClick={copy}>
				{copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Copy failed' : 'Copy'}
			</Button>
		</div>
		<pre><code>{text}</code></pre>
	</div>;
}
