/**
 * Desktop text is rendered best by H.264. Chrome's default WebRTC codec order
 * puts VP8 first, which spends its budget on motion and leaves small glyphs
 * soft, so reorder the payload types of the video section and offer H.264 first.
 *
 * Only the order changes: every codec stays in the offer, so a peer that cannot
 * decode H.264 still negotiates something else.
 *
 * Do NOT rewrite the fmtp lines here. Promoting the profile to High
 * (`profile-level-id=640050`) looked like the obvious way to keep small glyphs
 * sharp, but setLocalDescription rejects it with
 * "Failed to set local video description recv parameters for m-section with
 * mid='0'": the offer never leaves the machine, the peer errors out, and the
 * whole session is torn down. The SDP Chrome puts there is the one it is willing
 * to receive, so leave it untouched.
 */
const VIDEO_BITRATE_HINTS =
	'x-google-start-bitrate=12000;x-google-min-bitrate=12000;x-google-max-bitrate=25000';

/**
 * These hints belong on the offer, not on the answer. The sending side builds its
 * encoder config from its own local description, so the same keys written into
 * the viewer's answer never reached the host encoder: the first frame was sharp
 * (start bitrate) and every frame after it decayed towards the few hundred kbps
 * the stream was actually moving, which is exactly the "sharp at first, blurry
 * later" report.
 */
function applyVideoBitrateHints(sdp: string): string {
	let insideVideo = false;
	return sdp
		.split('\n')
		.map((line) => {
			if (line.startsWith('m=')) {
				insideVideo = line.startsWith('m=video');
				return line;
			}
			if (!insideVideo || !line.startsWith('a=fmtp:')) return line;
			if (line.includes('x-google-start-bitrate')) return line;
			return `${line.trimEnd()};${VIDEO_BITRATE_HINTS}`;
		})
		.join('\n');
}

export default function preferH264SdpTransform(sdp: string): string {
	const lines = applyVideoBitrateHints(sdp).split('\n');
	const h264PayloadTypes = new Set<string>();

	lines.forEach((line) => {
		const match = /^a=rtpmap:(\d+) H264\/90000/i.exec(line.trim());
		if (match) h264PayloadTypes.add(match[1]);
	});
	if (h264PayloadTypes.size === 0) return sdp;

	const mediaIndex = lines.findIndex((line) => line.startsWith('m=video'));
	if (mediaIndex < 0) return sdp;

	const mediaLine = lines[mediaIndex].trim().split(' ');
	// m=video <port> <proto> <fmt> <fmt> ...
	const head = mediaLine.slice(0, 3);
	const payloads = mediaLine.slice(3);
	const preferred = payloads.filter((pt) => h264PayloadTypes.has(pt));
	const rest = payloads.filter((pt) => !h264PayloadTypes.has(pt));
	if (preferred.length === 0) return sdp;

	lines[mediaIndex] = [...head, ...preferred, ...rest].join(' ');
	return lines.join('\n');
}