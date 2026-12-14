import { useCallback, useEffect, useRef, useState } from 'react';
import { Grid } from 'react-flexbox-grid';
import screenfull from 'screenfull';
import './index.css';
import ErrorDialog from '../../components/ErrorDialog';
import {
	ErrorMessage,
	type ErrorMessageType,
} from '../../components/ErrorDialog/ErrorMessageEnum';
import { DUMMY_MY_DEVICE_DETAILS } from '../../constants/appConstants';
import ConnectionPropmpts from '../../containers/ConnectionPrompts';
import PlayerView from '../../containers/PlayerView';
import PeerConnection from '../../features/PeerConnection';
import { ScreenSharingSource } from '../../features/PeerConnection/ScreenSharingSourceEnum';
import {
	VideoQuality,
	type VideoQualityType,
} from '../../features/VideoAutoQualityOptimizer/VideoQualityEnum';
import { peekDirectLinkKey, setDirectLinkKey } from '../../utils/directLinkKey';
import ConnectionIcon from './ConnectionIconEnum';
import handleCreatePeerConnection from './handleCreatePeerConnection';
import handleDisplayingLoadingSharingIconLoop from './handleDisplayingLoadingSharingIconLoop';
import handleNoConnectionTimeout from './handleNoConnectionTimeout';
import handleRemoveDanglingReactRevealContainer from './handleRemoveDanglingReactRevealContainer';
import handleSetVideoQuality from './handleSetVideoQuality';
import { LoadingSharingIconEnum } from './LoadingSharingIconEnum';

function MainView() {
	const [isErrorDialogOpen, setIsErrorDialogOpen] = useState(false);

	const [promptStep, setPromptStep] = useState(1);
	const [dialogErrorMessage, setDialogErrorMessage] =
		useState<ErrorMessageType>(ErrorMessage.UNKNOWN_ERROR);
	const [connectionIconType, setConnectionIconType] =
		useState<ConnectionIconType>(ConnectionIcon.FEED);
	const [myDeviceDetails, setMyDeviceDetails] = useState<DeviceDetails>(
		DUMMY_MY_DEVICE_DETAILS,
	);

	const [playing, setPlaying] = useState(true);
	const [url, setUrl] = useState<MediaStream | null>(null);
	const [, setScreenSharingSourceType] =
		useState<ScreenSharingSourceType>(ScreenSharingSource.SCREEN);
	const [isWithControls] = useState(!screenfull.isEnabled);
	const [isFullScreenOn, setIsFullScreenOn] = useState(false);
	const [isShownTextPrompt, setIsShownTextPrompt] = useState(false);
	const [isShownLoadingSharingIcon, setIsShownLoadingSharingIcon] =
		useState(false);
	const [loadingSharingIconType, setLoadingSharingIconType] =
		useState<LoadingSharingIconType>(LoadingSharingIconEnum.DESKTOP);
	const [videoQuality] = useState<VideoQualityType>(
		VideoQuality.Q_100_PERCENT,
	);
	const [peer, setPeer] = useState<undefined | PeerConnection>();
	// a key was submitted before the connection was up, so the trust request is
	// held back and fired the moment the host lets this device in
	const pendingTrustRequestRef = useRef(false);
	// the host hung up mid-stream: the player keeps its last frame and shows a
	// persistent red notice, so nobody is left staring at a black rectangle
	const [isConnectionLost, setIsConnectionLost] = useState(false);
	const [connectionRoomId, setConnectionRoomId] = useState<string>('');
	// always start as unknown: the host may have removed this device from its
	// trusted list since the last visit, so only what happens in this session
	// can be trusted as the truth
	const [trustRequestStatus, setTrustRequestStatus] =
		useState<TrustRequestStatusType>('idle');
	// only a key that already exists counts; nothing is generated just by opening
	// the page, so a fresh device really is a fresh device
	const [directLinkKey, setDirectLinkKeyState] = useState<string>(() =>
		peekDirectLinkKey(),
	);
	// bumping this restarts the connection in place; a new key no longer needs it,
	// but a failed connection attempt still does
	const [connectionAttempt] = useState(0);

	useEffect(() => {
		const { pathname } = window.location;
		const normalizedPath = pathname.startsWith('/')
			? pathname.slice(1)
			: pathname;
		const extractedRoomId = normalizedPath.split('/').filter(Boolean)[0] || '';

		if (extractedRoomId !== '') {
			setConnectionRoomId(extractedRoomId);
			return;
		}

		const fallbackRoomId = Math.random().toString(36).substring(2, 10);
		setConnectionRoomId(fallbackRoomId);
	}, []);

	useEffect(handleSetVideoQuality(videoQuality, peer), [videoQuality, peer]);

	useEffect(handleNoConnectionTimeout(myDeviceDetails, setIsErrorDialogOpen), [
		myDeviceDetails,
	]);

	useEffect(
		handleCreatePeerConnection({
			peer,
			connectionRoomId,
			setMyDeviceDetails,
			setConnectionIconType,
			setIsShownTextPrompt,
			setPromptStep,
			setScreenSharingSourceType,
			setDialogErrorMessage,
			setIsErrorDialogOpen,
			setUrl,
			setPeer,
			setTrustRequestStatus,
			setIsConnectionLost,
		}),
		[connectionRoomId, connectionAttempt],
	);

	const handlePlayPause = useCallback(() => {
		setPlaying(!playing);
	}, [playing]);

	// promptStep 2 means the host accepted this device and the data link is up,
	// which is the first moment the trust request can actually be delivered
	useEffect(() => {
		if (promptStep !== 2 || !peer || !pendingTrustRequestRef.current) return;
		pendingTrustRequestRef.current = false;
		peer.requestTrust();
	}, [promptStep, peer]);

	useEffect(handleRemoveDanglingReactRevealContainer(url), [url]);

	useEffect(
		handleDisplayingLoadingSharingIconLoop({
			promptStep,
			url,
			setIsShownLoadingSharingIcon,
			loadingSharingIconType,
			isShownLoadingSharingIcon,
			setLoadingSharingIconType,
		}),
		[promptStep, url],
	);

	return (
		<Grid>
			<ConnectionPropmpts
				myDeviceDetails={myDeviceDetails}
				isShownTextPrompt={isShownTextPrompt}
				promptStep={promptStep}
				connectionIconType={connectionIconType}
				spinnerIconType={loadingSharingIconType}
				isShownSpinnerIcon={isShownLoadingSharingIcon}
				trustRequestStatus={trustRequestStatus}
				directLinkKey={directLinkKey}
				onSubmitDirectLinkKey={(key) => {
					if (!setDirectLinkKey(key)) return;
					setDirectLinkKeyState(key);
					setTrustRequestStatus('pending');
					// the key alone does nothing until the host is asked, and tearing the
					// connection down for it only made the host ask for the very same
					// device twice, so keep the link and just send the request
					if (peer && (promptStep === 2 || promptStep === 3)) {
						peer.requestTrust();
						return;
					}
					pendingTrustRequestRef.current = true;
				}}
			/>
			<PlayerView
				streamUrl={url}
				handlePlayPause={handlePlayPause}
				isPlaying={playing}
				setPlaying={setPlaying}
				isWithControls={isWithControls}
				isFullScreenOn={isFullScreenOn}
				setIsFullScreenOn={setIsFullScreenOn}
				isConnectionLost={isConnectionLost}
			/>
			<ErrorDialog
				errorMessage={dialogErrorMessage}
				isOpen={isErrorDialogOpen}
				setIsOpen={setIsErrorDialogOpen}
			/>
		</Grid>
	);
}

export default MainView;
