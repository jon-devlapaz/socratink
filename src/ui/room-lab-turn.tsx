import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Markdown } from './chat-markdown.tsx';

/** A tutor turn drawn by the live room's own parts (turn-view.tsx ActiveTurn): the same `.turn.assistant` and the
 * same Markdown, so the lab's tutor reads as the room chat does. `active` sets the closing question on its card;
 * `dealt` sets that card down as a reply that just landed. */
export function tutorTurn(text: string, active: boolean, dealt: boolean): HTMLElement {
	const node = document.createElement('div');
	node.className = `turn assistant${dealt ? ' dealt' : ''}`;
	flushSync(() => createRoot(node).render(<Markdown text={text} asks={active} />));
	return node;
}
