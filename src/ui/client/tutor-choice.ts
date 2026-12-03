import { appConfig } from '../../config/app.config.ts';
import { isTutor, type Tutor } from '../../config/chat-model.ts';
import { readBrowserStorage, writeBrowserStorage } from './browser-storage.ts';

/** The tutor this browser picked in Settings. "a" until the learner picks, and where storage is blocked. */
export function chosenTutor(): Tutor {
	const value = readBrowserStorage(appConfig.tutorStorageKey).value;
	return isTutor(value) ? value : 'a';
}

export function chooseTutor(tutor: Tutor): void {
	writeBrowserStorage(appConfig.tutorStorageKey, tutor);
}
