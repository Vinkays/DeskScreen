import { IpcEvents } from '../../../common/IpcEvents.enum';
import type { Device } from '../../../common/Device';
import { process as processMessage } from './message';

export type CallAcceptedMessageWithPayload = {
	type: 'CALL_ACCEPTED';
	payload: {
		signalData: string;
	};
};

export type CallUserMessageWithPayload = {
	type: 'CALL_USER';
	payload: {
		signalData: string;
	};
};

export type DeviceDetailsMessageWithPayload = {
	type: 'DEVICE_DETAILS';
	payload: {
		deviceUID: string;
		deviceType: string;
		os: string;
		browser: string;
		deviceScreenWidth: number;
		deviceScreenHeight: number;
	};
};

export type GetAppLanguageMessageWithPayload = {
	type: 'GET_APP_LANGUAGE';
	payload: Record<string, unknown>;
};

export type AppLanguageMessageWithPayload = {
	type: 'APP_LANGUAGE';
	payload: {
		value: string;
	};
};

export type DenyToConnectMessageWithPayload = {
	type: 'DENY_TO_CONNECT';
	payload: Record<string, unknown>;
};

export type AllowedToConnectMessageWithPayload = {
	type: 'ALLOWED_TO_CONNECT';
	payload: Record<string, unknown>;
};

export type DisconnectByHostMachineUserMessageWithPayload = {
	type: 'DISCONNECT_BY_HOST_MACHINE_USER';
	payload: Record<string, unknown>;
};

export type RequestTrustMessageWithPayload = {
	type: 'REQUEST_TRUST';
	payload: {
		deviceKey?: string;
	};
};

export type TrustChallengeMessageWithPayload = {
	type: 'TRUST_CHALLENGE';
	payload: {
		nonce: string;
	};
};

export type TrustProofMessageWithPayload = {
	type: 'TRUST_PROOF';
	payload: {
		nonce: string;
		proof: string;
	};
};

export type TrustKeyShareMessageWithPayload = {
	type: 'TRUST_KEY_SHARE';
	payload: {
		deviceKey?: string;
	};
};

export type ProcessedMessage =
	| CallAcceptedMessageWithPayload
	| CallUserMessageWithPayload
	| DeviceDetailsMessageWithPayload
	| GetAppLanguageMessageWithPayload
	| AppLanguageMessageWithPayload
	| DenyToConnectMessageWithPayload
	| AllowedToConnectMessageWithPayload
	| DisconnectByHostMachineUserMessageWithPayload
	| RequestTrustMessageWithPayload
	| TrustChallengeMessageWithPayload
	| TrustProofMessageWithPayload
	| TrustKeyShareMessageWithPayload;

/** how long the host waits for the key proof before asking the user */
const TRUST_PROOF_TIMEOUT_MS = 1500;

/** repeated challenge sends, for viewers that miss the first one on page load */
const CHALLENGE_RETRY_DELAYS_MS = [450, 950];

const logTrust = (line: string): void => {
	try {
		window.electron?.ipcRenderer?.send('trust-debug-log', `[helper] ${line}`);
	} catch {
		/* logging must never break the connection flow */
	}
};

const createNonce = (): string => {
	const cryptoObj = window.crypto;
	if (cryptoObj?.getRandomValues) {
		const buffer = new Uint8Array(16);
		cryptoObj.getRandomValues(buffer);
		return Array.from(buffer)
			.map((byte) => byte.toString(16).padStart(2, '0'))
			.join('');
	}
	return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
};

const senderOf = (payload: ReceiveEncryptedMessagePayload): string => {
	const anyPayload = payload as unknown as {
		payload?: { username?: string };
		username?: string;
	};
	return anyPayload?.payload?.username || anyPayload?.username || '';
};

