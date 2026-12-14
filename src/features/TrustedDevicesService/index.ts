import { safeStorage } from 'electron';
import { Device } from '../../common/Device';
import { store } from '../../common/deskScreen-electron-store';
import { ElectronStoreKeys } from '../../common/ElectronStoreKeys.enum';
import {
	buildDeviceKeyHash,
	deviceToTrustedRecord,
	isValidDirectLinkKey,
	TrustedDeviceRecord,
	verifyDirectLinkProof,
} from '../../common/TrustedDevice';

type TrustedDevicesMap = Record<string, TrustedDeviceRecord>;

const DPAPI_PREFIX = 'dpapi:';
const PLAIN_PREFIX = 'plain:';

/**
 * The key is kept so HMAC proofs can be verified. It is sealed with the OS
 * keystore when that is available (DPAPI on Windows), so the json file on disk
 * does not contain usable keys.
 */
const sealKey = (key: string): string => {
	try {
		if (safeStorage.isEncryptionAvailable()) {
			return `${DPAPI_PREFIX}${safeStorage
				.encryptString(key)
				.toString('base64')}`;
		}
	} catch (error) {
		console.error('failed to seal direct link key', error);
	}
	return `${PLAIN_PREFIX}${key}`;
};

const openKey = (sealed: string): string => {
	if (!sealed) return '';
	try {
		if (sealed.startsWith(DPAPI_PREFIX)) {
			return safeStorage.decryptString(
				Buffer.from(sealed.slice(DPAPI_PREFIX.length), 'base64'),
			);
		}
		if (sealed.startsWith(PLAIN_PREFIX)) {
			return sealed.slice(PLAIN_PREFIX.length);
		}
	} catch (error) {
		console.error('failed to open direct link key', error);
	}
	return '';
};

/**
 * Keeps the list of viewing devices that were granted a "direct link".
 *
 * A device is recognized only by proving that it still holds its key, so two
 * phones of the same brand and model are never confused with each other, and
 * a device that lost its key (cleared storage, private mode) simply fails the
 * proof and requires approval again — or the user types the old key back in.
 */
export class TrustedDevicesService {
	private read(): TrustedDevicesMap {
		if (!store.has(ElectronStoreKeys.TrustedDevices)) {
			return {};
		}
		try {
			const raw = store.get(ElectronStoreKeys.TrustedDevices);
			if (!raw) return {};
			const parsed = JSON.parse(raw) as TrustedDevicesMap;
			if (!parsed || typeof parsed !== 'object') return {};
			return this.dropUnusableRecords(parsed);
		} catch (error) {
			console.error('failed to read trusted devices', error);
			return {};
		}
	}

	/**
	 * Records created before the key proof existed can never match, so they are
	 * removed instead of showing up as a device that never connects.
	 */
	private dropUnusableRecords(devices: TrustedDevicesMap): TrustedDevicesMap {
		const valid: TrustedDevicesMap = {};
		let dropped = 0;
		Object.values(devices).forEach((record) => {
			if (record?.keyHash && record?.encryptedKey) {
				valid[record.keyHash] = record;
			} else {
				dropped += 1;
			}
		});
		if (dropped > 0) {
			this.write(valid);
		}
		return valid;
	}

	private write(devices: TrustedDevicesMap): void {
		store.set(ElectronStoreKeys.TrustedDevices, JSON.stringify(devices));
	}

	private toRecord(device: Device): TrustedDeviceRecord {
		const base = deviceToTrustedRecord(device);
		return { ...base, encryptedKey: sealKey(device.deviceKey) };
	}

	list(): TrustedDeviceRecord[] {
		return Object.values(this.read()).sort(
			(a, b) => b.lastConnectedAt - a.lastConnectedAt,
		);
	}

	get(keyHash: string): TrustedDeviceRecord | undefined {
		if (!keyHash) return undefined;
		return this.read()[keyHash];
	}

	/**
	 * Checks the HMAC proof the device answered the host nonce with, and
	 * returns the matching record. Returns undefined for an unknown device.
	 */
	verifyProof(nonce: unknown, proof: unknown): TrustedDeviceRecord | undefined {
		if (typeof nonce !== 'string' || !nonce) return undefined;
		if (typeof proof !== 'string' || !proof) return undefined;
		const devices = this.read();
		const records = Object.values(devices);
		for (let i = 0; i < records.length; i += 1) {
			const record = records[i];
			const key = openKey(record.encryptedKey);
			if (!key) continue;
			if (verifyDirectLinkProof(key, nonce, proof)) {
				return record;
			}
		}
		return undefined;
	}

	/** remember (or refresh) the device key after the host user approved it */
	trust(device: Device): TrustedDeviceRecord | undefined {
		if (!isValidDirectLinkKey(device?.deviceKey)) return undefined;
		const devices = this.read();
		const record = this.toRecord(device);
		const existing = devices[record.keyHash];
		devices[record.keyHash] = {
			...record,
			trustedAt: existing ? existing.trustedAt : record.trustedAt,
		};
		this.write(devices);
		return devices[record.keyHash];
	}

	untrust(keyHash: string): void {
		if (!keyHash) return;
		const devices = this.read();
		if (!Object.hasOwn(devices, keyHash)) return;
		delete devices[keyHash];
		this.write(devices);
	}

	/** refresh the connection details of a device that just proved its key */
	touch(keyHash: string, device: Device): void {
		if (!keyHash) return;
		const devices = this.read();
		const existing = devices[keyHash];
		if (!existing) return;
		devices[keyHash] = {
			...existing,
			deviceUID: device.deviceUID || existing.deviceUID,
			deviceType: device.deviceType || existing.deviceType,
			deviceOS: device.deviceOS || existing.deviceOS,
			deviceBrowser: device.deviceBrowser || existing.deviceBrowser,
			deviceIP: device.deviceIP || existing.deviceIP,
			deviceScreenWidth: device.deviceScreenWidth || existing.deviceScreenWidth,
			deviceScreenHeight:
				device.deviceScreenHeight || existing.deviceScreenHeight,
			lastConnectedAt: Date.now(),
		};
		this.write(devices);
	}

	/** the key hash of a device that just proved itself, for logging */
	static keyHashOf(key: string): string {
		return buildDeviceKeyHash(key);
	}
}