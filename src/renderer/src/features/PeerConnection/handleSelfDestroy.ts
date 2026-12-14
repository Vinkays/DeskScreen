import { IpcEvents } from '../../../../common/IpcEvents.enum';
import NullSimplePeer from './NullSimplePeer';

export default function handleSelfDestroy(
	peerConnection: PeerConnection,
): void {
	window.electron?.ipcRenderer?.send(
		'trust-debug-log',
		`[helper] selfDestroy for session ${peerConnection.sharingSessionID} (stack: ${
			new Error().stack?.split('\n').slice(1, 4).join(' | ') ?? ''
		})`,
	);

	// every viewer of this session goes down with it
	peerConnection.links.forEach((link) => {
		if (link.device.id) {
			void window.electron?.ipcRenderer?.invoke(
				IpcEvents.DisconnectDeviceById,
				link.device.id,
			);
		}
	});

	// remove window event listener
	if (peerConnection.beforeunloadHandler) {
		window.removeEventListener(
			'beforeunload',
			peerConnection.beforeunloadHandler,
		);
		peerConnection.beforeunloadHandler = null;
	}

	// cleanup every peer connection and remove all event listeners
	peerConnection.links.forEach((link) => {
		if (link.peer === NullSimplePeer) return;
		try {
			link.peer.removeAllListeners();
			link.peer.destroy();
		} catch (error) {
			console.error('Error destroying peer:', error);
		}
		link.peer = NullSimplePeer;
	});
	peerConnection.links.clear();

	// cleanup media stream
	if (peerConnection.localStream) {
		peerConnection.localStream.getTracks().forEach((track) => {
			track.stop();
		});
		peerConnection.localStream = null;
	}

	// cleanup socket
	peerConnection.socket.removeAllListeners();
	peerConnection.socket.disconnect();

	window.electron.ipcRenderer.invoke(
		IpcEvents.DestroySharingSessionById,
		peerConnection.sharingSessionID,
	);
	peerConnection.onDeviceConnectedCallback = () => {
		// reset callback after destruction
	};
	peerConnection.isCallStarted = false;

	window.electron.ipcRenderer.invoke(
		IpcEvents.UnmarkRoomIDAsTaken,
		peerConnection.roomID,
		peerConnection.sharingSessionID,
	);
}