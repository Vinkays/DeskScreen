// override console early to catch all logs in helper renderer
import {
	overrideGlobalConsole,
	startConsoleRateLimiting,
} from '../../common/rateLimitedConsole';

overrideGlobalConsole();
startConsoleRateLimiting();

import { IpcEvents } from '../../common/IpcEvents.enum';
import { ALL_VIEWERS_MARK } from '../../common/allViewersMark';
import PeerConnection from './features/PeerConnection';

const loadDevelopmentText = (): void => {
	const root = document.getElementById('root');
	if (root) {
		const h1 = document.createElement('h1');
		h1.textContent =
			'This is a client connection WebRTC electron renderer helper window.';
		root.appendChild(h1);

		const h2Mode = document.createElement('h2');
		h2Mode.textContent = 'It is shown only in Dev mode';
		root.appendChild(h2Mode);

		const h2F12 = document.createElement('h2');
		h2F12.textContent =
			'Press F12 to open Development Tools for this renderer window to debug webrtc with one connected client.';
		root.appendChild(h2F12);
	} else {
		console.error('Root element not found.');
	}
};

export function handleIpcRenderer(): void {
	window.electron.ipcRenderer.on('start-peer-connection', () => {
		let peerConnection: PeerConnection | undefined;
		// devices whose call was requested before the capture stream existed, so
		// the offer is sent once the video track is actually there
		const pendingCallDeviceIds = new Set<string>();

		window.electron.ipcRenderer.on(
			'create-peer-connection-with-data',
			async (_, data) => {
				// cleanup existing peer connection before creating new one
				if (peerConnection) {
					window.electron.ipcRenderer.send(
						'trust-debug-log',
						`[helper] create-peer-connection-with-data for session ${data.sharingSessionID} replaced an existing peer (prev session ${peerConnection.sharingSessionID})`,
					);
					peerConnection.selfDestroy();
					peerConnection = undefined;
				} else {
					window.electron.ipcRenderer.send(
						'trust-debug-log',
						`[helper] create-peer-connection-with-data for session ${data.sharingSessionID}`,
					);
				}

				const port = await window.electron.ipcRenderer.invoke(
					IpcEvents.GetPort,
				);
				peerConnection = new PeerConnection(
					data.roomID,
					data.sharingSessionID,
					data.user,
					port,
				);

				peerConnection.setOnDeviceConnectedCallback((deviceData) => {
					window.electron.ipcRenderer.send('peer-connected', deviceData);
				});

				peerConnection.setOnDeviceTrustRequestedCallback((deviceData) => {
					window.electron.ipcRenderer.send(
						'device-trust-requested',
						deviceData,
					);
				});
			},
		);

		window.electron.ipcRenderer.on(
			'set-desktop-capturer-source-id',
			async (_, id) => {
				if (!peerConnection) return;
				const isSameSourceAlreadyCaptured =
					peerConnection.desktopCapturerSourceID === id &&
					peerConnection.localStream !== null;
				if (!isSameSourceAlreadyCaptured) {
					// creating the capture stream is async (getDisplayMedia), so the
					// answer is only ready after this await
					try {
						await peerConnection.setDesktopCapturerSourceID(id);
					} catch (error) {
						window.electron.ipcRenderer.send(
							'trust-debug-log',
							`[helper] capture failed for "${id}": ${error}`,
						);
					}
				}
				const captureSettings =
					peerConnection.localStream?.getVideoTracks()[0]?.getSettings() ?? {};
				window.electron.ipcRenderer.send(
					'trust-debug-log',
					`[helper] capture ready for "${id}" hasStream=${
						peerConnection.localStream !== null
					} size=${captureSettings.width ?? '?'}x${
						captureSettings.height ?? '?'
					} fps=${captureSettings.frameRate ?? '?'}`,
				);
				// one frame of the capture, at native size, saved so what the encoder
				// gets can be compared with what the viewer ends up seeing
				void (async () => {
					const stream = peerConnection?.localStream;
					if (!stream) return;
					const video = document.createElement('video');
					video.muted = true;
					video.srcObject = stream;
					await video.play().catch(() => undefined);
					await new Promise((resolve) => setTimeout(resolve, 700));
					const canvas = document.createElement('canvas');
					canvas.width = video.videoWidth;
					canvas.height = video.videoHeight;
					canvas.getContext('2d')?.drawImage(video, 0, 0);
					await window.electron.ipcRenderer.invoke(
						'save-capture-frame',
						canvas.toDataURL('image/png'),
					);
				})();

				// the host may have asked to call a viewer before the capture was
				// ready: the local track exists only now, so send those offers here
				if (pendingCallDeviceIds.size > 0) {
					if (peerConnection.localStream === null) {
						window.electron.ipcRenderer.send(
							'trust-debug-log',
							'[helper] capture produced no stream, call-peer still held',
						);
						return;
					}
					const waiting = [...pendingCallDeviceIds];
					pendingCallDeviceIds.clear();
					window.electron.ipcRenderer.send(
						'trust-debug-log',
						`[helper] deferred call-peer released after capture ready (${waiting.length} viewer(s))`,
					);
					waiting.forEach((deviceId) => {
						peerConnection?.callPeer(deviceId);
					});
				}
			},
		);

		window.electron.ipcRenderer.on(
			'call-peer',
			(_, deviceId?: string) => {
				if (!peerConnection) return;
				if (peerConnection.localStream === null) {
					// no video track yet: an offer now would carry no media, which is
					// exactly the black screen viewers used to get
					if (deviceId) pendingCallDeviceIds.add(deviceId);
					window.electron.ipcRenderer.send(
						'trust-debug-log',
						'[helper] call-peer deferred: capture stream not ready yet',
					);
					return;
				}
				peerConnection.callPeer(deviceId || undefined);
			},
		);

		window.electron.ipcRenderer.on(
			'disconnect-by-host-machine-user',
			(_, deviceId: string) => {
				if (!peerConnection) return;
				if (deviceId === ALL_VIEWERS_MARK) {
					void peerConnection.disconnectAllViewers();
					return;
				}
				void peerConnection.disconnectByHostMachineUser(deviceId);
			},
		);

		window.electron.ipcRenderer.on(
			'deny-connection-for-partner',
			(_, deviceId?: string) => {
				if (peerConnection) {
					void peerConnection.denyConnectionForPartner(deviceId || undefined);
				}
			},
		);

		window.electron.ipcRenderer.on(
			'send-user-allowed-to-connect',
			async (_, deviceId?: string) => {
				if (!peerConnection) {
					window.electron.ipcRenderer.send(
						'trust-debug-log',
						'[helper] no peerConnection when sending allowed-to-connect',
					);
					return;
				}
				try {
					peerConnection.sendUserAllowedToConnect(deviceId || undefined);
					const link = deviceId
						? peerConnection.getLinkByDeviceID(deviceId)
						: undefined;
					window.electron.ipcRenderer.send(
						'trust-debug-log',
						`[helper] ALLOWED_TO_CONNECT sent, device="${deviceId ?? ''}" user="${
							link?.partner?.username ?? ''
						}"`,
					);
					// the device answered the challenge with a key proof, but this
					// machine may no longer know that key, so ask for it once and go
					// back to a direct link instead of asking for approval every time
					const approvedPartner = link?.device;
					if (
						approvedPartner?.deviceKeyProof &&
						!approvedPartner?.deviceKey &&
						approvedPartner?.deviceKeyNonce
					) {
						const isKnown: boolean = await window.electron.ipcRenderer.invoke(
							IpcEvents.IsKeyProofKnown,
							{
								nonce: approvedPartner.deviceKeyNonce,
								proof: approvedPartner.deviceKeyProof,
							},
						);
						if (!isKnown) {
							peerConnection.requestTrustKey(deviceId || undefined);
							window.electron.ipcRenderer.send(
								'trust-debug-log',
								'[helper] asked the approved device to hand over its key',
							);
						}
					}
				} catch (error) {
					window.electron.ipcRenderer.send(
						'trust-debug-log',
						`[helper] ALLOWED_TO_CONNECT failed: ${error}`,
					);
				}
			},
		);

		window.electron.ipcRenderer.on('app-language-changed', () => {
			if (peerConnection) {
				peerConnection.notifyClientWithNewLanguage();
			}
		});

		window.electron.ipcRenderer.on(
			'send-trust-granted',
			(_, deviceId?: string) => {
				peerConnection?.sendTrustGranted(deviceId || undefined);
			},
		);

		window.electron.ipcRenderer.on(
			'send-trust-denied',
			(_, deviceId?: string) => {
				peerConnection?.sendTrustDenied(deviceId || undefined);
			},
		);
	});
}

handleIpcRenderer();

loadDevelopmentText();
