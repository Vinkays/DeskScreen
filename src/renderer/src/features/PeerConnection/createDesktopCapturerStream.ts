import getDesktopSourceStreamBySourceID from './getDesktopSourceStreamBySourceID';
import DesktopCapturerSourceType from '../../../../common/DesktopCapturerSourceType';

const log = (message: string): void => {
	window.electron?.ipcRenderer?.send('trust-debug-log', `audio: ${message}`);
};

const AUDIO_ATTEMPT_TIMEOUT_MS = 1500;

const withTimeout = <T>(
	promise: Promise<T>,
	timeoutMs: number,
): Promise<T | null> =>
	Promise.race([
		promise,
		new Promise<null>((resolve) => {
			window.setTimeout(() => resolve(null), timeoutMs);
		}),
	]);

/**
 * Windows only offers whole-device loopback here, so this is the machine's mix,
 * not one window's sound: a notification chime or a second player travels along
 * with the shared video. Getting per-process audio needs the per-process loopback
 * activation that Chromium does not expose.
 */
async function getSystemAudioTrack(
	sourceID: string,
): Promise<MediaStreamTrack | null> {
	const displayId = sourceID.split(':')[2] ?? '0';
	const attempts: Array<[string, () => Promise<MediaStream>]> = [
		[
			'display-media loopback',
			() =>
				navigator.mediaDevices.getDisplayMedia({
					video: true,
					audio: true,
				}),
		],
		[
			`desktop audio ${displayId}`,
			() =>
				navigator.mediaDevices.getUserMedia({
					audio: {
						// @ts-ignore: chromium specific constraints are missing in the types
						mandatory: {
							chromeMediaSource: 'desktop',
							chromeMediaSourceId: `screen:${displayId}:0`,
						},
					},
					video: false,
				}),
		],
	];

	for (const [label, attempt] of attempts) {
		try {
			log(`requesting loopback via ${label}`);
			// a capture request with no prompt to answer would otherwise never settle
			// and the whole share would hang before it ever started
			const audioStream = await withTimeout(
				attempt(),
				AUDIO_ATTEMPT_TIMEOUT_MS,
			);
			if (!audioStream) {
				log(`loopback via ${label} timed out`);
				continue;
			}
			const track = audioStream.getAudioTracks()[0];
			// the display-media request also opens a screen video track, which this
			// path only wanted for its audio
			audioStream.getVideoTracks().forEach((videoTrack) => videoTrack.stop());
			if (track) {
				log(`system loopback via ${label}`);
				return track;
			}
		} catch (error) {
			log(`loopback via ${label} failed: ${String(error)}`);
		}
	}
	log('no system audio track available');
	return null;
}

const withSystemAudio = async (
	videoStream: MediaStream,
	sourceID: string,
): Promise<MediaStream> => {
	log('video stream ready, trying system audio');
	const audioTrack = await getSystemAudioTrack(sourceID);
	if (!audioTrack) return videoStream;
	return new MediaStream([...videoStream.getVideoTracks(), audioTrack]);
};

export default async function createDesktopCapturerStream(
	peerConnection: PeerConnection,
	sourceID: string,
): Promise<void> {
	try {
		if (process.env.RUN_MODE === 'test') return;

		if (sourceID.includes(DesktopCapturerSourceType.SCREEN)) {
			const stream = await getDesktopSourceStreamBySourceID(
				sourceID,
				peerConnection.sourceDisplaySize?.width,
				peerConnection.sourceDisplaySize?.height,
				0.5,
				1,
			);
			peerConnection.localStream = await withSystemAudio(stream, sourceID);
		} else {
			// when source is app window
			const stream = await getDesktopSourceStreamBySourceID(sourceID);
			peerConnection.localStream = await withSystemAudio(stream, sourceID);
		}
	} catch (e) {
		console.error(e);
	}
}
