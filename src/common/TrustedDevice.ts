import { createHash, createHmac } from 'node:crypto';
import type { Device } from './Device';
import { DIRECT_LINK_KEY_LENGTH, isValidDirectLinkKey } from './DirectLinkKey';

/**
 * A viewing device that was granted a "direct link" by the host machine.
 *
 * The device holds a random key locally. The key itself never travels on a
 * normal connection: the host sends a random nonce, the device answers with
 * HMAC-SHA256(key, nonce) and the host compares it with the copy it kept when
 * the device was approved. Devices that cannot produce a valid proof are
 * treated as new devices and require manual approval.
 */
export interface TrustedDeviceRecord {
	/** sha256 of the direct link key, used as the record id */
	keyHash: string;
	/**
	 * the key itself, encrypted with the OS keystore (DPAPI on Windows). It is
	 * needed to verify HMAC proofs — a plain hash cannot check a signature.
	 */
	encryptedKey: string;
	/** persistent id reported by the viewing browser, when it has one */
	deviceUID: string;
	deviceType: string;
	deviceOS: string;
	deviceBrowser: string;
	deviceIP: string;
	deviceScreenWidth: number;
	deviceScreenHeight: number;
	trustedAt: number;
	lastConnectedAt: number;
}

export { DIRECT_LINK_KEY_LENGTH, isValidDirectLinkKey };

export const buildDeviceKeyHash = (key: string): string =>
	createHash('sha256').update(`deskscreen-direct-link:${key}`).digest('hex');

/** HMAC-SHA256 proof that the caller holds the key of a trusted device */
export const buildDirectLinkProof = (key: string, nonce: string): string =>
	createHmac('sha256', key).update(nonce).digest('hex');

/** constant time comparison, without Buffer so this can also run in a browser */
export const verifyDirectLinkProof = (
	key: string,
	nonce: string,
	proof: string,
): boolean => {
	if (!key || !nonce || !proof) return false;
	const expected = buildDirectLinkProof(key, nonce);
	const given = proof.trim().toLowerCase();
	if (expected.length !== given.length) return false;
	let diff = 0;
	for (let i = 0; i < expected.length; i += 1) {
		diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
	}
	return diff === 0;
};

/**
 * Details reported by the viewing device. They are stored for the settings
 * list only (so the user can tell which phone a key belongs to) and take no
 * part in deciding whether a connection may skip the approval.
 */
export const deviceToTrustedRecord = (
	device: Device,
	now = Date.now(),
): Omit<TrustedDeviceRecord, 'encryptedKey'> => ({
	keyHash: buildDeviceKeyHash(device.deviceKey),
	deviceUID: device.deviceUID || '',
	deviceType: device.deviceType || '',
	deviceOS: device.deviceOS || '',
	deviceBrowser: device.deviceBrowser || '',
	deviceIP: device.deviceIP || '',
	deviceScreenWidth: device.deviceScreenWidth || 0,
	deviceScreenHeight: device.deviceScreenHeight || 0,
	trustedAt: now,
	lastConnectedAt: now,
});

/** message types used by the trust ("direct link") upgrade handshake */
export type TrustMessageType =
	| 'REQUEST_TRUST'
	| 'TRUST_GRANTED'
	| 'TRUST_DENIED'
	| 'TRUST_CHALLENGE'
	| 'TRUST_PROOF'
	// sent after a manual approval, so a device that still holds an old key can
	// hand it over once and go back to being a direct link device
	| 'TRUST_KEY_REQUEST'
	| 'TRUST_KEY_SHARE';