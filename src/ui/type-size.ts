import { appConfig } from '../config/app.config.ts';
import { readBrowserStorage, writeBrowserStorage } from './client/browser-storage.ts';

export type TypeSize = 'big' | 'medium' | 'small';

function isTypeSize(value: string | null): value is TypeSize {
	return value === 'big' || value === 'medium' || value === 'small';
}

function storedTypeSize(): TypeSize | null {
	const value = readBrowserStorage(appConfig.typeSizeStorageKey).value;
	return isTypeSize(value) ? value : null;
}

function resolvedTypeSize(): TypeSize {
	const active = document.documentElement.dataset.typeSize ?? null;
	return storedTypeSize() ?? (isTypeSize(active) ? active : 'medium');
}

export const typeSizes = ['small', 'medium', 'big'] as const satisfies readonly TypeSize[];

export function initTypeSize(): TypeSize {
	const size = resolvedTypeSize();
	document.documentElement.dataset.typeSize = size;
	return size;
}

export function setTypeSize(size: TypeSize) {
	document.documentElement.dataset.typeSize = size;
	writeBrowserStorage(appConfig.typeSizeStorageKey, size);
}
