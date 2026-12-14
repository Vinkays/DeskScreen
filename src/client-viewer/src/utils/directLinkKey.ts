import forge from 'node-forge';
import {
	DIRECT_LINK_KEY_CHARS,
	DIRECT_LINK_KEY_LENGTH,
	isValidDirectLinkKey as isValidKey,
	stripInvalidDirectLinkKeyChars,
} from '../../../common/DirectLinkKey';

const DIRECT_LINK_KEY_STORAGE_KEY = 'deskscreen-direct-link-key';
const DIRECT_LINK_KEY_COOKIE_KEY = 'deskscreen_dlk';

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
		console.error('failed to persist direct link key cookie', error);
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
		console.error('failed to persist direct link key in localStorage', error);
	}
};

const randomKey = (): string => {
	const length = DIRECT_LINK_KEY_LENGTH;
	const alphabet = DIRECT_LINK_KEY_CHARS;
	const size = alphabet.length;
	const buffer = new Uint32Array(1);
	// rejection sampling, so every character is equally likely
	const limit = Math.floor(2 ** 32 / size) * size;
	const pick = (): string => {
		const cryptoObj = window.crypto;
		if (cryptoObj?.getRandomValues) {
			for (;;) {
				cryptoObj.getRandomValues(buffer);
				if (buffer[0] < limit) break;
			}
			return alphabet[buffer[0] % size];
		}
		return alphabet[Math.floor(Math.random() * size)];
	};
	// a key must mix digits, letters and symbols, so retry until it does
	for (;;) {
		let candidate = '';
		for (let i = 0; i < length; i += 1) {
			candidate += pick();
		}
		if (isValidKey(candidate)) return candidate;
	}
};

/** the key this device already holds, without creating a new one */
export const peekDirectLinkKey = (): string => {
	const stored =
		readLocalStorage(DIRECT_LINK_KEY_STORAGE_KEY) ||
		readCookie(DIRECT_LINK_KEY_COOKIE_KEY);
	return stored && isValidKey(stored) ? stored : '';
};

/**
 * The 8 character direct link key of this viewing device. It is created only
 * when the user asks for a direct link or types an old key back in; a device
 * that never asked stays without a key, so it is always treated as new by the
 * host machine.
 */
export const getDirectLinkKey = (): string => {
	const stored =
		readLocalStorage(DIRECT_LINK_KEY_STORAGE_KEY) ||
		readCookie(DIRECT_LINK_KEY_COOKIE_KEY);
	if (stored && isValidKey(stored)) {
		writeLocalStorage(DIRECT_LINK_KEY_STORAGE_KEY, stored);
		writeCookie(DIRECT_LINK_KEY_COOKIE_KEY, stored);
		return stored;
	}
	const created = randomKey();
	writeLocalStorage(DIRECT_LINK_KEY_STORAGE_KEY, created);
	writeCookie(DIRECT_LINK_KEY_COOKIE_KEY, created);
	return created;
};

/** replace the local key, e.g. after the user typed a previous key back in */
export const setDirectLinkKey = (key: string): boolean => {
	if (!isValidKey(key)) return false;
	writeLocalStorage(DIRECT_LINK_KEY_STORAGE_KEY, key);
	writeCookie(DIRECT_LINK_KEY_COOKIE_KEY, key);
	return true;
};

export const isValidDirectLinkKeyInput = isValidKey;

/** keeps only characters a key can contain, used by the input field */
export const sanitizeDirectLinkKeyInput = stripInvalidDirectLinkKeyChars;

/** a fresh random key, offered in the dialog so nobody has to invent one */
export const generateDirectLinkKey = (): string => randomKey();

/**
 * HMAC-SHA256(key, nonce): the answer to the host challenge. The key itself is
 * never sent, only this proof, so sniffing the network does not reveal it.
 * forge is used instead of window.crypto.subtle because the viewer runs on
 * plain http, where subtle is not available.
 */
export const buildDirectLinkProof = (key: string, nonce: string): string => {
	if (!isValidKey(key) || !nonce) return '';
	const hmac = forge.hmac.create();
	hmac.start('sha256', key);
	hmac.update(nonce);
	return hmac.digest().toHex();
};