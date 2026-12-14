const DEVICE_UID_STORAGE_KEY = 'deskscreen-device-uid';
const DEVICE_TRUSTED_STORAGE_KEY = 'deskscreen-device-trusted';
const DEVICE_UID_COOKIE_KEY = 'deskscreen_duid';

const createUID = (): string => {
	if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
		try {
			return crypto.randomUUID();
		} catch (_error) {
			// randomUUID needs a secure context, fall through to the manual id
		}
	}
	return `uid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

const readCookie = (key: string): string => {
	try {
		const match = document.cookie.match(new RegExp(`(?:^|; )${key}=([^;]*)`));
		return match ? decodeURIComponent(match[1]) : '';
	} catch (_error) {
		return '';
	}
};

const writeCookie = (key: string, value: string): void => {
	try {
		document.cookie = `${key}=${encodeURIComponent(
			value,
		)}; path=/; max-age=31536000; SameSite=Lax`;
	} catch (error) {
		console.error('failed to persist device uid cookie', error);
	}
};

const readLocalStorage = (key: string): string => {
	try {
		return window.localStorage.getItem(key) || '';
	} catch (_error) {
		return '';
	}
};

const writeLocalStorage = (key: string, value: string): void => {
	try {
		window.localStorage.setItem(key, value);
	} catch (error) {
		console.error('failed to persist device uid in localStorage', error);
	}
};

/**
 * Persistent unique id of this viewing device. localStorage is used first,
 * a same-origin cookie is the fallback for browsers that drop storage on
 * every visit (private mode, in-app webviews), so the host machine can still
 * recognize the device on the next connection.
 */
export const getDeviceUID = (): string => {
	const stored =
		readLocalStorage(DEVICE_UID_STORAGE_KEY) ||
		readCookie(DEVICE_UID_COOKIE_KEY);
	if (stored) {
		writeLocalStorage(DEVICE_UID_STORAGE_KEY, stored);
		writeCookie(DEVICE_UID_COOKIE_KEY, stored);
		return stored;
	}
	const created = createUID();
	writeLocalStorage(DEVICE_UID_STORAGE_KEY, created);
	writeCookie(DEVICE_UID_COOKIE_KEY, created);
	return created;
};

export const isDeviceTrustedLocally = (): boolean => {
	try {
		return window.localStorage.getItem(DEVICE_TRUSTED_STORAGE_KEY) === 'true';
	} catch (_error) {
		return false;
	}
};

export const setDeviceTrustedLocally = (isTrusted: boolean): void => {
	try {
		window.localStorage.setItem(
			DEVICE_TRUSTED_STORAGE_KEY,
			isTrusted ? 'true' : 'false',
		);
	} catch (error) {
		console.error('failed to persist trusted flag', error);
	}
};
