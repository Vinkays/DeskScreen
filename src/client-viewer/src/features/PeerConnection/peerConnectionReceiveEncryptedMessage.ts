import { ErrorMessage } from '../../components/ErrorDialog/ErrorMessageEnum';
import { setDeviceTrustedLocally } from '../../utils/deviceIdentity';
import { buildDirectLinkProof, peekDirectLinkKey } from '../../utils/directLinkKey';
import { process as processMessage } from '../../utils/message';
import PeerConnectionUserIsNotDefinedError from './errors/PeerConnectionUserIsNotDefinedError';
import NullUser from './NullUser';
import setAndShowErrorDialogMessage from './setAndShowErrorDialogMessage';

export default async (
	peerConnection: PeerConnection,
	payload: ReceiveEncryptedMessagePayload,
) => {
	if (peerConnection.user === NullUser) {
		throw new PeerConnectionUserIsNotDefinedError();
	}
	const message = await processMessage(payload);
	// const message = payload as any;
	if (message.type === 'CALL_USER') {
		peerConnection.peer?.signal(message.payload.signalData);
	}
	if (message.type === 'DENY_TO_CONNECT') {
		setAndShowErrorDialogMessage(peerConnection, ErrorMessage.DENY_TO_CONNECT);
	}
	if (message.type === 'DISCONNECT_BY_HOST_MACHINE_USER') {
		// the host hung up on this viewer: while a frame is up the player marks it
		// with its own red notice, which keeps the last picture instead of covering
		// it with a dialog
		if (peerConnection.isStreamStarted) {
			peerConnection.notifyConnectionLost();
		} else {
			setAndShowErrorDialogMessage(peerConnection, ErrorMessage.DISCONNECTED);
		}
	}
	if (message.type === 'ALLOWED_TO_CONNECT') {
		peerConnection.UIHandler.hostAllowedToConnectCallback();
	}
	if (message.type === 'TRUST_CHALLENGE') {
		const nonce = message.payload?.nonce || '';
		// a device without a key simply does not answer, so the host treats it
		// as a new device instead of seeing a proof for an unknown key
		const key = peekDirectLinkKey();
		const proof = buildDirectLinkProof(key, nonce);
		if (proof) {
			peerConnection.sendEncryptedMessage({
				type: 'TRUST_PROOF',
				payload: { nonce, proof },
			});
		}
	}
	if (message.type === 'TRUST_KEY_REQUEST') {
		// the host just allowed this device by hand and does not know the key it
		// still holds, so hand that key over once and become a direct link again
		const key = peekDirectLinkKey();
		if (key) {
			peerConnection.sendEncryptedMessage({
				type: 'TRUST_KEY_SHARE',
				payload: { deviceKey: key },
			});
			setDeviceTrustedLocally(true);
			peerConnection.UIHandler.trustStatusChangedCallback('granted');
		}
	}
	if (message.type === 'TRUST_GRANTED') {
		setDeviceTrustedLocally(true);
		peerConnection.UIHandler.trustStatusChangedCallback('granted');
	}
	if (message.type === 'TRUST_DENIED') {
		setDeviceTrustedLocally(false);
		peerConnection.UIHandler.trustStatusChangedCallback('denied');
	}
	if (message.type === 'APP_LANGUAGE') {
		peerConnection.UIHandler.setAppLanguageCallback(message.payload.value);
	}
};
