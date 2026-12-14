import { Socket } from 'socket.io-client';
import { connectSocket } from '../../../../common/connectSocket';
import DesktopCapturerSourceType from '../../../../common/DesktopCapturerSourceType';
import { Device } from '../../../../common/Device';
import getAppLanguage from '../../../../common/getAppLanguage';
import { IpcEvents } from '../../../../common/IpcEvents.enum';
import { LocalPeerUser } from '../../../../common/LocalPeerUser';
import type { SendEncryptedMessagePayload } from '../../../../common/SendEncryptedMessagePayload';
import { handleRecieveEncryptedMessage } from '../../utils/handleRecieveEncryptedMessage';
import { prepare as prepareMessage } from '../../utils/message';
import getDesktopSourceStreamBySourceID from './getDesktopSourceStreamBySourceID';
import handleCreatePeer from './handleCreatePeer';
import handleSelfDestroy from './handleSelfDestroy';
import setDisplaySizeFromLocalStream from './handleSetDisplaySizeFromLocalStream';
import handleSocket from './handleSocket';
import NullSimplePeer from './NullSimplePeer';
import NullUser from './NullUser';
import scheduleKeyframeRefresh from './scheduleKeyframeRefresh';

type DisplaySize = { width: number; height: number };

export interface PartnerPeerUser {
	username: string;
	isOwner?: boolean;
}

/**
 * One viewer inside the room. The socket and the captured stream are shared by
 * all of them, everything else (peer, partner, trust handshake, offer state) is
 * per viewer, because each viewer is its own RTCPeerConnection.
 */
export interface PeerLink {
	partner: PartnerPeerUser;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	peer: any;
	device: Device;
	trustChallengeNonce: string;
	pendingTrustDevice: Device | null;
	signalsDataToCallUser: string[];
	isCallStarted: boolean;
	isCallPeerPending: boolean;
	/** id of the running bitrate sampler; 0 when this viewer is not being sampled */
	statsTimer: number;
}

const createEmptyDevice = (): Device =>
	({
		id: '',
		deviceUID: '',
		deviceKey: '',
		sharingSessionID: '',
		deviceOS: '',
		deviceType: '',
		deviceIP: '',
		deviceBrowser: '',
		deviceScreenWidth: 0,
		deviceScreenHeight: 0,
		deviceRoomId: '',
	}) as Device;

export default class PeerConnection {
	sharingSessionID: string;
	roomID: string;
	socket: Socket;
	user: LocalPeerUser;
	links = new Map<string, PeerLink>();
	desktopCapturerSourceID: string;
	localStream: MediaStream | null;
	isSocketRoomLocked: boolean;
	signalsDataToCallUser: string[] = [];
	isCallStarted = false;
	/** a call was requested before simple-peer produced its first signal */
	isCallPeerPending = false;
	trustChallengeNonce = '';
	pendingTrustDevice: Device | null = null;
	onDeviceConnectedCallback: (device: Device) => void;
	onDeviceTrustRequestedCallback: (device: Device) => void;
	displayID: string;
	sourceDisplaySize: DisplaySize | undefined;
	beforeunloadHandler: (() => void) | null = null;
	/** serialises capture creation so two set-source-id calls cannot fight */
	private captureInFlight: Promise<void> | null = null;

	constructor(
		roomID: string,
		sharingSessionID: string,
		user: LocalPeerUser,
		port: string,
	) {
		this.sharingSessionID = sharingSessionID;
		this.isSocketRoomLocked = false;
		this.roomID = encodeURI(roomID);
		this.socket = connectSocket(port, this.roomID);
		window.electron?.ipcRenderer?.send(
			'trust-debug-log',
			`[helper] socket created for room "${this.roomID}" session ${sharingSessionID}`,
		);
		this.user = user;
		this.desktopCapturerSourceID = '';
		this.localStream = null;
		this.displayID = '';
		this.sourceDisplaySize = undefined;
		this.onDeviceConnectedCallback = () => {
			// noop until UI layer registers callback
		};
		this.onDeviceTrustRequestedCallback = () => {
			// noop until UI layer registers callback
		};

		handleSocket(this);

		this.beforeunloadHandler = () => {
			this.socket.emit('USER_DISCONNECT');
		};
		window.addEventListener('beforeunload', this.beforeunloadHandler);
	}

	/** first link that already knows its device, kept for logging/UI fallbacks */
	get partner(): PartnerPeerUser {
		for (const link of this.links.values()) {
			if (link.device.id) return link.partner;
		}
		const first = this.links.values().next();
		return first.done ? NullUser : first.value.partner;
	}

