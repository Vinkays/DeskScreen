import shortId from 'shortid';
import SimplePeer from 'simple-peer';
import type { Socket } from 'socket.io-client';
import { UAParser } from 'ua-parser-js';
import type { LocalPeerUser } from '../../../../common/LocalPeerUser';
import type { SendEncryptedMessagePayload } from '../../../../common/SendEncryptedMessagePayload';
import { ErrorMessage } from '../../components/ErrorDialog/ErrorMessageEnum';
import { VIDEO_QUALITY_TO_DECIMAL } from './../../constants/appConstants';
import { getDeviceUID } from '../../utils/deviceIdentity';
import { getDirectLinkKey } from '../../utils/directLinkKey';
import {
	type ProcessedPayload,
	prepare as prepareMessage,
} from '../../utils/message';
import { connect as connectSocket } from '../../utils/socket';
import VideoAutoQualityOptimizer from '../VideoAutoQualityOptimizer';
import {
	VideoQuality,
	type VideoQualityType,
} from '../VideoAutoQualityOptimizer/VideoQualityEnum';
import PeerConnectionPartnerIsNotDefinedError from './errors/PeerConnectionPartnerIsNotDefinedError';
import PeerConnectionSocketNotDefined from './errors/PeerConnectionSocketNotDefined';
import PeerConnectionUserIsNotDefinedError from './errors/PeerConnectionUserIsNotDefinedError';
import NullUser from './NullUser';
import PeerConnectionUIHandler from './PeerConnectionUIHandler';
import applyFmtpBitrateHints from './applyFmtpBitrateHints';
import peerConnectionHandlePeer from './peerConnectionHandlePeer';
import peerConnectionHandleSocket from './peerConnectionHandleSocket';
import peerConnectionReceiveEncryptedMessage from './peerConnectionReceiveEncryptedMessage';
import setAndShowErrorDialogMessage from './setAndShowErrorDialogMessage';
import setSdpMediaBitrate from './setSdpMediaBitrate';
import { prepareDataMessageToChangeQuality } from './simplePeerDataMessages';
import startSocketConnectedCheckingLoop from './startSocketConnectedCheckingLoop';

export default class PeerConnection {
	roomId: string;

	socket: Socket | null = null;

	user: LocalPeerUser = NullUser;

	partner: PartnerPeerUser = NullUser;

	peer: null | SimplePeer.Instance = null;

	myDeviceDetails: DeviceDetails = {
		myIP: '',
		myOS: '',
		myDeviceType: '',
		myBrowser: '',
		myRoomId: '',
	};

	setUrlCallback: (url: MediaStream | null) => void;

	uaParser: UAParser;

	screenSharingSourceType: string | undefined = undefined;

	videoQuality: VideoQualityType = VideoQuality.Q_100_PERCENT;

	videoAutoQualityOptimizer: VideoAutoQualityOptimizer;

	isStreamStarted: boolean = false;

	// the host side went away (stopped sharing, dropped this device or the socket
	// died): the viewer keeps the last frame and shows a red notice over it
	isConnectionLost: boolean = false;

	UIHandler: PeerConnectionUIHandler;

	beforeunloadHandler: (() => void) | null = null;

	connectionCheckInterval: NodeJS.Timeout | null = null;

	reconnectTimeout: NodeJS.Timeout | null = null;

	getMyIPTimeout: NodeJS.Timeout | null = null;

	setMyDeviceDetailsTimeout: NodeJS.Timeout | null = null;

	constructor(
		roomId: string,
		setUrlCallback: (url: MediaStream | null) => void,
		videoAutoQualityOptimizer: VideoAutoQualityOptimizer,
		UIHandler: PeerConnectionUIHandler,
	) {
		this.setUrlCallback = setUrlCallback;
		this.videoAutoQualityOptimizer = videoAutoQualityOptimizer;
		this.UIHandler = UIHandler;
		this.roomId = roomId;
		this.socket = connectSocket(this.roomId);
		this.uaParser = new UAParser();
		this.createUserAndInitSocket();
		this.createPeer();

		if (!this.roomId || this.roomId === '') {
			setAndShowErrorDialogMessage(this, ErrorMessage.NOT_ALLOWED);
		}

		this.connectionCheckInterval = startSocketConnectedCheckingLoop(this);
	}

	setVideoQuality(videoQuality: VideoQualityType) {
		this.videoQuality = videoQuality;
		this.videoQualityChangedCallback();
	}

	/** the stream is gone for good: latch it once, the notice stays until reload */
	notifyConnectionLost(): void {
		if (this.isConnectionLost) return;
		this.isConnectionLost = true;
		try {
			this.UIHandler.connectionLostCallback(true);
		} catch (error) {
			console.error('failed to report connection loss', error);
		}
	}

	/** a fresh stream arrived (new host / new session): drop the notice again */
	clearConnectionLost(): void {
		if (!this.isConnectionLost) return;
		this.isConnectionLost = false;
		try {
			this.UIHandler.connectionLostCallback(false);
		} catch (error) {
			console.error('failed to clear connection loss', error);
		}
	}

	videoQualityChangedCallback() {
		if (!this.peer) return;
		if (this.videoQuality === VideoQuality.Q_AUTO) {
			this.peer.send(prepareDataMessageToChangeQuality(1));
		} else {
			this.peer.send(
				prepareDataMessageToChangeQuality(
					VIDEO_QUALITY_TO_DECIMAL[this.videoQuality],
				),
			);
		}
	}

