import NullSimplePeer from './NullSimplePeer';

/**
 * A connected peer with `framesEncoded=0` is the black screen users see: ICE is
 * up, the viewer is happy, and nothing is ever encoded. The cause differs per
 * run (a capture track that never delivers a frame, a sender that was replaced
 * while the encoder was already running), so instead of guessing the peer is
 * watched for the first seconds of its life and repaired when it stays silent.
 *
 * Stage 1 rebuilds the capture and hands the fresh track to the sender, stage 2
 * replaces the peer itself when even a fresh track encodes nothing.
 */
const SILENT_LIMIT_MS = 6000;
const GIVE_UP_LIMIT_MS = 18000;

function log(message: string): void {
	window.electron?.ipcRenderer?.send('trust-debug-log', `[helper] ${message}`);
}

export default function watchVideoFrames(
	peerConnection: PeerConnection,
	link: PeerLink,
	attempt = 0,
): void {
	const tag = link.partner.username.slice(0, 8);
	const startedAt = Date.now();
	let repairedTrack = false;
	let repairing = false;

	const probe = async (): Promise<void> => {
		if (repairing) return;
		const peer = link.peer;
		if (peer === NullSimplePeer) {
			window.clearInterval(timer);
			return;
		}
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const pc: RTCPeerConnection | undefined = (peer as any)?._pc;
		if (!pc || pc.connectionState === 'closed') {
			window.clearInterval(timer);
			return;
		}
		if (pc.connectionState !== 'connected') return;

		let frames: number | null = null;
		try {
			const report = await pc.getStats();
			report.forEach((stat) => {
				if (stat.type !== 'outbound-rtp') return;
				const kind = stat.kind ?? stat.mediaType;
				if (kind !== 'video') return;
				frames = stat.framesEncoded ?? 0;
			});
		} catch {
			return;
		}
		if (frames === null) return;
		if (frames > 0) {
			window.clearInterval(timer);
			if (repairedTrack) log(`frames watchdog: viewer ${tag} is encoding again`);
			return;
		}

		const elapsed = Date.now() - startedAt;
		if (!repairedTrack && elapsed >= SILENT_LIMIT_MS) {
			repairedTrack = true;
			repairing = true;
			log(
				`frames watchdog: viewer ${tag} connected but frames=0 after ${elapsed}ms, rebuilding the capture`,
			);
			try {
				await peerConnection.restartVideoCapture();
			} catch (error) {
				log(
					`frames watchdog: capture rebuild failed: ${
						error instanceof Error ? error.message : String(error)
					}`,
				);
			}
			repairing = false;
			return;
		}

		if (repairedTrack && elapsed >= GIVE_UP_LIMIT_MS && attempt < 1) {
			window.clearInterval(timer);
			repairing = true;
			log(
				`frames watchdog: viewer ${tag} still has frames=0, recreating its peer`,
			);
			try {
				// handleCreatePeer destroys the existing peer and starts a fresh
				// negotiation with whatever stream is live by then
				const { default: handleCreatePeer } = await import('./handleCreatePeer');
				await handleCreatePeer(peerConnection, link);
				peerConnection.callLink(link);
				watchVideoFrames(peerConnection, link, attempt + 1);
			} catch (error) {
				log(
					`frames watchdog: peer recreation failed: ${
						error instanceof Error ? error.message : String(error)
					}`,
				);
			}
			repairing = false;
		}
	};

	const timer = window.setInterval(() => {
		void probe();
	}, 2000);
	window.setTimeout(() => {
		void probe();
	}, 1500);
}