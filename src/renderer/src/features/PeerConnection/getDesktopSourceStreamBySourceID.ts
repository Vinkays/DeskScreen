async function getStreamWithSource(
	chromeMediaSource: 'desktop' | 'screen',
	sourceID: string,
	width: number | null | undefined,
	height: number | null | undefined,
	minSizeMultiplier: number,
	maxSizeMultiplier: number,
	minFrameRate: number,
	maxFrameRate: number,
): Promise<MediaStream> {
	if (width && height) {
		return navigator.mediaDevices.getUserMedia({
			audio: false,
			video: {
				// @ts-ignore: mandatory is supported in chromium but missing in types
				mandatory: {
					chromeMediaSource,
					chromeMediaSourceId: sourceID,
					minWidth: width * minSizeMultiplier,
					maxWidth: width * maxSizeMultiplier,
					minHeight: height * minSizeMultiplier,
					maxHeight: height * maxSizeMultiplier,
					minFrameRate,
					maxFrameRate,
				},
			},
		});
	}

	return navigator.mediaDevices.getUserMedia({
		audio: false,
		video: {
			// @ts-ignore: mandatory is supported in chromium but missing in types
			mandatory: {
				chromeMediaSource,
				chromeMediaSourceId: sourceID,
				minFrameRate,
				maxFrameRate,
			},
		},
	});
}

/**
 * Screen content is mostly thin strokes and small glyphs. Left at the default
 * hint the encoder spends its budget on motion and smears text. Chromium has a
 * dedicated "text" hint that keeps sharpness ahead of frame rate even more
 * strongly than "detail", so use it for captured desktop content.
 */
function markTracksAsDetailStream(stream: MediaStream): MediaStream {
	stream.getVideoTracks().forEach((track) => {
		try {
			track.contentHint = 'text';
		} catch {
			/* older runtimes ignore contentHint */
		}
	});
	return stream;
}

export default async (
	sourceID: string,
	width: number | null | undefined = undefined,
	height: number | null | undefined = undefined,
	minSizeMultiplier = 1,
	maxSizeMultiplier = 1,
	minFrameRate = 15,
	maxFrameRate = 60,
): Promise<MediaStream> => {
	try {
		return markTracksAsDetailStream(
			await getStreamWithSource(
				'desktop',
				sourceID,
				width,
				height,
				minSizeMultiplier,
				maxSizeMultiplier,
				minFrameRate,
				maxFrameRate,
			),
		);
	} catch (desktopError) {
		console.warn(
			'failed to capture desktop stream, retrying with screen source',
			desktopError,
		);
		return markTracksAsDetailStream(
			await getStreamWithSource(
				'screen',
				sourceID,
				width,
				height,
				minSizeMultiplier,
				maxSizeMultiplier,
				minFrameRate,
				maxFrameRate,
			),
		);
	}
};