	stopStream() {
		// stop the video stream by clearing the stream URL
		this.setUrlCallback(null);
		this.isStreamStarted = false;

		// destroy the peer connection
		if (this.peer) {
			try {
				this.peer.removeAllListeners();
				this.peer.destroy();
			} catch (error) {
				console.error('Error destroying peer connection:', error);
			}
			this.peer = null;
		}
	}

	destroy() {
		// remove window event listener
		if (this.beforeunloadHandler) {
			window.removeEventListener('beforeunload', this.beforeunloadHandler);
			this.beforeunloadHandler = null;
		}

		// clear connection check interval
		if (this.connectionCheckInterval) {
			clearInterval(this.connectionCheckInterval);
			this.connectionCheckInterval = null;
		}

		// clear all timeouts
		if (this.reconnectTimeout) {
			clearTimeout(this.reconnectTimeout);
			this.reconnectTimeout = null;
		}
		if (this.getMyIPTimeout) {
			clearTimeout(this.getMyIPTimeout);
			this.getMyIPTimeout = null;
		}
		if (this.setMyDeviceDetailsTimeout) {
			clearTimeout(this.setMyDeviceDetailsTimeout);
			this.setMyDeviceDetailsTimeout = null;
		}

		// stop stream if started
		if (this.isStreamStarted) {
			this.stopStream();
		}

		// cleanup peer connection
		if (this.peer) {
			try {
				this.peer.removeAllListeners();
				this.peer.destroy();
			} catch (error) {
				console.error('Error destroying peer:', error);
			}
			this.peer = null;
		}

		// cleanup socket
		if (this.socket) {
			this.socket.removeAllListeners();
			this.socket.disconnect();
		}
	}

	createPeer() {
		// cleanup existing peer before creating new one
		if (this.peer) {
			try {
				this.peer.removeAllListeners();
				this.peer.destroy();
			} catch (error) {
				console.error('Error cleaning up existing peer:', error);
			}
			this.peer = null;
		}

		// When we are testing with jest, SimplePeer() can not be created, so we just return
		const peer = new SimplePeer({
			initiator: false,
			config: { iceServers: [] },
			sdpTransform: (sdp) => {
				// the old 500 kbps cap made a full-screen window look smeared and its
				// digits unreadable; the host already tunes the sender explicitly, so
				// only keep a generous ceiling here
				let newSDP = sdp;
				newSDP = setSdpMediaBitrate(
					newSDP as unknown as string,
					'video',
					20_000_000,
				) as unknown as typeof sdp;
				return applyFmtpBitrateHints(newSDP as unknown as string) as unknown as typeof sdp;
			},
		});

		this.peer = peer;
		this.peer.on('error', (e) => {
			console.error('error in simple peer happened!');
			console.error(e);
			setAndShowErrorDialogMessage(this, ErrorMessage.WEBRTC_ERROR);
		});
		peerConnectionHandlePeer(this);
	}

	initApp(user: LocalPeerUser, myIP: string) {
		if (!this.socket) {
			throw new PeerConnectionSocketNotDefined();
		}
		this.socket.emit('USER_ENTER', {
			username: user.username,
			ip: myIP, // TODO: remove as it is not used
			deviceUID: getDeviceUID(),
		});
	}

	createUser() {
		return new Promise<LocalPeerUser>((resolve) => {
			const username = shortId.generate();
			const id = shortId.generate();

			resolve({
				username,
				id,
			});
		});
	}

	sendEncryptedMessage(payload: SendEncryptedMessagePayload) {
		const socket = this.socket;
		if (!socket) {
			throw new PeerConnectionSocketNotDefined();
		}
		if (!this.user || this.user === NullUser) {
			throw new PeerConnectionUserIsNotDefinedError();
		}
		if (!this.partner || this.partner === NullUser) {
			throw new PeerConnectionPartnerIsNotDefinedError();
		}
		if (!this.partner.username) return;
		prepareMessage(payload, this.user).then((msg: ProcessedPayload) => {
			// the room can hold several viewers now, so every message names the
			// host it is meant for instead of being broadcast to everyone
			if (this.partner?.username) {
				(
					msg.toSend.payload as Record<string, unknown>
				).toUsername = this.partner.username;
			}
			socket.emit('MESSAGE', msg.toSend);
		});
	}

	receiveEncryptedMessage(payload: ReceiveEncryptedMessagePayload) {
		peerConnectionReceiveEncryptedMessage(this, payload);
	}

	/** ask the host machine to remember this device as a trusted (direct link) device */
	requestTrust() {
		this.sendEncryptedMessage({
			type: 'REQUEST_TRUST',
			payload: {
				deviceUID: getDeviceUID(),
				deviceKey: getDirectLinkKey(),
			},
		});
	}

	createUserAndInitSocket() {
		const socket = this.socket;
		if (!socket) {
			throw new PeerConnectionSocketNotDefined();
		}

		socket.removeAllListeners();

		const userCreatedCallback = (createdUser: LocalPeerUser) => {
			this.user = createdUser;

			peerConnectionHandleSocket(this);

			this.beforeunloadHandler = () => {
				socket.emit('USER_DISCONNECT');
			};
			window.addEventListener('beforeunload', this.beforeunloadHandler);
		};

		this.createUser().then((newUser: LocalPeerUser) =>
			userCreatedCallback(newUser),
		);
	}
}