	get partnerDeviceDetails(): Device {
		for (const link of this.links.values()) {
			if (link.device.id) return link.device;
		}
		return createEmptyDevice();
	}

	get peer(): unknown {
		for (const link of this.links.values()) {
			if (link.peer !== NullSimplePeer) return link.peer;
		}
		return NullSimplePeer;
	}

	getLinkByUsername(username: string): PeerLink | undefined {
		return this.links.get(username);
	}

	getLinkByDeviceID(deviceID: string): PeerLink | undefined {
		if (!deviceID) return undefined;
		for (const link of this.links.values()) {
			if (link.device.id === deviceID) return link;
			if (link.pendingTrustDevice?.id === deviceID) return link;
		}
		return undefined;
	}

	/** the link the host is currently deciding about, used when no id is given */
	getPendingLink(): PeerLink | undefined {
		for (const link of this.links.values()) {
			if (link.pendingTrustDevice) return link;
		}
		return undefined;
	}

	resolveLink(deviceOrUsername?: string): PeerLink | undefined {
		if (!deviceOrUsername) return this.getPendingLink();
		return (
			this.getLinkByDeviceID(deviceOrUsername) ??
			this.getLinkByUsername(deviceOrUsername) ??
			this.getPendingLink()
		);
	}

	ensureLink(partner: PartnerPeerUser): PeerLink {
		const existing = this.links.get(partner.username);
		if (existing) {
			existing.partner = partner;
			return existing;
		}
		const link: PeerLink = {
			partner,
			peer: NullSimplePeer,
			device: createEmptyDevice(),
			trustChallengeNonce: '',
			pendingTrustDevice: null,
			signalsDataToCallUser: [],
			isCallStarted: false,
			isCallPeerPending: false,
			statsTimer: 0,
		};
		this.links.set(partner.username, link);
		return link;
	}

	removeLink(username: string): void {
		const link = this.links.get(username);
		if (!link) return;
		if (link.statsTimer) {
			window.clearInterval(link.statsTimer);
			link.statsTimer = 0;
		}
		try {
			link.peer?.removeAllListeners?.();
			link.peer?.destroy?.();
		} catch (error) {
			console.error('failed to destroy link peer', error);
		}
		this.links.delete(username);
	}

	notifyClientWithNewLanguage(): void {
		setTimeout(async () => {
			const value = await getAppLanguage();
			this.links.forEach((link) => {
				void this.sendEncryptedMessage(
					{ type: 'APP_LANGUAGE', payload: { value } },
					link.partner.username,
				);
			});
		}, 1000);
	}

	async setDesktopCapturerSourceID(id: string): Promise<void> {
		// the same source is set again when sharing starts (the picker value is
		// re-applied); grabbing a second capture stream for it replaced the live
		// track on every viewer and left them black, so it is a no-op when the
		// capture already points at this source
		if (id === this.desktopCapturerSourceID && this.localStream) {
			await this.ensurePeersForAllLinks();
			return;
		}
		// two set-source-id messages can arrive while the first capture is still
		// being created (a pick plus the auto-share replay). Without the lock both
		// grab the same screen and each one replaces the track the other just put
		// on the peers, which is one way a viewer ends up connected but black
		if (this.captureInFlight) {
			await this.captureInFlight;
			if (id === this.desktopCapturerSourceID && this.localStream) {
				await this.ensurePeersForAllLinks();
				return;
			}
		}

		const run = this.captureForSourceID(id);
		this.captureInFlight = run.finally(() => {
			this.captureInFlight = null;
		});
		await this.captureInFlight;
	}

	private async captureForSourceID(id: string): Promise<void> {
		this.desktopCapturerSourceID = id;
		if (process.env.RUN_MODE === 'test') return;

		// clear old display size when switching sources to ensure new source uses correct dimensions
		this.sourceDisplaySize = undefined;
		this.displayID = '';

		await this.setDisplayIDByDesktopCapturerSourceID();

		await this.handleCreatePeerAfterDesktopCapturerSourceIDWasSet();
	}

