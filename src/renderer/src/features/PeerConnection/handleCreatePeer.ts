import handlePeerOnData from './handlePeerOnData';
import NullSimplePeer from './NullSimplePeer';
import preferH264SdpTransform from './preferH264SdpTransform';
import watchVideoFrames from './watchVideoFrames';

/**
 * A screen full of text needs more than the default ~2.5 Mbps, otherwise the
 * encoder smears thin strokes and fast changing digits into mush. Resolution is
 * kept ahead of frame rate on purpose: for reading text a stable sharp frame
 * beats a smooth blurry one.
 */
function tuneVideoSenderBitrate(link: PeerLink): void {
	// simple-peer keeps its RTCPeerConnection on a private field
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const pc: RTCPeerConnection | undefined = (link.peer as any)._pc;
	if (!pc) return;

	pc.getSenders().forEach((sender) => {
		if (sender.track?.kind !== 'video') return;
		const parameters = sender.getParameters();
		if (!parameters.encodings || parameters.encodings.length === 0) {
			parameters.encodings = [{}];
		}
		parameters.encodings.forEach((encoding) => {
			encoding.maxBitrate = 30_000_000;
			encoding.maxFramerate = 30;
		});
		parameters.degradationPreference = 'maintain-resolution';
		sender.setParameters(parameters).catch((error: Error) => {
			console.error('failed to tune video sender', error);
		});
	});

	// 'signal' fires once per ICE candidate, so the sampler and the encoder
	// settings must be applied once per peer instead of once per candidate
	if (link.statsTimer) return;

	// live per-viewer numbers: what the encoder really produced, sent to the main
	// process so the host UI can show one kbps value per stream. The loop stops
	// by itself once the viewer's peer is torn down.
	let lastSample: { bytes: number; at: number } | null = null;
	const sampleOutboundStats = (): void => {
		if (link.peer === NullSimplePeer || pc.connectionState === 'closed') {
			window.clearInterval(link.statsTimer);
			link.statsTimer = 0;
			return;
		}
		void pc.getStats().then((report) => {
			report.forEach((stat) => {
				if (stat.type !== 'outbound-rtp') return;
				const kind = stat.kind ?? stat.mediaType;
				if (kind !== 'video') return;
				const bytesSent = stat.bytesSent ?? 0;
				const now = Date.now();
				// a fresh stream resets the counter, so a negative delta means restart
				// bits per millisecond is already kilobits per second
				const kbps =
					lastSample && bytesSent >= lastSample.bytes
						? Math.round(
								((bytesSent - lastSample.bytes) * 8) /
									Math.max(1, now - lastSample.at),
							)
						: 0;
				lastSample = { bytes: bytesSent, at: now };
				if (link.device.id) {
					window.electron?.ipcRenderer?.send('viewer-stream-stats', {
						deviceId: link.device.id,
						kbps,
						fps: Math.round(stat.framesPerSecond ?? 0),
						width: stat.frameWidth ?? 0,
						height: stat.frameHeight ?? 0,
						qualityLimit: String(stat.qualityLimitationReason ?? ''),
						sampledAt: now,
					});
				}
			});
		});
	};
	link.statsTimer = window.setInterval(sampleOutboundStats, 2000);
	window.setTimeout(sampleOutboundStats, 1200);
}

/**
 * Builds the peer for one viewer on top of the stream the whole session shares.
 * The same track is handed to every peer: each RTCPeerConnection encodes its own
 * copy, so viewers stay independent of each other.
 */
