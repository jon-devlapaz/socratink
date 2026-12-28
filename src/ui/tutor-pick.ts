import { isTutor, type Tutor } from '../config/chat-model.ts';
import { readBrowserStorage, writeBrowserStorage } from './client/browser-storage.ts';

// The tutor pick is Jon's alone (2026-12-15): learners never see it (the old "Tutor A / B" confused them).
// Opening the app once with ?models=1 unlocks it in this browser, the way /gauntlet is reached by URL only.
const unlockKey = 'socratink-models';
// Not the old 'socratink-tutor' key, so a pick from the removed trial is never sent.
const pickKey = 'socratink-tutor-model';

const modelNames: Record<string, string> = { 'claude-sonnet-5-6': 'Claude Sonnet 5.6', 'claude-opus-5-6': 'Claude Opus 5.6',
	'claude-sonnet-5-5': 'Claude Sonnet 5.5', 'claude-opus-5-5': 'Claude Opus 5.5', 'gpt-6.2-sol': 'GPT-6.2 Sol' };

/** Remembers ?models=1 in this browser. */
export function unlockTutorPickFromUrl(search: string): void {
	if (new URLSearchParams(search).get('models') === '1') writeBrowserStorage(unlockKey, '1');
}

export function tutorPickUnlocked(): boolean {
	return readBrowserStorage(unlockKey).value === '1';
}

/** The tutor a message asks for: only once unlocked, and only while the server offers two tutors. */
let offered = false;
export function offerTutorPick(tutorModels: readonly string[] | undefined): void {
	offered = tutorModels?.length === 2;
}

export function chosenTutor(): Tutor | undefined {
	if (!offered || !tutorPickUnlocked()) return undefined;
	const value = readBrowserStorage(pickKey).value;
	return isTutor(value) ? value : 'a';
}

export function chooseTutor(tutor: Tutor): void {
	writeBrowserStorage(pickKey, tutor);
}

export const tutorName = (modelId: string) => modelNames[modelId] ?? modelId;

/** The `tutor` field for a message or a grade request: empty unless Jon picked a tutor. */
export function tutorField(): { tutor?: Tutor } {
	const tutor = chosenTutor();
	return tutor ? { tutor } : {};
}