	/**
	 * Last resort for a viewer whose peer is connected but never encodes a frame:
	 * a brand new capture stream is handed to every sender. The old stream is only
	 * stopped once every sender switched, otherwise the picture can die mid-swap.
	 */
	async restartVideoCapture(): Promise<void> {
		const previousStream = this.localStream;
		const previousTrack = previousStream?.getVideoTracks()[0];
		await this.createPeer();
		const freshTrack = this.localStream?.getVideoTracks()[0];
		if (!freshTrack) {
			window.electron?.ipcRenderer?.send(
				'trust-debug-log',
				'[helper] capture rebuild produced no video track',
			);
			return;
		}

		let allSwitched = true;
		for (const link of this.links.values()) {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			const pc: RTCPeerConnection | undefined = (link.peer as any)?._pc;
			if (!pc || pc.connectionState === 'closed') continue;
			const sender = pc
				.getSenders()
				.find((candidate) => candidate.track?.kind === 'video');
			if (!sender) {
				allSwitched = false;
				continue;
			}
			try {
				await sender.replaceTrack(freshTrack);
				const parameters = sender.getParameters();
				if (parameters.encodings && parameters.encodings.length > 0) {
					parameters.encodings[0].active = true;
					await sender.setParameters(parameters);
				}
				window.electron?.ipcRenderer?.send(
					'trust-debug-log',
					`[helper] capture rebuild: fresh track handed to viewer ${link.partner.username.slice(
						0,
						8,
					)}`,
				);
			} catch (error) {
				allSwitched = false;
				window.electron?.ipcRenderer?.send(
					'trust-debug-log',
					`[helper] capture rebuild: replaceTrack failed: ${
						error instanceof Error ? error.message : String(error)
					}`,
				);
			}
		}

		if (allSwitched && previousTrack && previousTrack !== freshTrack) {
			previousTrack.stop();
			previousStream?.getTracks().forEach((track) => {
				if (track !== freshTrack) track.stop();
			});
		}
	}

	async setDisplayIDByDesktopCapturerSourceID(): Promise<void> {
		if (
			!this.desktopCapturerSourceID.includes(DesktopCapturerSourceType.SCREEN)
		) {
			// clear display size for window sources
			this.sourceDisplaySize = undefined;
			return;
		}

		this.displayID = await window.electron.ipcRenderer.invoke(
			IpcEvents.GetSourceDisplayIDByDesktopCapturerSourceID,
			this.desktopCapturerSourceID,
		);

		if (this.displayID !== '') {
			// await to ensure sourceDisplaySize is set before creating stream
			await this.setDisplaySizeRetreivedFromMainProcess();
		}
	}

	async setDisplaySizeRetreivedFromMainProcess(): Promise<void> {
		const size: DisplaySize | 'undefined' =
			await window.electron.ipcRenderer.invoke(
				'get-display-size-by-display-id',
				this.displayID,
			);
		if (size !== 'undefined') {
			this.sourceDisplaySize = size;
		}
	}

	/**
	 * The capture stream is created once and shared by every viewer: the same
	 * track can be handed to several RTCPeerConnections, each of them encodes it
	 * independently. Switching the source replaces the track on all peers.
	 */
	async handleCreatePeerAfterDesktopCapturerSourceIDWasSet(): Promise<void> {
		if (this.localStream) {
			try {
				const newStream = await getDesktopSourceStreamBySourceID(
					this.desktopCapturerSourceID,
					this.sourceDisplaySize?.width,
					this.sourceDisplaySize?.height,
					0.5,
					1,
				);
				const newVideoTrack = newStream.getVideoTracks()[0];

				if (!newVideoTrack) {
					await this.rebuildCaptureStream();
				} else {
					const oldStream = this.localStream;
					const oldTrack = oldStream.getVideoTracks()[0];
					// Replace on the sender itself and wait for it: simple-peer's helper
					// does not return a promise, so stopping the old track right after it
					// could kill the frames before the sender ever switched, which is
					// exactly how a viewer ends up with a connected but black picture.
					let allReplaced = true;
					if (oldTrack) {
						for (const link of this.links.values()) {
							// eslint-disable-next-line @typescript-eslint/no-explicit-any
							const pc: RTCPeerConnection | undefined = (link.peer as any)?._pc;
							if (!pc || pc.connectionState === 'closed') continue;
							const sender = pc
								.getSenders()
								.find((candidate) => candidate.track === oldTrack);
							if (!sender) continue;
							try {
								await sender.replaceTrack(newVideoTrack);
								window.electron?.ipcRenderer?.send(
									'trust-debug-log',
									`[helper] source switch: track replaced for viewer ${
										link.partner.username.slice(0, 8)
									} (new track ${newVideoTrack.readyState}, conn=${
										pc.connectionState
									})`,
								);
							} catch (error) {
								allReplaced = false;
								window.electron?.ipcRenderer?.send(
									'trust-debug-log',
									`[helper] source switch: replaceTrack failed for viewer ${
										link.partner.username.slice(0, 8)
									}: ${
										error instanceof Error ? error.message : String(error)
									}`,
								);
								console.error('failed to replace track for a viewer', error);
							}
						}
					}
					// only retire the old capture when nobody is still encoding it
					if (allReplaced) {
						oldTrack?.stop();
						oldStream.getTracks().forEach((track) => {
							if (track.id !== newVideoTrack.id) track.stop();
						});
					}
					this.localStream = newStream;
					if (
						this.desktopCapturerSourceID.includes(
							DesktopCapturerSourceType.SCREEN,
						)
					) {
						setDisplaySizeFromLocalStream(this);
					} else {
						this.sourceDisplaySize = undefined;
					}
				}
			} catch (error) {
				console.error('Failed to replace stream track:', error);
				await this.rebuildCaptureStream();
			}
		} else {
			await this.rebuildCaptureStream();
		}

		// viewers that joined before the capture existed still need their peer
		await this.ensurePeersForAllLinks();
	}

