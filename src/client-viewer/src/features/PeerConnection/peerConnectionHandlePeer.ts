import {
	prepareDataMessageToChangeQuality,
	prepareDataMessageToGetSharingSourceType,
} from './simplePeerDataMessages';
import { VideoQuality } from '../VideoAutoQualityOptimizer/VideoQualityEnum';
import { ErrorMessage } from '../../components/ErrorDialog/ErrorMessageEnum';
import PeerConnectionPeerIsNullError from './errors/PeerConnectionPeerIsNullError';
import { ScreenSharingSource } from './ScreenSharingSourceEnum';

export function getSharingShourceType(peerConnection: PeerConnection) {
	try {
		peerConnection.peer?.send(prepareDataMessageToGetSharingSourceType());
	} catch (e) {
		console.log(e);
	}
}

export default (peerConnection: PeerConnection) => {
	if (peerConnection.peer === null) {
		throw new PeerConnectionPeerIsNullError();
	}
	peerConnection.peer.on('stream', (stream) => {
		peerConnection.clearConnectionLost();
		peerConnection.setUrlCallback(stream);

		// the receiving track dies when the host closes that link, stops the
		// capture or replaces it with nothing: watch it, so the viewer can say so
		// instead of turning into a black rectangle
		stream.getTracks().forEach((track) => {
			track.addEventListener('ended', () => {
				peerConnection.notifyConnectionLost();
			});
			// a track may go muted on its own (host paused the capture). give it a
			// few seconds to come back before calling it dead
			track.addEventListener('mute', () => {
				window.setTimeout(() => {
					if (track.readyState === 'ended' || track.muted) {
						peerConnection.notifyConnectionLost();
					}
				}, 6000);
			});
			// frames flow again: the notice was premature, take it back
			track.addEventListener('unmute', () => {
				if (track.readyState === 'live') peerConnection.clearConnectionLost();
			});
		});

		setTimeout(() => {
			peerConnection.videoAutoQualityOptimizer.setGoodQualityCallback(() => {
				if (peerConnection.videoQuality === VideoQuality.Q_AUTO) {
					try {
						peerConnection.peer?.send(prepareDataMessageToChangeQuality(1));
					} catch (e) {
						console.log(e);
					}
				}
			});

			peerConnection.videoAutoQualityOptimizer.setHalfQualityCallbak(() => {
				if (peerConnection.videoQuality === VideoQuality.Q_AUTO) {
					try {
						peerConnection.peer?.send(prepareDataMessageToChangeQuality(0.5));
					} catch (e) {
						console.log(e);
					}
				}
			});
		}, 1000);

		peerConnection.videoAutoQualityOptimizer.startOptimizationLoop();

		setTimeout(getSharingShourceType, 1000, peerConnection);

		peerConnection.isStreamStarted = true;

		// if any transient error dialog was shown earlier, close it now
		try {
			peerConnection.UIHandler.setIsErrorDialogOpen(false);
			peerConnection.UIHandler.errorDialogMessage = ErrorMessage.UNKNOWN_ERROR;
		} catch (_) {
			// ignore
		}
	});

	peerConnection.peer.on('signal', (data) => {
		// fired when webrtc done preparation to start call on peerConnection machine
		peerConnection.sendEncryptedMessage({
			type: 'CALL_ACCEPTED',
			payload: {
				signalData: data,
			},
		});
	});

	peerConnection.peer.on('data', (data) => {
		const dataJSON = JSON.parse(data);

		if (dataJSON.type === 'screen_sharing_source_type') {
			peerConnection.screenSharingSourceType = dataJSON.payload.value;
			if (
				peerConnection.screenSharingSourceType === ScreenSharingSource.SCREEN ||
				peerConnection.screenSharingSourceType === ScreenSharingSource.WINDOW
			) {
				peerConnection.UIHandler.setScreenSharingSourceTypeCallback(
					peerConnection.screenSharingSourceType,
				);
			}
		}
	});

	// the host destroyed the link (it disconnected this device) or the webrtc
	// transport gave up: only after frames were flowing is that a lost stream
	peerConnection.peer.on('close', () => {
		if (peerConnection.isStreamStarted) peerConnection.notifyConnectionLost();
	});
};
