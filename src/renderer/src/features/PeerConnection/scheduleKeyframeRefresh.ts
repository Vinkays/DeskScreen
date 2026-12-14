/**
 * A screen full of text is encoded once and then only patched with tiny
 * inter-frame deltas: a static desktop produces almost no new pixels, so the
 * viewer keeps the quality of the very first keyframe forever. That first
 * keyframe is also encoded while the bandwidth estimate is still walking up from
 * a few hundred kbps, which is why text looks washed out even though throughput
 * later looks idle.
 *
 * Pausing and resuming the encoding makes the sender emit a real keyframe, now at
 * the settled bitrate. It has to be scheduled from the moment the call actually
 * starts, not from peer creation: the peer is built as soon as a device is
 * detected, which can be well before a source is picked and sharing begins.
 */
function debugLog(message: string): void {
	window.electron?.ipcRenderer?.send('trust-debug-log', `[helper] ${message}`);
}

export default function scheduleKeyframeRefresh(
	peerConnection: PeerConnection,
	link?: PeerLink,
): void {
	const refresh = (label: string): void => {
		// the viewer is optional only because the signature predates multi-viewer
		const targetPeer = link ? link.peer : peerConnection.peer;
		// simple-peer keeps its RTCPeerConnection on a private field
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const pc: RTCPeerConnection | undefined = (targetPeer as any)?._pc;
		if (!pc) return;
		const sender = pc
			.getSenders()
			.find((candidate) => candidate.track?.kind === 'video');
		if (!sender) {
			debugLog(
				`keyframe ${label}: no video sender (conn=${pc.connectionState})`,
			);
			return;
		}

		const parameters = sender.getParameters();
		if (!parameters.encodings || parameters.encodings.length === 0) {
			debugLog(
				`keyframe ${label}: sender has no encodings (conn=${pc.connectionState})`,
			);
			return;
		}
		parameters.encodings[0].active = false;
		sender
			.setParameters(parameters)
			.then(() => {
				window.setTimeout(() => {
					const resumed = sender.getParameters();
					if (!resumed.encodings || resumed.encodings.length === 0) return;
					resumed.encodings[0].active = true;
					sender
						.setParameters(resumed)
						.then(() => {
							// the toggle is only worth anything if the encoder really emits
							// a keyframe, so count them instead of trusting the call
							window.setTimeout(() => {
								pc.getStats()
									.then((report) => {
										report.forEach((stat) => {
											if (stat.type !== 'outbound-rtp') return;
											if (stat.kind !== 'video') return;
											// conn + active say whether a silent encoder is a dead
											// link or an encoding that never came back on
											debugLog(
												`keyframe ${label}: keyFrames=${
													stat.keyFramesEncoded
												} frames=${stat.framesEncoded} MB=${(
													(stat.bytesSent ?? 0) / 1048576
												).toFixed(2)} conn=${pc.connectionState} active=${
													sender.getParameters().encodings?.[0]?.active
												}`,
											);
										});
									})
									.catch(() => undefined);
							}, 900);
						})
						.catch((error: Error) => {
							debugLog(`keyframe ${label}: resume encoding failed: ${error.message}`);
							console.error('failed to resume encoding', error);
						});
				}, 300);
			})
			.catch((error: Error) => {
				debugLog(`keyframe ${label}: pause encoding failed: ${error.message}`);
				console.error('failed to pause encoding', error);
			});
	};

	window.setTimeout(() => refresh('10s'), 10000);
	window.setTimeout(() => refresh('30s'), 30000);
}