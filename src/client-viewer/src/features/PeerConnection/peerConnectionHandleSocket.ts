import { ErrorMessage } from '../../components/ErrorDialog/ErrorMessageEnum';
import { getDeviceUID } from '../../utils/deviceIdentity';
import {
	getBrowserFromUAParser,
	getDeviceTypeFromUAParser,
	getOSFromUAParser,
} from '../../utils/userAgentParserHelpers';
import PeerConnectionSocketNotDefined from './errors/PeerConnectionSocketNotDefined';
import setAndShowErrorDialogMessage from './setAndShowErrorDialogMessage';

export function getMyIPCallback(
	peerConnection: PeerConnection,
	ip: string,
	userAgent: string,
) {
	peerConnection.myDeviceDetails.myIP = ip;

	peerConnection.uaParser.setUA(userAgent);
	peerConnection.myDeviceDetails.myOS = getOSFromUAParser(
		peerConnection.uaParser,
	);
	peerConnection.myDeviceDetails.myDeviceType = getDeviceTypeFromUAParser(
		peerConnection.uaParser,
	);
	peerConnection.myDeviceDetails.myBrowser = getBrowserFromUAParser(
		peerConnection.uaParser,
	);

	peerConnection.initApp(peerConnection.user, ip);
}

export default (peerConnection: PeerConnection) => {
	let disconnectCount = 0;
	let isAllowed = true;
	const socket = peerConnection.socket;
	if (!socket) {
		throw new PeerConnectionSocketNotDefined();
	}

	socket.on('disconnect', () => {
		disconnectCount++;
		// a refusal already told the user why (for example the viewer limit is
		// reached); the generic "you were disconnected" must not overwrite it
		if (!isAllowed) return;
		// the host hung up while we were watching: keep the last frame and mark it
		// with the player's red notice, which explains it without hiding the screen
		if (peerConnection.isStreamStarted) {
			peerConnection.notifyConnectionLost();
			return;
		}
		// for pre-stream disconnects, wait for sustained disconnection before showing error
		if (disconnectCount > 6 && isAllowed) {
			setAndShowErrorDialogMessage(peerConnection, ErrorMessage.DISCONNECTED);
		}
	});

	socket.on('connect', () => {
		let ipCallbackReceived = false;

		// clear any existing reconnect timeout
		if (peerConnection.reconnectTimeout) {
			clearTimeout(peerConnection.reconnectTimeout);
		}

		peerConnection.reconnectTimeout = setTimeout(() => {
			if (!ipCallbackReceived && isAllowed) {
				console.log('GET_MY_IP callback not received, reconnecting socket');
				socket.disconnect();
				socket.connect();
			}
		}, 2500); // 2 seconds timeout to wait for callback

		// clear any existing getMyIP timeout
		if (peerConnection.getMyIPTimeout) {
			clearTimeout(peerConnection.getMyIPTimeout);
		}

		peerConnection.getMyIPTimeout = setTimeout(() => {
			if (!isAllowed) return;
			socket.emit('GET_MY_IP', (ip: string) => {
				console.log('GET_MY_IP', ip);
				ipCallbackReceived = true;
				if (peerConnection.reconnectTimeout) {
					clearTimeout(peerConnection.reconnectTimeout);
					peerConnection.reconnectTimeout = null;
				}
				getMyIPCallback(peerConnection, ip, window.navigator.userAgent);
			});
		}, 500);
	});

	socket.on('NOT_ALLOWED', (payload?: { reason?: string }) => {
		isAllowed = false;
		setAndShowErrorDialogMessage(
			peerConnection,
			payload?.reason === 'viewer-slot-taken'
				? ErrorMessage.VIEWER_SLOT_TAKEN
				: ErrorMessage.NOT_ALLOWED,
		);
	});

	socket.on('USER_ENTER', (payload: { users: PartnerPeerUser[] }) => {
		if (!isAllowed) return;
		const others = payload.users.filter((v) => {
			return peerConnection.user.username !== v.username;
		});
		// the room may also list other viewers: the partner is the owner (host),
		// anything else would be a viewer that cannot send the screen
		const host = others.find((user) => user.isOwner) ?? others[0];

		if (!host) return;
		if (peerConnection.partner?.username === host.username) return;

		peerConnection.partner = host;

		peerConnection.sendEncryptedMessage({
			type: 'DEVICE_DETAILS',
			// TODO: add deviceIP in this payload
			// the key itself is not sent here; the host challenges us instead
			payload: {
				deviceUID: getDeviceUID(),
				os: peerConnection.myDeviceDetails.myOS,
				deviceType: peerConnection.myDeviceDetails.myDeviceType,
				browser: peerConnection.myDeviceDetails.myBrowser,
				deviceScreenWidth: window.screen.width,
				deviceScreenHeight: window.screen.height,
			},
		});

		peerConnection.sendEncryptedMessage({
			type: 'GET_APP_LANGUAGE',
			payload: {},
		});

		// clear any existing timeout
		if (peerConnection.setMyDeviceDetailsTimeout) {
			clearTimeout(peerConnection.setMyDeviceDetailsTimeout);
		}

		peerConnection.setMyDeviceDetailsTimeout = setTimeout(() => {
			peerConnection.UIHandler.setMyDeviceDetails({
				myIP: peerConnection.myDeviceDetails.myIP,
				myOS: peerConnection.myDeviceDetails.myOS,
				myBrowser: peerConnection.myDeviceDetails.myBrowser,
				myDeviceType: peerConnection.myDeviceDetails.myDeviceType,
				myRoomId: peerConnection.roomId,
			});
		}, 100);
	});

	// peerConnection.socket.on('USER_EXIT', (payload: any) => {
	//   // peerConnection.props.receiveUnencryptedMessage('USER_EXIT', payload);
	// });

	socket.on('MESSAGE', (payload: ReceiveEncryptedMessagePayload) => {
		if (!isAllowed) return;
		peerConnection.receiveEncryptedMessage(payload);
	});

	socket.on('ROOM_LOCKED', () => {
		setAndShowErrorDialogMessage(peerConnection, ErrorMessage.DENY_TO_CONNECT);
	});
};
