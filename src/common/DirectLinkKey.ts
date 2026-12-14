/**
 * Direct link key format, shared by the host machine and the viewing device.
 * Kept free of node imports so the browser bundle does not pull in crypto
 * polyfills.
 */

export const DIRECT_LINK_KEY_LENGTH = 8;

/** digits, letters and a small set of special characters that survive urls */
export const DIRECT_LINK_KEY_CHARS =
	'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*-_=+?';

// exactly eight characters from the allowed alphabet (no spaces, no cjk)
const KEY_PATTERN = /^[a-zA-Z0-9\-!@#$%^&*_=+?]{8}$/;

const ALLOWED_CHAR_PATTERN = /[^a-zA-Z0-9\-!@#$%^&*_=+?]/g;

const DIGIT_PATTERN = /[0-9]/;
const LETTER_PATTERN = /[a-zA-Z]/;
const SYMBOL_PATTERN = /[^a-zA-Z0-9]/;

/**
 * A direct link key is eight characters and mixes digits, letters and symbols,
 * so it is short and still not something a person guesses off a qwerty row.
 */
export const isValidDirectLinkKey = (key: unknown): boolean =>
	typeof key === 'string' &&
	KEY_PATTERN.test(key) &&
	DIGIT_PATTERN.test(key) &&
	LETTER_PATTERN.test(key) &&
	SYMBOL_PATTERN.test(key);

/** drops characters that can never be part of a key (used while typing) */
export const stripInvalidDirectLinkKeyChars = (value: string): string =>
	(value || '').replace(ALLOWED_CHAR_PATTERN, '');