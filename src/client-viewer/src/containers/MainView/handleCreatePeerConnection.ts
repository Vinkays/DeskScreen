import PeerConnection from '../../features/PeerConnection';
import PeerConnectionUIHandler from '../../features/PeerConnection/PeerConnectionUIHandler';
import VideoAutoQualityOptimizer from '../../features/VideoAutoQualityOptimizer';
import changeLanguage from './changeLanguage';
import ConnectionIcon from './ConnectionIconEnum';

export default (params: CreatePeerConnectionUseEffectParams) => {
	const {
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
	} = params;

	// return the effect function
	return () => {
		if (connectionRoomId === '') {
			return;
		}

		// the peer that this run is responsible for: either the already existing
		// one or the one created right below, so a re-run (after a new key was
		// entered) always tears the previous connection down instead of leaving two
		let activePeer: PeerConnection | undefined = peer;

		if (!activePeer) {
			const UIHandler = new PeerConnectionUIHandler(
				setMyDeviceDetails,
				() => {
					setConnectionIconType(ConnectionIcon.FEED_SUBSCRIBED);

					setIsShownTextPrompt(false);
					setIsShownTextPrompt(true);
					setPromptStep(2);

					setTimeout(() => {
						setIsShownTextPrompt(false);
						setIsShownTextPrompt(true);
						setPromptStep(3);
					}, 2000);
				},
				setScreenSharingSourceType,
				changeLanguage,
				setDialogErrorMessage,
				setIsErrorDialogOpen,
				(status) => {
					setTrustRequestStatus(status);
				},
				(lost: boolean) => {
					setIsConnectionLost(lost);
				},
			);

			const _peer = new PeerConnection(
				connectionRoomId,
				setUrl,
				new VideoAutoQualityOptimizer(),
				UIHandler,
			);

			setPeer(_peer);
			activePeer = _peer;

			setTimeout(() => {
				setIsShownTextPrompt(true);
			}, 100);
		}

		// return cleanup function - cleanup when the room changes, the key changes
		// or component unmounts
		return () => {
			if (activePeer) {
				activePeer.destroy();
				setPeer(undefined);
			}
		};
	};
};
