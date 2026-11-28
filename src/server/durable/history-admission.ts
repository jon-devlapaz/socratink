import { ROOT_CONVERSATION_ID, type StorageWrite } from '@earendil-works/pi-durable';
import { namespacedConversationId, userIdFromConversationId } from '../../config/session.ts';
import { historyAdmissionField, inputKind, type InputData } from './contract.ts';
import { messageText } from './extension.ts';
import type { LogBackend } from './storage-types.ts';

export type HistoryAdmission = { id: string; text: string; at: Date };
export type HistoryAdmissions = ReturnType<typeof historyAdmissions>;
export const historyAdmissionMarker = `${JSON.stringify(historyAdmissionField)}:true`;

export function historyAdmissions(backend: Pick<LogBackend, 'historyCommits'>) {
	return {
		async first(id: string) {
			const rows = await backend.historyCommits({ id });
			return rows.flatMap(readAdmission)[0];
		},
		async missing(owners: readonly string[], indexed: readonly string[]) {
			const prefixes = owners.map((owner) => namespacedConversationId(owner, ''));
			const rows = await backend.historyCommits({ prefixes, indexed });
			return rows.flatMap((row) => {
				const owner = userIdFromConversationId(row.namespace);
				return owner && owners.includes(owner) ? readAdmission(row) : [];
			});
		},
	};
}

function readAdmission(row: { namespace: string; writes: string }): HistoryAdmission[] {
	const writes: StorageWrite[] = JSON.parse(row.writes);
	return writes.flatMap((write) => {
		if (write.type !== 'entry' || write.value.kind !== inputKind || write.value.conversationId !== ROOT_CONVERSATION_ID) return [];
		const entry = write.value;
		const data = entry.data as InputData;
		if (data?.[historyAdmissionField] !== true) return [];
		const submitted = writes.some((item) => item.type === 'submission' && item.value.type === 'input'
			&& item.value.conversationId === ROOT_CONVERSATION_ID && item.value.entry === entry.id && item.value.requestId === data.requestId);
		const message = entry.model?.find((value) => value.role === 'user');
		if (!submitted || !message || !Number.isFinite(message.timestamp)) return [];
		return [{ id: row.namespace, text: messageText(message), at: new Date(message.timestamp) }];
	});
}