export function handleDeviceIPMessage(
	deviceIP: string,
	peerConnection: PeerConnection,
	link: PeerLink,
	message: ProcessedMessage,
): void {
	if (message.type !== 'DEVICE_DETAILS') return;
	const device = {
		id: Math.random().toString(),
		deviceUID: message.payload.deviceUID || '',
		deviceKey: '',
		deviceIP,
		deviceType: message.payload.deviceType,
		deviceOS: message.payload.os,
		deviceBrowser: message.payload.browser,
		deviceScreenWidth: message.payload.deviceScreenWidth,
		deviceScreenHeight: message.payload.deviceScreenHeight,
		sharingSessionID: peerConnection.sharingSessionID,
		deviceRoomId: peerConnection.roomID,
	} as Device;
	link.device = device;

	// ask the device to prove it still holds its key; a device that does not
	// answer in time is handled like a brand new device
	const nonce = createNonce();
	link.trustChallengeNonce = nonce;
	link.pendingTrustDevice = { ...device };
	peerConnection.sendTrustChallenge(nonce, link);
	logTrust(
		`trust: challenge sent to uid="${device.deviceUID}" viewer="${link.partner.username.slice(
			0,
			8,
		)}"`,
	);

	// a freshly loaded viewer page can miss the very first challenge (its socket
	// listeners are still being wired up), so repeat the same nonce a couple of
	// times before falling back to the approval flow
	CHALLENGE_RETRY_DELAYS_MS.forEach((delay) => {
		window.setTimeout(() => {
			if (link.trustChallengeNonce !== nonce) return;
			peerConnection.sendTrustChallenge(nonce, link);
			logTrust(
				`trust: challenge retry after ${delay}ms for uid="${device.deviceUID}"`,
			);
		}, delay);
	});

	window.setTimeout(() => {
		if (link.trustChallengeNonce !== nonce) return;
		link.trustChallengeNonce = '';
		const pending = link.pendingTrustDevice as Device | null;
		link.pendingTrustDevice = null;
		if (!pending) return;
		logTrust(`trust: no answer for uid="${pending.deviceUID}" after retries`);
		peerConnection.onDeviceConnectedCallback({
			...pending,
			deviceKeyNonce: nonce,
			deviceKeyProof: '',
		});
	}, TRUST_PROOF_TIMEOUT_MS);
}

export const handleRecieveEncryptedMessage = async (
	peerConnection: PeerConnection,
	payload: ReceiveEncryptedMessagePayload,
): Promise<void> => {
	let message: ProcessedMessage;
	try {
		message = await processMessage(payload);
	} catch (e) {
		console.error('failed to process incoming message', e, payload);
		return;
	}

	// which viewer sent this: the encrypted envelope carries the sender name, and
	// every viewer keeps its own peer, trust state and offer queue
	const senderUsername = senderOf(payload);
	const link = senderUsername
		? peerConnection.ensureLink({ username: senderUsername })
		: peerConnection.getPendingLink();
	if (!link) {
		logTrust('message dropped: no viewer link matched the sender');
		return;
	}

	if (message.type === 'CALL_ACCEPTED') {
		link.peer.signal(message.payload.signalData);
	}
	if (message.type === 'DEVICE_DETAILS') {
		peerConnection.socket.emit(
			'GET_IP_BY_SOCKET_ID',
			payload.fromSocketID,
			(deviceIP: string) => {
				// TODO: need to add myIP in client message.payload.myIP, then if retrieved deviceIP and myIP from client don't match, we were spoofed, then we can interrupt connection immediately!
				handleDeviceIPMessage(deviceIP, peerConnection, link, message);
			},
		);
	}
	if (message.type === 'TRUST_PROOF') {
		const expectedNonce = link.trustChallengeNonce;
		const pending = link.pendingTrustDevice as Device | null;
		const nonce = message.payload?.nonce || '';
		const proof = message.payload?.proof || '';
		if (!pending || !expectedNonce || nonce !== expectedNonce || !proof) {
			logTrust(
				`trust: proof ignored (pending=${Boolean(pending)} nonceMatch=${
					nonce === expectedNonce
				} hasProof=${Boolean(proof)})`,
			);
			return;
		}
		logTrust(`trust: proof accepted for uid="${pending.deviceUID}"`);
		link.trustChallengeNonce = '';
		link.pendingTrustDevice = null;
		link.device = {
			...pending,
			deviceKeyProof: proof,
			deviceKeyNonce: nonce,
		};
		peerConnection.onDeviceConnectedCallback({
			...pending,
			deviceKeyProof: proof,
			deviceKeyNonce: nonce,
		});
	}
	if (message.type === 'REQUEST_TRUST') {
		// the key is handed over exactly once, at the moment the host user
		// approves the device
		const grantedKey = message.payload?.deviceKey || '';
		link.device = {
			...link.device,
			deviceKey: grantedKey,
		};
		peerConnection.notifyTrustRequestedByPartner(link);
	}
	if (message.type === 'TRUST_KEY_SHARE') {
		// the user just approved this device, and the device still holds a key
		// this machine had forgotten, so store it again for the next visit
		const sharedKey = (message.payload?.deviceKey || '').trim();
		const device = link.device as Device;
		if (!sharedKey || !device?.deviceUID) return;
		link.device = {
			...device,
			deviceKey: sharedKey,
		};
		const stored = await window.electron.ipcRenderer.invoke(
			IpcEvents.TrustDevice,
			{ ...device, deviceKey: sharedKey },
		);
		window.electron.ipcRenderer.send(
			'trust-debug-log',
			`[helper] key re-learned after manual approval, stored=${Boolean(stored)}`,
		);
	}
	if (message.type === 'GET_APP_LANGUAGE') {
		const appLanguage = await window.electron.ipcRenderer.invoke(
			IpcEvents.GetAppLanguage,
		);
		void peerConnection.sendEncryptedMessage(
			{ type: 'APP_LANGUAGE', payload: { value: appLanguage } },
			link.partner.username,
		);
	}
};