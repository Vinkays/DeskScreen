import { BrowserWindow } from 'electron';
import uuid from 'uuid';
import { Device } from '../../common/Device';
import { LocalPeerUser } from '../../common/LocalPeerUser';
import { ALL_VIEWERS_MARK } from '../../common/allViewersMark';
import { appendTrustDebugLog } from '../../main/helpers/trustDebugLog';
import PeerConnectionHelperRendererService from '../PeerConnectionHelperRendererService';
import SharingSessionStatusEnum from './SharingSessionStatusEnum';
import SharingTypeEnum from './SharingTypeEnum';

export type SharingSessionStatusChangeListener = (
	sharingSessionID: string,
) => void;

export default class SharingSession {
	id: string;
	deviceID: string;
	sharingType: SharingTypeEnum;
	sharingStream: MediaStream | null;
	roomID: string;
	connectedDeviceAt: Date | null;
	sharingStartedAt: Date | null;
	status: SharingSessionStatusEnum;
	statusChangeListeners: SharingSessionStatusChangeListener[];
	peerConnectionHelperRenderer: BrowserWindow | undefined;
	onDeviceConnectedCallback: undefined | ((device: Device) => void);
	onDeviceTrustRequestedCallback: undefined | ((device: Device) => void);
	onHelperRendererLostCallback: undefined | ((session: SharingSession) => void);
	desktopCapturerSourceID: string;
	isDestroying: boolean;

	constructor(
		_roomID: string,
		user: LocalPeerUser,
		peerConnectionHelperRendererService: PeerConnectionHelperRendererService,
	) {
		this.id = uuid.v4();
		this.deviceID = '';
		this.sharingType = SharingTypeEnum.NOT_SET;
		this.sharingStream = null;
		this.roomID = _roomID;
		this.connectedDeviceAt = null;
		this.sharingStartedAt = null;
		this.status = SharingSessionStatusEnum.NOT_CONNECTED;
		this.statusChangeListeners = [] as SharingSessionStatusChangeListener[];
		this.desktopCapturerSourceID = '';
		this.onDeviceConnectedCallback = undefined;
		this.onDeviceTrustRequestedCallback = undefined;
		this.onHelperRendererLostCallback = undefined;
		this.isDestroying = false;

		if (process.env.RUN_MODE === 'test') return;

		this.peerConnectionHelperRenderer =
			peerConnectionHelperRendererService.createPeerConnectionHelperRenderer();

		this.peerConnectionHelperRenderer.webContents.on('did-finish-load', () => {
			// TODO: I need to remove dependency on renderer window, just to facilitate development
			// TODO: OR I can use a Utility or Child process to handle this. https://electron-vite.org/guide/dev#utility-process-and-child-process
			// TODO: probably using worker thread is the best option, but it will use the same resources as the main thread. child process is using more resources, but it is more isolated.
			// TODO: https://github.com/alex8088/electron-vite-worker-example
			this.peerConnectionHelperRenderer?.webContents.send(
				'create-peer-connection-with-data',
				{
					roomID: this.roomID,
					sharingSessionID: this.id,
					user,
				},
			);
		});

		this.peerConnectionHelperRenderer.webContents.on(
			'ipc-message',
			(_, channel, data) => {
				if (channel === 'peer-connected') {
					if (this.onDeviceConnectedCallback) {
						this.onDeviceConnectedCallback(data);
					}
				}
				if (channel === 'device-trust-requested') {
					if (this.onDeviceTrustRequestedCallback) {
						this.onDeviceTrustRequestedCallback(data);
					}
				}
			},
		);

		// The socket and the peer connection live inside this hidden renderer, so
		// losing it means the session can no longer signal anything: the room goes
		// host-less and whoever is watching just waits forever. Report it instead of
		// keeping a zombie session around.
		const reportHelperLost = (reason: string): void => {
			if (this.isDestroying) return;
			appendTrustDebugLog(
				`session ${this.id} helper renderer lost (${reason}), session is unusable`,
			);
			if (this.onHelperRendererLostCallback) {
				this.onHelperRendererLostCallback(this);
			}
		};

		this.peerConnectionHelperRenderer.on('closed', () => {
			reportHelperLost('closed');
		});
		this.peerConnectionHelperRenderer.webContents.on(
			'render-process-gone',
			(_, details) => {
				reportHelperLost(`render-process-gone: ${details.reason}`);
			},
		);

		this.statusChangeListeners.push(() => {
			if (this.status === SharingSessionStatusEnum.CONNECTED) {
				appendTrustDebugLog(
					`session ${this.id} status=CONNECTED (allowed-to-connect is sent per device)`,
				);
			}
		});
	}

