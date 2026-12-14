import handleCreatePeer from './handleCreatePeer';
import NullSimplePeer from './NullSimplePeer';

/**
 * Every user that is not this helper is a viewer, and each one gets its own
 * link. Nothing is locked when the first viewer arrives: the room stays open so
 * up to the configured number of viewers can watch the same window.
 */
export default async function handleSocketUserEnter(
	peerConnection: PeerConnection,
	payload: { users: PartnerPeerUser[] },
): Promise<void> {
	const viewers = payload.users.filter((user) => {
		return peerConnection.user.username !== user.username;
	});

	// Links are NOT pruned from this list: a room snapshot can miss a viewer that
	// is still watching, and dropping its link here would kill a live stream. Only
	// the explicit "this viewer left" event removes a link.

	for (const viewer of viewers) {
		const isNew = !peerConnection.getLinkByUsername(viewer.username);
		const link = peerConnection.ensureLink(viewer);
		if (!isNew) continue;
		window.electron?.ipcRenderer?.send(
			'trust-debug-log',
			`[helper] viewer "${viewer.username.slice(0, 8)}" joined, links=${
				peerConnection.links.size
			}`,
		);
		// a viewer that joins while the screen is already being shared needs its
		// own peer right away; an offer is generated but only sent once the host
		// approves that device
		if (peerConnection.localStream && link.peer === NullSimplePeer) {
			try {
				await handleCreatePeer(peerConnection, link);
			} catch (error) {
				window.electron?.ipcRenderer?.send(
					'trust-debug-log',
					`[helper] failed to create peer for viewer "${viewer.username.slice(
						0,
						8,
					)}": ${String(error)}`,
				);
			}
		}
	}

	// a link whose peer never negotiated anything belongs to a viewer that is
	// already gone (the room snapshot is the freshest list we have). It is
	// dropped here so the host does not keep addressing offers to a dead socket,
	// which is one way a viewer stays black. A link that streams, or is only
	// waiting for its offer to be answered, is never touched.
	for (const [username, link] of peerConnection.links) {
		if (viewers.some((viewer) => viewer.username === username)) continue;
		if (link.isCallStarted) continue;
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const pc: RTCPeerConnection | undefined = (link.peer as any)?._pc;
		const neverNegotiated = !pc || pc.connectionState === 'new';
		if (!neverNegotiated) continue;
		window.electron?.ipcRenderer?.send(
			'trust-debug-log',
			`[helper] ghost link "${username.slice(
				0,
				8,
			)}" dropped (not in the room list, peer never negotiated)`,
		);
		peerConnection.removeLink(username);
	}
}