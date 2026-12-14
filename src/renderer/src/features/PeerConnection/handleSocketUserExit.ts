/**
 * A viewer left the room. Only the username the server reported is touched: the
 * session, the room and every other viewer keep going. The older whole-list
 * "user exit" event is ignored on purpose, because an incomplete room snapshot
 * would drop links of viewers that are still watching.
 */
export default function handleSocketUserExit(
	peerConnection: PeerConnection,
	leftUsername?: string,
): void {
	if (!leftUsername) return;
	const link = peerConnection.links.get(leftUsername);
	if (!link) return;

	window.electron?.ipcRenderer?.send(
		'trust-debug-log',
		`[helper] viewer "${leftUsername.slice(0, 8)}" left, link dropped`,
	);

	const deviceID = link.device?.id;
	if (deviceID && !link.isCallStarted) {
		// the host may still be looking at this viewer's approval dialog; the request
		// is withdrawn so the dialog moves on instead of approving a ghost
		window.electron?.ipcRenderer?.send('pending-viewer-unreachable', deviceID);
		window.electron?.ipcRenderer?.send(
			'trust-debug-log',
			`[helper] pending viewer "${deviceID}" left before approval, request dropped`,
		);
	}
	if (deviceID && link.isCallStarted) {
		// freed per device, so the counters of the other viewers stay right
		void window.electron?.ipcRenderer?.invoke(
			'disconnect-device-by-id',
			deviceID,
		);
		window.electron?.ipcRenderer?.send(
			'trust-debug-log',
			`[helper] viewer "${leftUsername.slice(
				0,
				8,
			)}" gone, freed its viewer slot`,
		);
	}

	peerConnection.removeLink(leftUsername);
}