	destroy(): void {
		this.isDestroying = true;
		this.peerConnectionHelperRenderer?.close();
	}

	isHelperRendererAlive(): boolean {
		return (
			!!this.peerConnectionHelperRenderer &&
			!this.peerConnectionHelperRenderer.isDestroyed()
		);
	}

	setOnHelperRendererLostCallback(
		callback: (session: SharingSession) => void,
	): void {
		this.onHelperRendererLostCallback = callback;
	}

	setOnDeviceConnectedCallback(callback: (device: Device) => void): void {
		this.onDeviceConnectedCallback = callback;
	}

	setOnDeviceTrustRequestedCallback(callback: (device: Device) => void): void {
		this.onDeviceTrustRequestedCallback = callback;
	}

	/** send the host machine user decision back to the connected viewing device */
	respondToTrustRequest(isAllowed: boolean, deviceID?: string): void {
		if (process.env.RUN_MODE === 'test') return;
		this.peerConnectionHelperRenderer?.webContents.send(
			isAllowed ? 'send-trust-granted' : 'send-trust-denied',
			deviceID ?? '',
		);
	}

	/** the host approved this device, so it may start receiving the stream */
	sendUserAllowedToConnect(deviceID?: string): void {
		if (process.env.RUN_MODE === 'test') return;
		this.peerConnectionHelperRenderer?.webContents.send(
			'send-user-allowed-to-connect',
			deviceID ?? '',
		);
	}

	setDesktopCapturerSourceID(id: string): void {
		this.desktopCapturerSourceID = id;
		if (process.env.RUN_MODE === 'test') return;
		this.peerConnectionHelperRenderer?.webContents.send(
			'set-desktop-capturer-source-id',
			id,
		);
	}

	callPeer(deviceID?: string): void {
		if (process.env.RUN_MODE === 'test') return;
		this.peerConnectionHelperRenderer?.webContents.send(
			'call-peer',
			deviceID ?? '',
		);
	}

	disconnectByHostMachineUser(deviceID?: string): void {
		this.peerConnectionHelperRenderer?.webContents.send(
			'disconnect-by-host-machine-user',
			deviceID ?? this.deviceID,
		);
	}

	/** end the sharing for every viewer of this session in one go */
	disconnectAllViewersByHostMachineUser(): void {
		this.peerConnectionHelperRenderer?.webContents.send(
			'disconnect-by-host-machine-user',
			ALL_VIEWERS_MARK,
		);
	}

	denyConnectionForPartner(deviceID?: string): void {
		this.peerConnectionHelperRenderer?.webContents.send(
			'deny-connection-for-partner',
			deviceID ?? '',
		);
	}

	appLanguageChanged(): void {
		this.peerConnectionHelperRenderer?.webContents.send('app-language-changed');
	}

	addStatusChangeListener(callback: SharingSessionStatusChangeListener): void {
		this.statusChangeListeners.push(callback);
	}

	notifyStatusChangeListeners(): Promise<undefined> {
		return new Promise((resolve) => {
			for (let i = 0; i < this.statusChangeListeners.length; i += 1) {
				this.statusChangeListeners[i](this.id);
			}
			resolve(undefined);
		});
	}

	setStatus(newStatus: SharingSessionStatusEnum): void {
		this.status = newStatus;
		this.notifyStatusChangeListeners();
	}

	setDeviceID(deviceID: string): void {
		this.deviceID = deviceID;
	}
}