	async rebuildCaptureStream(): Promise<void> {
		await this.createPeer();
		if (!this.sourceDisplaySize) {
			setDisplaySizeFromLocalStream(this);
		}
		// a fresh stream must be attached to peers that already exist
		for (const link of this.links.values()) {
			if (link.peer === NullSimplePeer) {
				await handleCreatePeer(this, link);
			}
		}
	}

	async ensurePeersForAllLinks(): Promise<void> {
		if (!this.localStream) return;
		for (const link of this.links.values()) {
			if (link.peer === NullSimplePeer) {
				await handleCreatePeer(this, link);
			}
		}
	}

	setOnDeviceConnectedCallback(callback: (device: Device) => void): void {
		this.onDeviceConnectedCallback = callback;
	}

	setOnDeviceTrustRequestedCallback(callback: (device: Device) => void): void {
		this.onDeviceTrustRequestedCallback = callback;
	}

	/** the partner device asked to be remembered as a trusted (direct link) device */
	notifyTrustRequestedByPartner(link?: PeerLink): void {
		const target = link ?? this.getPendingLink();
		if (!target) return;
		this.onDeviceTrustRequestedCallback({ ...target.device });
	}

	/** challenge the partner device to prove it still holds its direct link key */
	sendTrustChallenge(nonce: string, link: PeerLink): void {
		void this.sendEncryptedMessage(
			{ type: 'TRUST_CHALLENGE', payload: { nonce } },
			link.partner.username,
		);
	}

	/**
	 * The device proved it holds a key that this machine no longer knows (for
	 * example because the record was removed in settings). After the user
	 * approved the connection, the key is asked for once so the device goes back
	 * to being a direct link device instead of asking for approval every time.
	 */
	requestTrustKey(linkOrDeviceID?: string): void {
		const link = this.resolveLink(linkOrDeviceID);
		if (!link) return;
		void this.sendEncryptedMessage(
			{ type: 'TRUST_KEY_REQUEST', payload: {} },
			link.partner.username,
		);
	}

	sendTrustGranted(linkOrDeviceID?: string): void {
		const link = this.resolveLink(linkOrDeviceID);
		if (!link) return;
		void this.sendEncryptedMessage(
			{ type: 'TRUST_GRANTED', payload: {} },
			link.partner.username,
		);
	}

	sendTrustDenied(linkOrDeviceID?: string): void {
		const link = this.resolveLink(linkOrDeviceID);
		if (!link) return;
		void this.sendEncryptedMessage(
			{ type: 'TRUST_DENIED', payload: {} },
			link.partner.username,
		);
	}

	async denyConnectionForPartner(linkOrDeviceID?: string): Promise<void> {
		const link = this.resolveLink(linkOrDeviceID);
		if (!link) return;
		await this.sendEncryptedMessage(
			{ type: 'DENY_TO_CONNECT', payload: {} },
			link.partner.username,
		);
		this.disconnectPartner(link);
	}

	sendUserAllowedToConnect(linkOrDeviceID?: string): void {
		const link = this.resolveLink(linkOrDeviceID);
		if (!link) {
			window.electron?.ipcRenderer?.send(
				'trust-debug-log',
				'[helper] no link found for allowed-to-connect',
			);
			return;
		}
		void this.sendEncryptedMessage(
			{ type: 'ALLOWED_TO_CONNECT', payload: {} },
			link.partner.username,
		);
	}

	async disconnectByHostMachineUser(deviceId: string): Promise<void> {
		const link =
			this.getLinkByDeviceID(deviceId) ?? this.getLinkByUsername(deviceId);
		if (!link) return;
		await this.sendEncryptedMessage(
			{ type: 'DISCONNECT_BY_HOST_MACHINE_USER', payload: {} },
			link.partner.username,
		);
		this.disconnectPartner(link);
		this.removeLink(link.partner.username);
	}

