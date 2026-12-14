/**
 * Desktop text is the whole point of this app, so the codec order is chosen for
 * glyph edges rather than for motion.
 *
 * Chrome offers VP8, VP9 and H.264. H.264 looks like the natural pick, but the
 * layer Chrome actually negotiates here is Constrained Baseline
 * (profile-level-id=42001f): 4x4 transforms, no CABAC, and thin stems turn into
 * grey mush as soon as the encoder trims precision. Promoting it to High is not
 * an option either, because Chrome rejects a rewritten fmtp on setLocalDescription
 * ("Failed to set local video description recv parameters for m-section").
 *
 * VP9 keeps a screen-content tuning path that Chrome selects for
 * contentHint='text', and at the same bitrate it holds text edges much better.
 * So VP9 goes first, everything else keeps its original order and stays in the
 * offer, and a peer that cannot decode VP9 still negotiates something.
 */
const PREFERRED_CODEC_PATTERN = /^a=rtpmap:(\d+) VP9\/90000/i;

export default function preferVp9SdpTransform(sdp: string): string {
	const lines = sdp.split('\n');
	const preferredPayloadTypes = new Set<string>();

	lines.forEach((line) => {
		const match = PREFERRED_CODEC_PATTERN.exec(line.trim());
		if (match) preferredPayloadTypes.add(match[1]);
	});
	if (preferredPayloadTypes.size === 0) return sdp;

	const mediaIndex = lines.findIndex((line) => line.startsWith('m=video'));
	if (mediaIndex < 0) return sdp;

	const mediaLine = lines[mediaIndex].trim().split(' ');
	// m=video <port> <proto> <fmt> <fmt> ...
	const head = mediaLine.slice(0, 3);
	const payloads = mediaLine.slice(3);
	const preferred = payloads.filter((pt) => preferredPayloadTypes.has(pt));
	const rest = payloads.filter((pt) => !preferredPayloadTypes.has(pt));
	if (preferred.length === 0) return sdp;

	lines[mediaIndex] = [...head, ...preferred, ...rest].join(' ');
	return lines.join('\n');
}