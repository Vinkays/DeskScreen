import { useEffect, useRef, useCallback, useState } from 'react';
import { Button, Icon, Tooltip } from '@blueprintjs/core';
import { useTranslation } from 'react-i18next';
import VideoJSPlayer from '../../components/VideoJSPlayer';
import SettingsPanel from '../../components/SettingsPanel';
import {
	COMPARISON_CANVAS_ID,
	PLAYER_WRAPPER_ID,
} from '../../constants/appConstants';
import { togglePlayerFullscreen } from '../../utils/playerFullscreen';
import './index.css';

interface PlayerViewProps {
	isWithControls: boolean;
	handlePlayPause: () => void;
	isPlaying: boolean;
	setPlaying: (playing: boolean) => void;
	streamUrl: MediaStream | null;
	isFullScreenOn: boolean;
	setIsFullScreenOn: (value: boolean) => void;
	isConnectionLost: boolean;
}

type IOSVideoElement = HTMLVideoElement & {
	webkitEnterFullscreen?: () => void;
	webkitExitFullscreen?: () => void;
	webkitSupportsFullscreen?: boolean;
	webkitDisplayingFullscreen?: boolean;
};

// dark translucent circle so the controls stay readable over any frame
const controlButtonStyle: React.CSSProperties = {
	width: '40px',
	height: '40px',
	borderRadius: '50%',
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'center',
	backgroundColor: 'rgba(17, 20, 24, 0.55)',
	border: '1px solid rgba(255, 255, 255, 0.16)',
	color: '#ffffff',
	cursor: 'pointer',
	transition: 'background-color 0.15s ease, transform 0.15s ease',
};

