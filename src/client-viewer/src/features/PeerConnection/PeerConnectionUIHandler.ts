import {
	ErrorMessage,
	type ErrorMessageType,
} from '../../components/ErrorDialog/ErrorMessageEnum';

export default class PeerConnectionUIHandler {
	setMyDeviceDetails: (details: DeviceDetails) => void;

	hostAllowedToConnectCallback: () => void;

	setScreenSharingSourceTypeCallback: (s: ScreenSharingSourceType) => void;

	setAppLanguageCallback: (newLang: string) => void;

	trustStatusChangedCallback: (status: 'granted' | 'denied') => void;

	setDialogErrorMessageCallback: (message: ErrorMessageType) => void;

	setIsErrorDialogOpen: (val: boolean) => void;

	errorDialogMessage: ErrorMessageType = ErrorMessage.UNKNOWN_ERROR;

	// the host dropped the stream (stopped sharing, disconnected this device or
	// lost the socket): the frame is dead, so the player shows its own inline
	// notice instead of a dialog that would hide the last frame
	connectionLostCallback: (lost: boolean) => void;

	constructor(
		setMyDeviceDetails: (details: DeviceDetails) => void,
		hostAllowedToConnectCallback: () => void,
		setScreenSharingSourceTypeCallback: (s: ScreenSharingSourceType) => void,
		setAppLanguageCallback: (newLang: string) => void,
		setDialogErrorMessageCallback: (message: ErrorMessageType) => void,
		setIsErrorDialogOpen: (val: boolean) => void,
		trustStatusChangedCallback: (status: 'granted' | 'denied') => void = () => {
			// noop by default
		},
		connectionLostCallback: (lost: boolean) => void = () => {
			// noop by default
		},
	) {
		this.hostAllowedToConnectCallback = hostAllowedToConnectCallback;
		this.setMyDeviceDetails = setMyDeviceDetails;
		this.setScreenSharingSourceTypeCallback =
			setScreenSharingSourceTypeCallback;
		this.setAppLanguageCallback = setAppLanguageCallback;
		this.setDialogErrorMessageCallback = setDialogErrorMessageCallback;
		this.setIsErrorDialogOpen = setIsErrorDialogOpen;
		this.trustStatusChangedCallback = trustStatusChangedCallback;
		this.connectionLostCallback = connectionLostCallback;
	}
}
