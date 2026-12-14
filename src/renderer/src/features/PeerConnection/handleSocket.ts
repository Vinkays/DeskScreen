import handleSocketUserEnter from './handleSocketUserEnter';
import handleSocketUserExit from './handleSocketUserExit';

/** a lost socket is worth retrying: the signaling room can be refused for a
 * moment while the waiting session is being (re)created */
const MAX_REJOIN_ATTEMPTS = 10;

function log(message: string): void {
	window.electron?.ipcRenderer?.send('trust-debug-log', `[helper] ${message}`);
}

export default function handleSocket(peerConnection: PeerConnection): void {
	peerConnection.socket.removeAllListeners();

	// the server ignores everything that arrives before it finished setting up the
	// room (it throttles new connections for half a second), so a single
	// USER_ENTER right after connect can be lost and the host would never appear
	// in the room. Re-send it once when no answer came back.
	let enteredRoom = false;
	let rejoinAttempts = 0;
	let rejoinTimer: number | undefined;

	// the server hangs up on purpose when it cannot accept the room yet
	// ("invalid-room" / capacity). socket.io never reconnects by itself after a
	// server side disconnect, and giving up here used to tear the whole session
	// down, so the room was left without an owner socket: viewers saw "host
	// missing", no approval dialog and no picture until the app was restarted.
	const scheduleRejoin = (reason: string): void => {
		if (rejoinTimer !== undefined) return;
		rejoinAttempts += 1;
		if (rejoinAttempts > MAX_REJOIN_ATTEMPTS) {
			log(
				`socket gave up rejoining room "${peerConnection.roomID}" after ${MAX_REJOIN_ATTEMPTS} attempts (${reason})`,
			);
			peerConnection.selfDestroy();
			return;
		}
		const delay = Math.min(1000 * 2 ** (rejoinAttempts - 1), 8000);
		log(
			`socket lost (${reason}), rejoining room "${peerConnection.roomID}" in ${delay}ms (attempt ${rejoinAttempts}/${MAX_REJOIN_ATTEMPTS})`,
		);
		rejoinTimer = window.setTimeout(() => {
			rejoinTimer = undefined;
			peerConnection.socket.connect();
		}, delay);
	};

	peerConnection.socket.on('disconnect', (reason: string) => {
		// our own teardown removes the listeners first, so anything that reaches
		// this point is unexpected
		if (reason === 'io client disconnect') return;
		if (reason === 'io server disconnect') {
			scheduleRejoin(reason);
			return;
		}
		// transport hiccup: socket.io reconnects on its own, the connect handler
		// below re-enters the room
		log(
			`socket disconnected (${reason}), waiting for the automatic reconnect in room "${peerConnection.roomID}"`,
		);
	});

	peerConnection.socket.on('connect_error', (error: Error) => {
		log(`socket connect error in room "${peerConnection.roomID}": ${error.message}`);
	});

	peerConnection.socket.on('NOT_ALLOWED', (payload: { reason?: string }) => {
		log(
			`server refused this room connection: ${payload?.reason ?? 'unknown'} (room "${peerConnection.roomID}")`,
		);
	});

	peerConnection.socket.on('connect', () => {
		enteredRoom = false;
		rejoinAttempts = 0;
		peerConnection.emitUserEnter();
		window.setTimeout(() => {
			if (!enteredRoom) peerConnection.emitUserEnter();
		}, 1500);
	});

	peerConnection.socket.on(
		'USER_ENTER',
		(payload: { users: PartnerPeerUser[] }) => {
			enteredRoom = true;
			rejoinAttempts = 0;
			void handleSocketUserEnter(peerConnection, payload);
		},
	);

	// the socket is created (and starts connecting) in the constructor, so it can
	// have connected before these listeners existed. 'connect' would then never
	// fire, the host stays out of its own room and viewers see "host missing"
	// with no approval dialog and no picture. Poll the flag instead of trusting
	// the event, and stop as soon as the room answered
	if (peerConnection.socket.connected) {
		peerConnection.emitUserEnter();
	}
	let enterTries = 0;
	const enterPoller = window.setInterval(() => {
		enterTries += 1;
		if (enteredRoom || enterTries > 12) {
			window.clearInterval(enterPoller);
			return;
		}
		if (!peerConnection.socket.connected) return;
		peerConnection.emitUserEnter();
	}, 300);

	peerConnection.socket.on('USER_EXIT', () => {
		// the full room list is not reliable enough to decide who is gone (a snapshot
		// can miss a viewer that is still watching), so only the explicit USER_LEFT
		// event below removes a link
	});

	peerConnection.socket.on('USER_LEFT', (payload: { username?: string }) => {
		handleSocketUserExit(peerConnection, payload?.username);
	});

	peerConnection.socket.on(
		'MESSAGE',
		(payload: ReceiveEncryptedMessagePayload) => {
			peerConnection.receiveEncryptedMessage(payload);
		},
	);
}