	/**
	 * the host ended the sharing for everyone: tell every viewer why, then drop
	 * all links. Each viewer socket is closed by its own username, so the players
	 * show their notice instead of a frozen frame, and no link survives to keep
	 * pushing frames nobody sees.
	 */
	async disconnectAllViewers(): Promise<void> {
		const usernames = Array.from(this.links.keys());
		for (const username of usernames) {
			const link = this.links.get(username);
			if (!link) continue;
			try {
				await this.sendEncryptedMessage(
					{ type: 'DISCONNECT_BY_HOST_MACHINE_USER', payload: {} },
					username,
				);
			} catch (error) {
				console.error('failed to notify viewer about the disconnect', error);
			}
			this.disconnectPartner(link);
			this.removeLink(username);
		}
		this.links.clear();
		window.electron?.ipcRenderer?.send(
			'trust-debug-log',
			`[helper] disconnect-all: dropped ${usernames.length} viewer link(s)`,
		);
	}

	disconnectPartner(link?: PeerLink): void {
		const target = link ?? this.getPendingLink();
		if (!target) return;
		this.socket.emit('DISCONNECT_SOCKET_BY_DEVICE_IP', {
			ip: target.device.deviceIP,
			// socket ids are unknown to the host, but the auto-generated username is
			// unique per viewer page load; without it the server can only fall back to
			// "kill every socket from this IP", which also kills a just-refreshed viewer
			username: target.partner.username,
		});
	}

	selfDestroy(): void {
		handleSelfDestroy(this);
	}

	emitUserEnter(): void {
		this.socket.emit('USER_ENTER', {
			username: this.user.username,
		});
	}

	async sendEncryptedMessage(
		payload: SendEncryptedMessagePayload,
		toUsername?: string,
	): Promise<void> {
		if (!this.socket) return;
		if (!this.user) return;
		const msg = await prepareMessage(payload, this.user);
		if (toUsername) {
			// the server routes a named message to that socket only, which is what
			// keeps several viewers' offers from crossing each other
			(msg.toSend.payload as Record<string, unknown>).toUsername = toUsername;
		}
		this.socket.emit('MESSAGE', msg.toSend);
	}

	receiveEncryptedMessage(payload: ReceiveEncryptedMessagePayload): void {
		if (!this.user) return;
		handleRecieveEncryptedMessage(this, payload);
	}

	callPeer(deviceID?: string): void {
		if (process.env.RUN_MODE === 'test') return;
		if (deviceID) {
			const link = this.resolveLink(deviceID);
			if (!link) {
				// the host approved a viewer that is already gone (closed tab or page
				// reload). Approving it would look like a success while nobody gets the
				// stream, so tell the main process to drop the request instead
				window.electron?.ipcRenderer?.send(
					'pending-viewer-unreachable',
					deviceID,
				);
				window.electron?.ipcRenderer?.send(
					'trust-debug-log',
					`[helper] call-peer for device "${deviceID}" has no link, request dropped`,
				);
				return;
			}
			this.callLink(link);
			return;
		}
		const targets = [...this.links.values()];
		targets.forEach((link) => {
			this.callLink(link);
		});
	}

	callLink(link: PeerLink): void {
		if (link.isCallStarted) return;
		// simple-peer emits its first signal asynchronously, so calling right after
		// the capture stream is ready sends an empty CALL_USER: hold the request
		// and let the first signal flush it
		if (link.signalsDataToCallUser.length === 0) {
			link.isCallPeerPending = true;
			return;
		}
		link.isCallStarted = true;
		link.isCallPeerPending = false;

		link.signalsDataToCallUser.forEach((data: string) => {
			void this.sendEncryptedMessage(
				{ type: 'CALL_USER', payload: { signalData: data } },
				link.partner.username,
			);
		});

		// the stream is only real from here on, so this is the first moment a
		// keyframe refresh is meaningful
		scheduleKeyframeRefresh(this, link);
	}

	async createPeer(): Promise<void> {
		this.localStream = await getDesktopSourceStreamBySourceID(
			this.desktopCapturerSourceID,
			this.sourceDisplaySize?.width,
			this.sourceDisplaySize?.height,
			0.5,
			1,
		);
	}

	/** no room locking any more: the room stays open for extra viewers */
	toggleLockRoom(isConnected: boolean): void {
		this.isSocketRoomLocked = isConnected;
	}
}