export default function handleCreatePeer(
	peerConnection: PeerConnection,
	link: PeerLink,
): Promise<void> {
	return new Promise((resolve, reject) => {
		// cleanup existing peer before creating new one
		if (link.peer !== NullSimplePeer) {
			try {
				link.peer.removeAllListeners();
				link.peer.destroy();
			} catch (error) {
				console.error('Error cleaning up existing peer:', error);
			}
			link.peer = NullSimplePeer;
		}

		// clear old signals and reset call state for this viewer only
		link.signalsDataToCallUser = [];
		link.isCallStarted = false;
		link.isCallPeerPending = false;
		if (link.statsTimer) {
			window.clearInterval(link.statsTimer);
			link.statsTimer = 0;
		}

		if (!peerConnection.localStream) {
			reject(new Error('capture stream is not ready'));
			return;
		}

		try {
			// eslint-disable-next-line @typescript-eslint/ban-ts-comment
			// @ts-ignore
			link.peer = new SimplePeer({
				initiator: true,
				config: { iceServers: [] },
				sdpTransform: preferH264SdpTransform,
			});
		} catch (error) {
			reject(error);
			return;
		}

		link.peer.addStream(peerConnection.localStream);

		// a black picture with frames=0 in the stats can come from very different
		// places (ICE never connected, a stopped capture track, a paused encoding),
		// so the state of the connection and of the track it encodes is logged
		// whenever it changes instead of guessing afterwards
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const createdPc: RTCPeerConnection | undefined = (link.peer as any)._pc;
		if (createdPc) {
			const logPeerState = (tag: string): void => {
				const track = peerConnection.localStream?.getVideoTracks()[0];
				window.electron?.ipcRenderer?.send(
					'trust-debug-log',
					`[helper] peer ${tag}: conn=${createdPc.connectionState} ice=${
						createdPc.iceConnectionState
					} senders=${createdPc.getSenders().length} track=${
						track ? track.readyState : 'none'
					} muted=${track ? String(track.muted) : '-'} enabled=${
						track ? String(track.enabled) : '-'
					}`,
				);
			};
			createdPc.addEventListener('connectionstatechange', () =>
				logPeerState('connection'),
			);
			createdPc.addEventListener('iceconnectionstatechange', () =>
				logPeerState('ice'),
			);
			window.setTimeout(() => logPeerState('after-5s'), 5000);
		}

		link.peer.on('signal', (data: string) => {
			// fired when simple peer and webrtc done preparation to start call on peerConnection machine
			link.signalsDataToCallUser.push(data);
			tuneVideoSenderBitrate(link);
			// the host asked to call before the offer existed (capture stream
			// was not ready yet), so flush the request now
			if (link.isCallPeerPending) {
				peerConnection.callLink(link);
				return;
			}
			// trickle: candidates produced after the first offer still have to reach
			// the viewer, otherwise ICE never completes and the picture stays black
			if (link.isCallStarted) {
				void peerConnection.sendEncryptedMessage(
					{ type: 'CALL_USER', payload: { signalData: data } },
					link.partner.username,
				);
			}
		});

		link.peer.on('data', (data: string) => {
			handlePeerOnData(peerConnection, link, data);
		});

		// ensure cleanup on peer end/error to prevent dangling link
		const handlePeerFailure = (reason: string, detail?: unknown): void => {
			const partnerId = link.device.id ?? '';
			window.electron?.ipcRenderer?.send(
				'trust-debug-log',
				`[helper] peer ${reason} partner="${partnerId}" user="${link.partner.username.slice(
					0,
					8,
				)}" detail=${
					detail instanceof Error
						? `${detail.name}: ${detail.message}`
						: String(detail ?? '')
				}`,
			);
			// dropping one viewer must never take the room or the other viewers down
			try {
				link.peer.removeAllListeners();
				link.peer.destroy();
			} catch (error) {
				console.error('Error destroying failed peer:', error);
			}
			link.peer = NullSimplePeer;
			link.signalsDataToCallUser = [];
			link.isCallStarted = false;
			link.isCallPeerPending = false;
			if (link.statsTimer) {
				window.clearInterval(link.statsTimer);
				link.statsTimer = 0;
			}
			if (partnerId) {
				void window.electron?.ipcRenderer?.invoke(
					'disconnect-device-by-id',
					partnerId,
				);
			}
		};

		link.peer.on('close', () => {
			handlePeerFailure('closed');
		});

		link.peer.on('error', (e: Error) => {
			console.error('peerConnection peer error', e);
			handlePeerFailure('error', e);
		});
		// a connected peer that never encodes anything is the black screen the
		// viewer reports, so the first seconds of every peer are watched
		watchVideoFrames(peerConnection, link);
		resolve(undefined);
	});
}