function PlayerView(props: PlayerViewProps) {
	const { t } = useTranslation();
	const {
		isWithControls,
		handlePlayPause,
		isPlaying,
		setPlaying,
		streamUrl,
		isFullScreenOn,
		setIsFullScreenOn,
		isConnectionLost,
	} = props;

	const videoRef = useRef<HTMLVideoElement>(null);
	const [isOneToOne, setIsOneToOne] = useState(false);
	const [isSettingsOpen, setIsSettingsOpen] = useState(false);
	// every control floats over the frame and fades out again, so the video is
	// clean while watching: 3 s without any interaction hides the whole lot
	const [isOverlayVisible, setIsOverlayVisible] = useState(true);
	const hideOverlayTimerRef = useRef<number | null>(null);
	// touch screens have no hover: a single tap only wakes the controls, a double
	// tap is what toggles playback. desktop toggles on the first click
	const isTouchOnlyRef = useRef<boolean>(
		typeof window !== 'undefined' &&
			typeof window.matchMedia === 'function' &&
			window.matchMedia('(hover: none)').matches,
	);
	const singleTapTimerRef = useRef<number | null>(null);
	const lastTapAtRef = useRef(0);
	// browsers refuse to play audio without a gesture, so the sound starts muted
	// and this button doubles as that gesture
	const [soundOn, setSoundOn] = useState(false);
	// a dead stream shows the same notice as a lost connection: the host stopped
	// the capture, closed the link or the socket died - the frame is over either way
	const [isStreamStalled, setIsStreamStalled] = useState(false);

	const clearHideTimer = useCallback(() => {
		if (hideOverlayTimerRef.current !== null) {
			window.clearTimeout(hideOverlayTimerRef.current);
			hideOverlayTimerRef.current = null;
		}
	}, []);

	const showOverlay = useCallback(
		(autoHideMs = 3000) => {
			setIsOverlayVisible(true);
			clearHideTimer();
			hideOverlayTimerRef.current = window.setTimeout(() => {
				setIsOverlayVisible(false);
			}, autoHideMs);
		},
		[clearHideTimer],
	);

	// the settings panel is open: it must not vanish under the user's cursor, and
	// every other control stays out as long as a tool is in use
	useEffect(() => {
		if (isSettingsOpen) {
			setIsOverlayVisible(true);
			clearHideTimer();
			return;
		}
		showOverlay();
	}, [isSettingsOpen, clearHideTimer, showOverlay]);

	useEffect(() => {
		return () => {
			clearHideTimer();
			if (singleTapTimerRef.current !== null) {
				window.clearTimeout(singleTapTimerRef.current);
			}
		};
	}, [clearHideTimer]);

	// lock the document while the frame is visible, so no overlay (toast, panel)
	// can add a scrollbar that shifts the canvas for a frame
	useEffect(() => {
		document.body.classList.add('viewer-player-active');
		return () => document.body.classList.remove('viewer-player-active');
	}, []);

	useEffect(() => {
		if (!streamUrl) return;

		// html5 video mode
		if (isWithControls && videoRef.current) {
			if (streamUrl instanceof MediaStream) {
				videoRef.current.srcObject = streamUrl;
			} else {
				videoRef.current.src = streamUrl;
			}
			videoRef.current.play().catch((error) => {
				console.error('Error playing video:', error);
			});
			return;
		}

		// video.js mode (default) doesn't need imperative src assignment here
	}, [streamUrl, isWithControls]);

	useEffect(() => {
		if (isWithControls) {
			if (!videoRef.current) return;
			if (isPlaying) {
				videoRef.current.play().catch((error) => {
					console.error('Error playing video:', error);
				});
			} else {
				videoRef.current.pause();
			}
		}
		// react-player play/pause is handled via its `playing` prop
	}, [isPlaying, isWithControls]);

	// paused: the controls stay up until the user interacts with something else,
	// playing: they fade out three seconds after the last interaction
	useEffect(() => {
		if (!isPlaying) {
			showOverlay();
			return undefined;
		}
		showOverlay();
		return undefined;
	}, [isPlaying, showOverlay]);

	// no toast here on purpose: the toaster portal adds a node at the bottom of
	// <body>, which made a scrollbar flash on every play/pause click
	const handlePlayPauseClick = useCallback(() => {
		handlePlayPause();
	}, [handlePlayPause]);

	// handle iPhone fullscreen exit - detect when video stops and auto-resume
	useEffect(() => {
		if (!streamUrl) return;

		const getVideoElement = (): IOSVideoElement | null => {
			if (isWithControls && videoRef.current) {
				return videoRef.current as IOSVideoElement;
			}
			const container = document.getElementById(PLAYER_WRAPPER_ID);
			if (!container) return null;
			const maybeVideo = container.querySelector('video');
			if (!(maybeVideo instanceof HTMLVideoElement)) return null;
			return maybeVideo as IOSVideoElement;
		};

		const handleFullscreenEnd = () => {
			// small delay to ensure video state is updated after fullscreen exit
			setTimeout(() => {
				const video = getVideoElement();
				if (!video) return;

				// check if video is paused after exiting fullscreen
				if (video.paused) {
					// sync play state - ensure button shows "Play" instead of "Pause"
					setPlaying(false);
				} else {
					// video is playing, but state might be wrong - sync it
					if (!isPlaying) {
						setPlaying(true);
					}
				}
			}, 150);
		};

		const attachListener = (video: IOSVideoElement | null) => {
			if (video) {
				video.addEventListener('webkitendfullscreen', handleFullscreenEnd);
			}
		};

		const detachListener = (video: IOSVideoElement | null) => {
			if (video) {
				video.removeEventListener('webkitendfullscreen', handleFullscreenEnd);
			}
		};

		let currentVideo: IOSVideoElement | null = getVideoElement();
		attachListener(currentVideo);

		// watch for video element changes (especially for VideoJSPlayer)
		const container = document.getElementById(PLAYER_WRAPPER_ID);
		let observer: MutationObserver | null = null;

		if (container) {
			observer = new MutationObserver(() => {
				const newVideo = getVideoElement();
				if (newVideo !== currentVideo) {
					detachListener(currentVideo);
					currentVideo = newVideo;
					attachListener(currentVideo);
				}
			});
			observer.observe(container, { childList: true, subtree: true });
		}

		return () => {
			detachListener(currentVideo);
			if (observer) {
				observer.disconnect();
			}
		};
	}, [streamUrl, isWithControls, isPlaying, setPlaying, t]);

	// keep the overlay icons in sync when fullscreen is left with Esc / F11
	useEffect(() => {
		const syncFullscreenState = (): void => {
			setIsFullScreenOn(Boolean(document.fullscreenElement));
		};
		document.addEventListener('fullscreenchange', syncFullscreenState);
		window.addEventListener('resize', syncFullscreenState);
		return () => {
			document.removeEventListener('fullscreenchange', syncFullscreenState);
			window.removeEventListener('resize', syncFullscreenState);
		};
	}, [setIsFullScreenOn]);

	// A 2560-wide stream squeezed into a ~1970 px window is resampled by the
	// browser and text turns soft, which is why a maximised window looks much
	// better than a windowed one even though the encoded frames are identical.
	// At 1:1 every stream pixel maps to exactly one screen pixel, so reading
	// small text matches the shared window itself.
	useEffect(() => {
		const container = document.getElementById('video-container');
		const wrapper = document.getElementById(PLAYER_WRAPPER_ID);
		const apply = (): void => {
			if (!container || !wrapper) return;
			const video =
				wrapper.querySelector('video') ??
				(isWithControls ? videoRef.current : null);
			if (!isOneToOne) {
				container.style.overflow = 'hidden';
				wrapper.style.width = '100%';
				wrapper.style.height = '100%';
				if (video) {
					video.style.removeProperty('width');
					video.style.removeProperty('height');
					video.style.objectFit = 'contain';
				}
				return;
			}
			const width = video?.videoWidth ?? 0;
			const height = video?.videoHeight ?? 0;
			if (!width || !height) return;
			container.style.overflow = 'auto';
			wrapper.style.width = `${width}px`;
			wrapper.style.height = `${height}px`;
			if (video) {
				video.style.width = `${width}px`;
				video.style.height = `${height}px`;
				video.style.objectFit = 'fill';
			}
		};

		apply();
		// the intrinsic size is unknown until the first frame arrives
		const wrapperForEvents = document.getElementById(PLAYER_WRAPPER_ID);
		const video =
			wrapperForEvents?.querySelector('video') ??
			(isWithControls ? videoRef.current : null);
		if (!video) return undefined;
		video.addEventListener('loadedmetadata', apply);
		return () => video.removeEventListener('loadedmetadata', apply);
	}, [isOneToOne, streamUrl, isWithControls]);

	// the shared audio is the host machine's mix, delivered as a track on the same
	// stream; muting lives on the element because both player paths render one
	const applySound = (on: boolean): void => {
		const wrapper = document.getElementById(PLAYER_WRAPPER_ID);
		const video =
			wrapper?.querySelector('video') ?? (isWithControls ? videoRef.current : null);
		if (!video) return;
		video.muted = !on;
		if (on) {
			video.play().catch((error: Error) => {
				console.error('failed to start playback with sound', error);
			});
		}
	};

	useEffect(() => {
		applySound(soundOn);
	}, [soundOn, streamUrl]);

	// the element's clock keeps running on a live track even when no frame arrives,
	// so the only honest signal is the decoded frame counter. clears itself the
	// moment a new frame lands
	useEffect(() => {
		if (!streamUrl) {
			setIsStreamStalled(false);
			return undefined;
		}
		let lastFrames = -1;
		let stalledTicks = 0;
		const tick = (): void => {
			const wrapper = document.getElementById(PLAYER_WRAPPER_ID);
			const video =
				wrapper?.querySelector('video') ??
				(isWithControls ? videoRef.current : null);
			if (!video || video.paused || video.readyState < 2) return;
			const frames = video.getVideoPlaybackQuality?.().totalVideoFrames ?? -1;
			if (frames < 0) return;
			if (frames === lastFrames) {
				stalledTicks += 1;
			} else {
				stalledTicks = 0;
				setIsStreamStalled(false);
			}
			lastFrames = frames;
			// four silent samples in a row is 8 s without a single new frame
			if (stalledTicks >= 4) setIsStreamStalled(true);
		};
		const timer = window.setInterval(tick, 2000);
		return () => window.clearInterval(timer);
	}, [streamUrl, isWithControls]);

	const handleFullscreenClick = (): void => {
		const result = togglePlayerFullscreen();
		if (result === 'failed') {
			console.warn('Unable to toggle fullscreen');
			return;
		}
		setIsFullScreenOn(result === 'entered');
	};

	// controls and the settings panel handle their own clicks; a click landing on
	// them must never be read as "pause the video". the target can be an <svg> or
	// <path> inside the button, so this has to test Element, not HTMLElement
	const isControlTarget = (target: EventTarget | null): boolean => {
		const element = target instanceof Element ? target : null;
		if (!element) return false;
		return Boolean(
			element.closest('.player-overlay-button') ??
				element.closest('.settings-panel') ??
				element.closest('button') ??
				element.closest('select') ??
				element.closest('option'),
		);
	};

	const handleFramePointerUp = (
		event: React.PointerEvent<HTMLDivElement>,
	): void => {
		if (isControlTarget(event.target)) {
			showOverlay();
			return;
		}

		if (event.pointerType === 'mouse' && !isTouchOnlyRef.current) {
			// desktop: one click toggles playback and keeps the controls up for 3 s
			if (event.button !== 0) return;
			showOverlay();
			handlePlayPauseClick();
			return;
		}

		// touch: the first tap only reveals the controls, the second one within
		// 300 ms counts as a double tap and toggles playback
		const now = Date.now();
		if (now - lastTapAtRef.current < 300) {
			lastTapAtRef.current = 0;
			if (singleTapTimerRef.current !== null) {
				window.clearTimeout(singleTapTimerRef.current);
				singleTapTimerRef.current = null;
			}
			showOverlay();
			handlePlayPauseClick();
			return;
		}
		lastTapAtRef.current = now;
		if (singleTapTimerRef.current !== null) {
			window.clearTimeout(singleTapTimerRef.current);
		}
		singleTapTimerRef.current = window.setTimeout(() => {
			singleTapTimerRef.current = null;
			showOverlay();
		}, 300);
	};

	const handleFrameMouseMove = (
		event: React.PointerEvent<HTMLDivElement>,
	): void => {
		// touch never fires a real hover; only desktop should wake on movement
		if (event.pointerType === 'touch' || isTouchOnlyRef.current) return;
		// hovering a control (its move events bubble up here) must not arm the
		// hide countdown, otherwise the icons vanish under the cursor
		if (isControlTarget(event.target)) {
			setIsOverlayVisible(true);
			clearHideTimer();
			return;
		}
		// a tool panel is in use: moving the mouse over the frame must not start
		// the hide countdown and steal the controls away
		if (isSettingsOpen) {
			setIsOverlayVisible(true);
			return;
		}
		showOverlay();
	};

	// hovering the controls keeps them up: only an idle pointer starts the countdown
	const handleControlsPointerEnter = (): void => {
		setIsOverlayVisible(true);
		clearHideTimer();
	};

	const handleControlsPointerLeave = (): void => {
		// a move event on the frame already re-armed the timer; only restart it
		// when the pointer leaves the controls onto the frame as well
		showOverlay();
	};

	// phones have no hover, and a tooltip that only appears after a long press just
	// gets in the way: hints are a desktop-only affordance
	const withHint = (label: string, node: React.ReactElement): React.ReactElement => {
		if (isTouchOnlyRef.current) return node;
		return (
			<Tooltip content={label} position="bottom" minimal>
				{node}
			</Tooltip>
		);
	};

	const overlayVisibilityStyle: React.CSSProperties = {
		opacity: isOverlayVisible || isSettingsOpen ? 1 : 0,
		pointerEvents: isOverlayVisible || isSettingsOpen ? 'auto' : 'none',
		transition: 'opacity 0.2s ease',
	};

	// once the host is gone this must stay put: it is deliberately outside the
	// fading overlay and outside the 3 s auto hide
	const isDisconnected = isConnectionLost || isStreamStalled;

	return (
		<div className="player-root">
			<div
				id="video-container"
				onPointerUp={handleFramePointerUp}
				onPointerMove={handleFrameMouseMove}
				style={{
					margin: '0 auto',
					position: 'relative',
					width: '100%',
					height: '100%',
					backgroundColor: 'black',
					cursor: 'pointer',
				}}
			>
				<div
					id={PLAYER_WRAPPER_ID}
					className="player-wrapper"
					style={{
						position: 'relative',
						width: '100%',
						height: '100%',
						backgroundColor: 'black',
					}}
				>
					{isWithControls ? (
						<video
							ref={videoRef}
							autoPlay
							playsInline
							muted
							className="absolute top-0 left-0 w-full h-full"
							style={{
								width: '100%',
								height: '100%',
								objectFit: 'contain',
								backgroundColor: 'black',
							}}
						/>
					) : (
						<VideoJSPlayer
							stream={streamUrl}
							playing={isPlaying}
							containerEl={document.getElementById(PLAYER_WRAPPER_ID)}
						/>
					)}
				</div>
				<canvas id={COMPARISON_CANVAS_ID} style={{ display: 'none' }}></canvas>

				{/* top left: the sharing side hung up. stays until the page is reloaded */}
				{isDisconnected ? (
					<div
						style={{
							position: 'absolute',
							top: '12px',
							left: '12px',
							zIndex: 14,
							display: 'flex',
							alignItems: 'center',
							gap: '8px',
							maxWidth: 'calc(100% - 24px)',
							padding: '8px 14px',
							borderRadius: '8px',
							backgroundColor: 'rgba(198, 40, 40, 0.94)',
							border: '1px solid rgba(255, 255, 255, 0.22)',
							boxShadow: '0 4px 16px rgba(0, 0, 0, 0.35)',
							color: '#ffffff',
							fontSize: '13px',
							lineHeight: 1.35,
							pointerEvents: 'none',
						}}
					>
						<span
							style={{
								flex: '0 0 auto',
								width: '8px',
								height: '8px',
								borderRadius: '50%',
								backgroundColor: '#ff8a80',
							}}
						/>
						<div style={{ display: 'flex', flexDirection: 'column' }}>
							<span style={{ fontWeight: 600 }}>{t('Screen sharing stopped')}</span>
							<span style={{ opacity: 0.9, fontSize: '12px' }}>
								{t('The sharing device stopped sharing, reload this page to connect again')}
							</span>
						</div>
					</div>
				) : null}

				{/* settings: top right, language + display mode. the position lives on this
				    wrapper: an absolutely positioned button would collapse the tooltip
				    anchor to 0x0 and the hint would never fire */}
				<div className="player-controls-top" style={overlayVisibilityStyle}>
					{withHint(
						t('Settings'),
						<Button
							className="player-overlay-button"
							icon={<Icon icon="cog" color="#ffffff" size={18} />}
							onClick={(event) => {
								event.stopPropagation();
								setIsSettingsOpen(!isSettingsOpen);
							}}
							onPointerUp={(event) => event.stopPropagation()}
							onPointerEnter={handleControlsPointerEnter}
							onPointerLeave={handleControlsPointerLeave}
							style={controlButtonStyle}
						/>,
					)}
				</div>
				{/* the panel sits over the frame, so its clicks must not pause playback */}
				<div
					className="settings-panel"
					onClick={(event) => event.stopPropagation()}
					onPointerUp={(event) => event.stopPropagation()}
					style={{
						// a viewport-sized fixed box gives the card a height ceiling
						// measured against what is really visible, so the card cannot
						// run past the frame while the mobile address bar is out
						position: 'fixed',
						top: 0,
						right: 0,
						bottom: 0,
						left: 0,
						zIndex: 16,
						display: 'flex',
						justifyContent: 'flex-end',
						alignItems: 'flex-start',
						padding: '52px 12px 12px 12px',
						boxSizing: 'border-box',
						...overlayVisibilityStyle,
						// the box is only a positioning frame: it must never swallow the
						// taps meant for the icons underneath, and overlayVisibilityStyle
						// sets pointerEvents itself, so this has to come after it
						pointerEvents: 'none',
					}}
				>
					<SettingsPanel
						isOpen={isSettingsOpen}
						onClose={() => setIsSettingsOpen(false)}
						isOneToOne={isOneToOne}
						setIsOneToOne={setIsOneToOne}
					/>
				</div>

				{/* paused: the play glyph stays up so the frame can always be resumed;
				    playing: it never shows, not even with the rest of the controls */}
				<div
					style={{
						...controlButtonStyle,
						width: '56px',
						height: '56px',
						position: 'absolute',
						top: '50%',
						left: '50%',
						transform: 'translate(-50%, -50%)',
						zIndex: 12,
						pointerEvents: 'none',
						opacity: !isPlaying ? 1 : 0,
						transition: 'opacity 0.2s ease',
					}}
				>
					<Icon icon="play" color="#ffffff" size={22} />
				</div>

				{/* bottom right: sound, then fullscreen right next to it */}
				<div
					className="player-controls-bottom"
					style={overlayVisibilityStyle}
					onPointerEnter={handleControlsPointerEnter}
					onPointerLeave={handleControlsPointerLeave}
				>
					{withHint(
						soundOn ? t('Sound on') : t('Sound off'),
						<Button
							className="player-overlay-button"
							icon={
								<Icon
									icon={soundOn ? 'volume-up' : 'volume-off'}
									color="#ffffff"
									size={18}
								/>
							}
							onClick={(event) => {
								event.stopPropagation();
								setSoundOn(!soundOn);
							}}
							onPointerUp={(event) => event.stopPropagation()}
							style={controlButtonStyle}
						/>,
					)}
					{withHint(
						isFullScreenOn ? t('Exit full screen') : t('Full screen'),
						<Button
							className="player-overlay-button"
							icon={
								<Icon
									icon={isFullScreenOn ? 'minimize' : 'fullscreen'}
									color="#ffffff"
									size={18}
								/>
							}
							onClick={(event) => {
								event.stopPropagation();
								handleFullscreenClick();
							}}
							onPointerUp={(event) => event.stopPropagation()}
							style={controlButtonStyle}
						/>,
					)}
				</div>
			</div>
		</div>
	);
}

export default PlayerView;
