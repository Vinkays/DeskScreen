/**
 * The host's encoder decides how many bits the first keyframe gets from the
 * remote description, not from setParameters(): at 2560x1392 a keyframe encoded
 * while the estimate is still around 300 kbps turns a desktop full of text into
 * mush, and a static screen never asks for another one. These are the libwebrtc
 * knobs the host reads out of our answer, so flooring the start bitrate is what
 * actually buys the first frame real detail.
 */
const START_BITRATE_KBPS = 8000;
const MAX_BITRATE_KBPS = 20000;
/**
 * Without a floor the picture feeds back on itself: a static desktop sends
 * almost nothing, the bandwidth estimator then lowers its estimate to just above
 * what was sent, and the encoder dutifully targets those few hundred kbps, so a
 * 2560x1392 screen of text stays soft no matter how many keyframes are forced.
 */
const MIN_BITRATE_KBPS = 8000;

const applyFmtpBitrateHints = (sdp: string): string => {
	let insideVideo = false;
	return sdp
		.split('\r\n')
		.map((line) => {
			if (line.startsWith('m=')) {
				insideVideo = line.startsWith('m=video');
				return line;
			}
			if (!insideVideo || !line.startsWith('a=fmtp:')) return line;
			if (line.includes('x-google-start-bitrate')) return line;
			return `${line};x-google-start-bitrate=${START_BITRATE_KBPS};x-google-max-bitrate=${MAX_BITRATE_KBPS};x-google-min-bitrate=${MIN_BITRATE_KBPS}`;
		})
		.join('\r\n');
};

export default applyFmtpBitrateHints;