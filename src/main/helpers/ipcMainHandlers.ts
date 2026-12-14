import {
	app,
	BrowserWindow,
	clipboard,
	Display,
	ipcMain,
	screen,
	shell,
} from 'electron';
import DesktopCapturerSourceType from '../../common/DesktopCapturerSourceType';
import type { Device } from '../../common/Device';
import { store } from '../../common/deskScreen-electron-store';
import { ElectronStoreKeys } from '../../common/ElectronStoreKeys.enum';
import { IpcEvents } from '../../common/IpcEvents.enum';
import { isValidDirectLinkKey } from '../../common/TrustedDevice';
import { sanitizeMaxConnectedViewers } from '../../common/viewerLimits';
import type { ViewerStreamStats } from '../../common/ViewerStreamStats';
import { ConnectedDevicesService } from '../../features/ConnectedDevicesService';
import SharingSession from '../../features/SharingSessionService/SharingSession';
import SharingSessionStatusEnum from '../../features/SharingSessionService/SharingSessionStatusEnum';
import { signalingServer } from '../../server';
import { onDeviceConnectedCallback } from '../../server/onDeviceConnectedCallback';
import { onDeviceTrustRequestedCallback } from '../../server/onDeviceTrustRequestedCallback';
import RoomIDService from '../../server/RoomIDService';
import i18n from '../configs/i18next.config';
import isLinuxWaylandSession from '../utils/isLinuxWaylandSession';
import { checkScreenRecordingPermission } from './checkScreenRecordingPermission';
import { getDeskScreenGlobal } from './getDeskScreenGlobal';
import getMyLocalIpV4 from './getMyLocalIpV4';
import isWifiConnected from './isWifiConnected';
import { appendTrustDebugLog } from './trustDebugLog';
import { pinSourceWindow, unpinSourceWindow } from './sourceWindowTopmost';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const KEY_ATTEMPT_LIMIT = 5;
const KEY_ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
const GLOBAL_FAILURE_LIMIT = 10;
const GLOBAL_FAILURE_WINDOW_MS = 24 * 60 * 60 * 1000;

const keyAttempts = new Map<string, { fails: number; firstAt: number }>();
let globalFailures: number[] = [];

/** last encoder sample per connected viewer, shown as the per-stream kbps */
const viewerStreamStats = new Map<string, ViewerStreamStats>();

/** throttles guessed direct link keys coming from the same address */
const isKeyAttemptLocked = (ip: string): boolean => {
	const entry = keyAttempts.get(ip || 'unknown');
	if (!entry) return false;
	if (Date.now() - entry.firstAt > KEY_ATTEMPT_WINDOW_MS) {
		keyAttempts.delete(ip || 'unknown');
		return false;
	}
	return entry.fails >= KEY_ATTEMPT_LIMIT;
};

/**
 * Once enough proofs failed from anywhere, direct links stop being honoured for
 * a day. A device can still connect, it just has to be approved by a person
 * sitting in front of the host machine, which makes online guessing useless.
 */
const isDirectLinkSuspended = (): boolean => {
	const since = Date.now() - GLOBAL_FAILURE_WINDOW_MS;
	globalFailures = globalFailures.filter((at) => at >= since);
	return globalFailures.length >= GLOBAL_FAILURE_LIMIT;
};

const noteFailedKeyAttempt = (ip: string): void => {
	const key = ip || 'unknown';
	const entry = keyAttempts.get(key);
	if (!entry || Date.now() - entry.firstAt > KEY_ATTEMPT_WINDOW_MS) {
		keyAttempts.set(key, { fails: 1, firstAt: Date.now() });
	} else {
		entry.fails += 1;
	}
	globalFailures.push(Date.now());
	if (isDirectLinkSuspended()) {
		appendTrustDebugLog(
			`direct links suspended: ${globalFailures.length} failed proofs within 24h`,
		);
	}
};

const clearKeyAttempts = (ip: string): void => {
	keyAttempts.delete(ip || 'unknown');
};

/**
 * A browser opened on the host machine reports the host's own LAN address, not
 * 127.0.0.1, so the loopback check alone is not enough to recognise it.
 */
const isSameMachineAddress = (ip: string): boolean => {
	if (!ip) return false;
	if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
	const hostIp = getMyLocalIpV4();
	return Boolean(hostIp) && ip === hostIp;
};

export const initIpcMainHandlers = (mainWindow: BrowserWindow): void => {
	ipcMain.on('client-changed-language', async (_, newLangCode) => {
		i18n.changeLanguage(newLangCode);
		if (store.has(ElectronStoreKeys.AppLanguage)) {
			if (store.get(ElectronStoreKeys.AppLanguage) === newLangCode) {
				return;
			}
			store.delete(ElectronStoreKeys.AppLanguage);
		}
		store.set(ElectronStoreKeys.AppLanguage, newLangCode);
	});

	ipcMain.handle('get-signaling-server-port', () => {
		if (mainWindow === null) return;
		mainWindow.webContents.send('sending-port-from-main', signalingServer.port);
	});

	ipcMain.handle('get-all-displays', () => {
		return screen.getAllDisplays();
	});

	ipcMain.handle('get-display-size-by-display-id', (_, displayID: string) => {
		const display = screen.getAllDisplays().find((d: Display) => {
			return `${d.id}` === displayID;
		});

		if (display) {
			return display.size;
		}
		return undefined;
	});

	ipcMain.handle(IpcEvents.GetIsLinuxWaylandSession, () => {
		return isLinuxWaylandSession;
	});

	ipcMain.handle(
		IpcEvents.RequestDesktopCapturerPortalSource,
		async (_, { mode }: { mode: 'screen' | 'window' }) => {
			const types =
				mode === 'window'
					? [DesktopCapturerSourceType.WINDOW]
					: [DesktopCapturerSourceType.SCREEN];

			if (!isLinuxWaylandSession) {
				await getDeskScreenGlobal().desktopCapturerSourcesService.refreshDesktopCapturerSources();
				if (mode === 'window') {
					const sources =
						getDeskScreenGlobal().desktopCapturerSourcesService.getAppWindowSources();
					return sources[0]?.id ?? null;
				}
				const sources =
					getDeskScreenGlobal().desktopCapturerSourcesService.getScreenSources();
				return sources[0]?.id ?? null;
			}

			const source =
				await getDeskScreenGlobal().desktopCapturerSourcesService.requestPortalSource(
					types,
				);
			return source?.id ?? null;
		},
	);

	ipcMain.handle('main-window-onbeforeunload', () => {
		const deskScreenGlobal = getDeskScreenGlobal();
		deskScreenGlobal.connectedDevicesService = new ConnectedDevicesService();
		deskScreenGlobal.connectedDevicesService.setMaxViewers(
			sanitizeMaxConnectedViewers(
				store.has(ElectronStoreKeys.MaxConnectedViewers)
					? store.get(ElectronStoreKeys.MaxConnectedViewers)
					: undefined,
			),
		);
		deskScreenGlobal.roomIDService = new RoomIDService();
		deskScreenGlobal.sharingSessionService.sharingSessions.forEach(
			(sharingSession: SharingSession) => {
				sharingSession.denyConnectionForPartner();
				sharingSession.destroy();
			},
		);

		deskScreenGlobal.rendererWebrtcHelpersService.helpers.forEach(
			(helperWindow) => {
				helperWindow.close();
			},
		);

		deskScreenGlobal.sharingSessionService.waitingForConnectionSharingSession =
			null;
		deskScreenGlobal.rendererWebrtcHelpersService.helpers.clear();
		deskScreenGlobal.sharingSessionService.sharingSessions.clear();
	});

	ipcMain.handle('get-current-version', () => {
		return getDeskScreenGlobal().currentAppVersion;
	});

	ipcMain.handle('get-local-lan-ip', async () => {
		const deskScreenGlobal = getDeskScreenGlobal();
		if (deskScreenGlobal.cliLocalIp) {
			return deskScreenGlobal.cliLocalIp;
		}
		const ip = getMyLocalIpV4();
		return ip;
	});

	ipcMain.handle('check-wifi-connection', async () => {
		return isWifiConnected();
	});

	ipcMain.handle(IpcEvents.GetTrustedDevices, () => {
		return getDeskScreenGlobal().trustedDevicesService.list();
	});

	ipcMain.handle(IpcEvents.IsDeviceTrusted, (_, device: Device) => {
		if (!device || typeof device !== 'object') return false;
		const trustedDevicesService = getDeskScreenGlobal().trustedDevicesService;
		if (!device.deviceKeyProof || !device.deviceKeyNonce) {
			appendTrustDebugLog(
				`is-trusted: no key proof from ip="${device.deviceIP}"`,
			);
			return false;
		}
		if (isDirectLinkSuspended() && !isSameMachineAddress(device.deviceIP)) {
			appendTrustDebugLog(
				`is-trusted: direct links suspended, ip="${device.deviceIP}" needs approval`,
			);
			return false;
		}
		if (isKeyAttemptLocked(device.deviceIP)) {
			// a viewer running on this very machine shares the host LAN address, so
			// the lock would punish the user sitting at the keyboard, not an
			// attacker: those attempts are not counted and never lock
			if (isSameMachineAddress(device.deviceIP)) {
				appendTrustDebugLog(
					`is-trusted: same-machine viewer from ip="${device.deviceIP}", lock ignored`,
				);
			} else {
				appendTrustDebugLog(
					`is-trusted: key attempts locked for ip="${device.deviceIP}"`,
				);
				return false;
			}
		}
		const record = trustedDevicesService.verifyProof(
			device.deviceKeyNonce,
			device.deviceKeyProof,
		);
		if (!record) {
			noteFailedKeyAttempt(device.deviceIP);
			appendTrustDebugLog(
				`is-trusted: proof did not match any key from ip="${device.deviceIP}" => asking for approval`,
			);
			return false;
		}
		clearKeyAttempts(device.deviceIP);
		trustedDevicesService.touch(record.keyHash, device);
		appendTrustDebugLog(
			`is-trusted: key proof ok (device "${record.deviceType} ${record.deviceOS}", key ${record.keyHash.slice(0, 8)}) => direct link`,
		);
		return true;
	});

	ipcMain.handle(IpcEvents.TrustDevice, (_, device: Device) => {
		if (!device || typeof device !== 'object') return false;
		if (!isValidDirectLinkKey(device.deviceKey)) {
			appendTrustDebugLog(
				`trusted: rejected, invalid key from ip="${device.deviceIP}"`,
			);
			return false;
		}
		const record = getDeskScreenGlobal().trustedDevicesService.trust(device);
		appendTrustDebugLog(
			`trusted: stored key for ip="${device.deviceIP}" ok=${Boolean(record)}`,
		);
		return Boolean(record);
	});

	ipcMain.handle(IpcEvents.UntrustDevice, (_, keyHash: string) => {
		getDeskScreenGlobal().trustedDevicesService.untrust(keyHash);
		return getDeskScreenGlobal().trustedDevicesService.list();
	});

	ipcMain.handle(
		IpcEvents.TouchTrustedDevice,
		(_, payload: { keyHash: string; device: Device }) => {
			const { keyHash, device } = payload || ({} as typeof payload);
			if (!keyHash || !device) return;
			getDeskScreenGlobal().trustedDevicesService.touch(keyHash, device);
		},
	);

	ipcMain.handle(
		IpcEvents.RespondToTrustRequest,
		(_, payload: { device: Device; isAllowed: boolean }) => {
			const { device, isAllowed } = payload || ({} as typeof payload);
			if (!device || typeof device !== 'object') return false;
			appendTrustDebugLog(
				`trust-response ip="${device.deviceIP}" allowed=${Boolean(isAllowed)}`,
			);
			if (isAllowed) {
				getDeskScreenGlobal().trustedDevicesService.trust(device);
				clearKeyAttempts(device.deviceIP);
			}
			const sharingSession =
				getDeskScreenGlobal().sharingSessionService.sharingSessions.get(
					device.sharingSessionID,
				);
			sharingSession?.respondToTrustRequest(Boolean(isAllowed), device.id);
			return Boolean(isAllowed);
		},
	);

	ipcMain.handle(IpcEvents.ResetTrustAttempts, () => {
		keyAttempts.clear();
		globalFailures = [];
		appendTrustDebugLog('failure counters reset by the user');
		return true;
	});

	// a viewer can be waiting on its own screen while this window hides behind the
	// browser, so the "someone wants to connect" alert has to come to the front
	ipcMain.handle(IpcEvents.BringMainWindowToFront, () => {
		if (!mainWindow || mainWindow.isDestroyed()) return false;
		if (mainWindow.isMinimized()) mainWindow.restore();
		mainWindow.show();
		mainWindow.focus();
		mainWindow.setAlwaysOnTop(true, 'screen-saver');
		mainWindow.flashFrame(true);
		setTimeout(() => {
			if (mainWindow && !mainWindow.isDestroyed()) {
				mainWindow.flashFrame(false);
				mainWindow.setAlwaysOnTop(false);
			}
		}, 4000);
		return true;
	});

	// side effect free check, used before asking an approved device for its key:
	// a key that is already known must not be requested again
	ipcMain.handle(
		IpcEvents.IsKeyProofKnown,
		(_, payload: { nonce?: string; proof?: string }) => {
			const { nonce, proof } = payload || {};
			if (!nonce || !proof) return false;
			return Boolean(
				getDeskScreenGlobal().trustedDevicesService.verifyProof(nonce, proof),
			);
		},
	);

	ipcMain.handle(IpcEvents.GetPort, () => {
		return signalingServer.port;
	});

	ipcMain.handle(IpcEvents.GetAppPath, () => {
		const deskScreenGlobal = getDeskScreenGlobal();
		return deskScreenGlobal.appPath;
	});

	ipcMain.handle(
		IpcEvents.UnmarkRoomIDAsTaken,
		(_, roomID: string, sessionID?: string) => {
			const deskScreenGlobal = getDeskScreenGlobal();
			// one helper dying must not release a room another live session still
			// serves: the next owner socket was then refused as "invalid-room" and the
			// room lost its host entirely (viewers saw "host missing")
			if (
				sessionID &&
				deskScreenGlobal.sharingSessionService.hasSessionServingRoomExcept(
					roomID,
					sessionID,
				)
			) {
				appendTrustDebugLog(
					`room "${roomID}" stays marked, another live session still serves it`,
				);
				return;
			}
			deskScreenGlobal.roomIDService.unmarkRoomIDAsTaken(roomID);
		},
	);

	/**
	 * The hidden helper renderer of a session owns its signaling socket, so once it
	 * is gone the session can never signal again: the viewer sits on "connected"
	 * while nothing arrives. Drop the zombie, free the room mark and the single
	 * viewer slot, then rebuild a waiting session so the next attempt lands
	 * somewhere real instead of bouncing off a stale "slot taken" refusal.
	 */
	function onHelperRendererLost(session: {
		id: string;
		roomID: string;
		deviceID: string;
	}): void {
		const deskScreenGlobal = getDeskScreenGlobal();
		const { sharingSessionService, roomIDService, connectedDevicesService } =
			deskScreenGlobal;
		if (
			sharingSessionService.waitingForConnectionSharingSession?.id === session.id
		) {
			sharingSessionService.waitingForConnectionSharingSession = null;
		}
		sharingSessionService.sharingSessions.delete(session.id);
		roomIDService.unmarkRoomIDAsTaken(session.roomID);
		unpinSourceWindow();
		// every viewer of this helper is gone with it
		connectedDevicesService.disconnectDevicesBySessionID(session.id);
		appendTrustDebugLog(
			`helper lost: session ${session.id} dropped, room "${session.roomID}" released`,
		);
		void createWaitingForConnectionSharingSession(session.roomID);
	}

	async function getPersistentWaitingRoomID(): Promise<string | undefined> {
		if (store.has(ElectronStoreKeys.PersistentWaitingRoomId)) {
			return store.get(ElectronStoreKeys.PersistentWaitingRoomId);
		}
		return undefined;
	}

	async function createWaitingForConnectionSharingSession(
		roomID?: string,
	): Promise<void> {
		try {
			const deskScreenGlobal = getDeskScreenGlobal();
			if (
				deskScreenGlobal.sharingSessionService
					.waitingForConnectionSharingSession !== null
			) {
				return;
			}
			// while viewers are attached, the session that is already sharing keeps
			// the room open for the next ones by itself. A second owner socket in the
			// same room would only make the viewer pick the wrong host.
			if (deskScreenGlobal.connectedDevicesService.getConnectedViewerCount() > 0) {
				appendTrustDebugLog(
					'create waiting session: skipped, a session is already serving viewer(s)',
				);
				return;
			}
			// an idle session whose helper is still alive keeps the room open too: a
			// second owner socket there made viewers pick the fresh one and dropped the
			// link the old helper was still holding
			const liveSession = [
				...deskScreenGlobal.sharingSessionService.sharingSessions.values(),
			].find((session) => session?.isHelperRendererAlive?.());
			if (liveSession) {
				// reuse it as the waiting session instead of leaving a session that
				// nobody can reach: a room with two owner sockets makes a viewer wait
				// for an approval that never comes
				if (liveSession.status !== SharingSessionStatusEnum.SHARING) {
					deskScreenGlobal.sharingSessionService.waitingForConnectionSharingSession =
						liveSession;
					appendTrustDebugLog(
						`create waiting session: reused live session "${liveSession.id}" as waiting`,
					);
				} else {
					appendTrustDebugLog(
						`create waiting session: skipped, session "${liveSession.id}" is still alive`,
					);
				}
				return;
			}
			// sessions whose helper renderer is gone cannot signal or capture
			// anything, but their owner entries keep sitting in the room and make it
			// look hosted to a viewer, so they are dropped before a new one is made
			[
				...deskScreenGlobal.sharingSessionService.sharingSessions.entries(),
			].forEach(([sessionID, session]) => {
				if (!session) return;
				session.destroy();
				session.setStatus(SharingSessionStatusEnum.DESTROYED);
				deskScreenGlobal.sharingSessionService.sharingSessions.delete(
					sessionID,
				);
				appendTrustDebugLog(`zombie session "${sessionID}" dropped`);
			});
			// a viewer that just left keeps the single slot occupied for a moment.
			// Never tear a watching viewer down to make room for a waiting session:
			// the availability listener creates it as soon as the slot is free
			const waitStartedAt = Date.now();
			while (
				!deskScreenGlobal.connectedDevicesService.isSlotAvailable() &&
				Date.now() - waitStartedAt < 5000
			) {
				await new Promise((resolve) => {
					setTimeout(resolve, 100);
				});
			}
			if (!deskScreenGlobal.connectedDevicesService.isSlotAvailable()) {
				appendTrustDebugLog(
					'create waiting session: viewer still connected, deferred until it leaves',
				);
				return;
			}
			// reuse the same room id between app restarts, so a device that was
			// upgraded to a "direct link" keeps working with its saved address
			const persistentRoomID = roomID || (await getPersistentWaitingRoomID());
			const waitingSession =
				await deskScreenGlobal.sharingSessionService.createWaitingForConnectionSharingSession(
					persistentRoomID,
				);
			if (!store.has(ElectronStoreKeys.PersistentWaitingRoomId)) {
				store.set(
					ElectronStoreKeys.PersistentWaitingRoomId,
					waitingSession.roomID,
				);
			}
			waitingSession.setOnDeviceConnectedCallback(onDeviceConnectedCallback);
			waitingSession.setOnDeviceTrustRequestedCallback(
				onDeviceTrustRequestedCallback,
			);
			waitingSession.setOnHelperRendererLostCallback(onHelperRendererLost);
		} catch (error) {
			console.error('Failed to create waiting sharing session', error);
		}
	}

	ipcMain.handle(
		IpcEvents.CreateWaitingForConnectionSharingSession,
		async (_, roomID?: string) => {
			await createWaitingForConnectionSharingSession(roomID);
		},
	);

	function resetWaitingForConnectionSharingSession(): void {
		const sharingSession =
			getDeskScreenGlobal().sharingSessionService
				.waitingForConnectionSharingSession;
		const roomID = sharingSession?.roomID;
		sharingSession?.denyConnectionForPartner();
		sharingSession?.disconnectByHostMachineUser();
		sharingSession?.destroy();
		sharingSession?.setStatus(SharingSessionStatusEnum.NOT_CONNECTED);
		unpinSourceWindow();
		getDeskScreenGlobal().sharingSessionService.sharingSessions.delete(
			sharingSession?.id as string,
		);
		if (roomID) {
			getDeskScreenGlobal().roomIDService.unmarkRoomIDAsTaken(roomID);
		}
		getDeskScreenGlobal().sharingSessionService.waitingForConnectionSharingSession =
			null;
	}

	ipcMain.handle(IpcEvents.ResetWaitingForConnectionSharingSession, () => {
		resetWaitingForConnectionSharingSession();
	});

	const removeViewerAvailabilityListener =
		getDeskScreenGlobal().connectedDevicesService.addAvailabilityListener(
			(state) => {
				const isAvailable = state === 'available';
				const targetWindow = mainWindow?.isDestroyed() ? null : mainWindow;
				if (targetWindow) {
					targetWindow.webContents.send(
						IpcEvents.ViewerConnectionAvailabilityChanged,
						{
							isAvailable,
						},
					);
				}
				if (isAvailable) {
					void createWaitingForConnectionSharingSession();
				}
			},
		);

	mainWindow.on('closed', () => {
		removeViewerAvailabilityListener();
	});

	ipcMain.on('trust-debug-log', (_, line: string) => {
		appendTrustDebugLog(`[renderer] ${line}`);
	});

	ipcMain.handle(
		IpcEvents.SetDeviceConnectedStatus,
		(_, payload?: { sessionId?: string; deviceId?: string }) => {
			const sessionId = payload?.sessionId;
			const deviceId = payload?.deviceId;
			appendTrustDebugLog(
				`set-device-connected-status called sessionId="${
					sessionId ?? ''
				}" deviceId="${deviceId ?? ''}"`,
			);
			const sharingSessionService = getDeskScreenGlobal().sharingSessionService;
			// prefer the session the viewer is really attached to: the waiting
			// session may already have been rotated while the device connected
			const targetSession =
				(sessionId
					? sharingSessionService.sharingSessions.get(sessionId)
					: null) ?? sharingSessionService.waitingForConnectionSharingSession;
			targetSession?.setStatus(SharingSessionStatusEnum.CONNECTED);
			// only the device that was just approved may start receiving
			targetSession?.sendUserAllowedToConnect(deviceId);
		},
	);

	ipcMain.handle(
		IpcEvents.GetSourceDisplayIDByDesktopCapturerSourceID,
		(_, sourceId) => {
			return getDeskScreenGlobal().desktopCapturerSourcesService.getSourceDisplayIDByDisplayCapturerSourceID(
				sourceId,
			);
		},
	);

	ipcMain.handle(
		IpcEvents.DisconnectPeerAndDestroySharingSessionBySessionID,
		(_, sessionId) => {
			const sharingSession =
				getDeskScreenGlobal().sharingSessionService.sharingSessions.get(
					sessionId,
				);
			if (sharingSession) {
				getDeskScreenGlobal().connectedDevicesService.disconnectDeviceByID(
					sharingSession.deviceID,
				);
			}
			sharingSession?.disconnectByHostMachineUser();
			sharingSession?.destroy();
			unpinSourceWindow();
			getDeskScreenGlobal().sharingSessionService.sharingSessions.delete(
				sessionId,
			);
		},
	);

	ipcMain.handle(
		IpcEvents.GetDesktopCapturerSourceIdBySharingSessionId,
		(_, sessionId) => {
			return getDeskScreenGlobal().sharingSessionService.sharingSessions.get(
				sessionId,
			)?.desktopCapturerSourceID;
		},
	);

	ipcMain.handle(IpcEvents.GetConnectedDevices, () => {
		return getDeskScreenGlobal().connectedDevicesService.getDevices();
	});
	ipcMain.handle('save-capture-frame', (_, dataUrl: string) => {
		try {
			const base64 = String(dataUrl).replace(/^data:image\/png;base64,/, '');
			const filePath = join(tmpdir(), 'deskScreen-capture-frame.png');
			writeFileSync(filePath, Buffer.from(base64, 'base64'));
			appendTrustDebugLog(`capture frame written to "${filePath}"`);
			return filePath;
		} catch (error) {
			appendTrustDebugLog(`capture frame failed: ${error}`);
			return '';
		}
	});

	ipcMain.handle(IpcEvents.GetViewerConnectionAvailability, () => {
		return getDeskScreenGlobal().connectedDevicesService.isSlotAvailable();
	});

	ipcMain.handle(IpcEvents.GetConnectedViewerCount, () => {
		const service = getDeskScreenGlobal().connectedDevicesService;
		return {
			count: service.getConnectedViewerCount(),
			max: service.getMaxViewers(),
			isFull: !service.hasCapacity(),
		};
	});

	ipcMain.handle(IpcEvents.GetMaxConnectedViewers, () => {
		const service = getDeskScreenGlobal().connectedDevicesService;
		return {
			value: service.getMaxViewers(),
			count: service.getConnectedViewerCount(),
		};
	});

	ipcMain.handle(IpcEvents.SetMaxConnectedViewers, (_, value: unknown) => {
		const service = getDeskScreenGlobal().connectedDevicesService;
		const applied = service.setMaxViewers(sanitizeMaxConnectedViewers(value));
		if (store.has(ElectronStoreKeys.MaxConnectedViewers)) {
			store.delete(ElectronStoreKeys.MaxConnectedViewers);
		}
		// the store only holds strings, so the limit is written as text
		store.set(ElectronStoreKeys.MaxConnectedViewers, String(applied));
		appendTrustDebugLog(
			`max-viewers: set to ${applied} (currently watching ${service.getConnectedViewerCount()})`,
		);
		if (mainWindow && !mainWindow.isDestroyed()) {
			mainWindow.webContents.send(
				IpcEvents.GetMaxConnectedViewers,
				{ value: applied },
				);
		}
		return applied;
	});

	ipcMain.handle(IpcEvents.GetViewerStreamStats, () => {
		const now = Date.now();
		const stats: ViewerStreamStats[] = [];
		viewerStreamStats.forEach((entry, deviceId) => {
			// a viewer that stopped reporting must not keep a number on screen
			if (now - entry.sampledAt > 8000) {
				viewerStreamStats.delete(deviceId);
				return;
			}
			stats.push({ ...entry });
		});
		return stats;
	});

	ipcMain.on(
		'viewer-stream-stats',
		(_, payload: ViewerStreamStats) => {
			if (!payload?.deviceId) return;
			viewerStreamStats.set(payload.deviceId, {
				...payload,
				sampledAt: Date.now(),
			});
		},
	);

	/** drop one viewer and keep the others watching */
	ipcMain.handle(IpcEvents.DisconnectViewerByDeviceId, (_, deviceId: string) => {
		const { connectedDevicesService, sharingSessionService } =
			getDeskScreenGlobal();
		if (!deviceId) return false;
		const device = connectedDevicesService
			.getDevices()
			.find((candidate) => candidate.id === deviceId);
		if (!device) return false;
		sharingSessionService.sharingSessions
			.get(device.sharingSessionID)
			?.disconnectByHostMachineUser(device.id);
		void connectedDevicesService.disconnectDeviceByID(device.id);
		appendTrustDebugLog(`disconnect-viewer: device "${device.id}" dropped`);
		return true;
	});

	/** the host said no to a viewer that is still waiting for approval */
	ipcMain.handle(IpcEvents.DenyPendingViewer, (_, deviceId: string) => {
		const { connectedDevicesService, sharingSessionService } =
			getDeskScreenGlobal();
		const pending = connectedDevicesService.takePendingDevice(deviceId);
		if (!pending.id) return false;
		const session =
			sharingSessionService.sharingSessions.get(pending.sharingSessionID) ??
			sharingSessionService.waitingForConnectionSharingSession;
		session?.denyConnectionForPartner(pending.id);
		connectedDevicesService.removePendingDevice(pending.id);
		appendTrustDebugLog(`denied pending viewer "${pending.id}"`);
		return true;
	});

	/**
	 * the helper found no peer link for a device that is still marked as pending:
	 * that viewer closed (or reloaded) before the host answered, so the request is
	 * dropped instead of being approved into nothing, and the next one is shown
	 */
	ipcMain.on('pending-viewer-unreachable', (_, deviceId: string) => {
		if (!deviceId) return;
		const { connectedDevicesService } = getDeskScreenGlobal();
		const pending = connectedDevicesService.takePendingDevice(deviceId);
		if (!pending.id) {
			connectedDevicesService.removePendingDevice(deviceId);
			return;
		}
		connectedDevicesService.removePendingDevice(pending.id);
		appendTrustDebugLog(
			`pending viewer "${pending.id}" has no link left, request dropped`,
		);
		const next = connectedDevicesService.getPendingDevices()[0];
		const target = mainWindow;
		if (next && target && !target.isDestroyed()) {
			target.webContents.send(IpcEvents.SetPendingConnectionDevice, next);
		}
	});

	ipcMain.handle(IpcEvents.DisconnectDeviceById, (_, id) => {
		getDeskScreenGlobal().connectedDevicesService.disconnectDeviceByID(id);
	});

	/**
	 * "断开所有设备的连接": really end every viewing session. Each helper is told to
	 * notify and drop all of its links first, so the players show their notice
	 * and their sockets close; only then are the sessions destroyed and the
	 * viewer slots freed, which also brings the waiting session back
	 */
	ipcMain.handle(IpcEvents.DisconnectAllDevices, async () => {
		await endEverySharingSession('disconnect-all');
		return true;
	});

	// "clear" in the source picker means nobody should keep watching the old
	// source: the viewers are told by the host machine and their peers are torn
	// down, so the next pick starts from a clean session
	ipcMain.handle(IpcEvents.StopActiveSharing, async () => {
		// the renderer's idea of "someone is watching" is only a polled hint, so the
		// real count decides here: clearing a preset with nobody watching must not
		// tear the waiting session down
		const watching = getDeskScreenGlobal()
			.connectedDevicesService.getConnectedViewerCount();
		if (watching === 0) {
			appendTrustDebugLog(
				'stop-active-sharing: no viewer watching, nothing to stop',
			);
			return false;
		}
		await endEverySharingSession('stop-active-sharing');
		unpinSourceWindow();
		return true;
	});

	ipcMain.handle(IpcEvents.AppLanguageChanged, (_, newLang) => {
		if (store.has(ElectronStoreKeys.AppLanguage)) {
			store.delete(ElectronStoreKeys.AppLanguage);
		}
		store.set(ElectronStoreKeys.AppLanguage, newLang);
		getDeskScreenGlobal().sharingSessionService.sharingSessions.forEach(
			(sharingSession) => {
				sharingSession?.appLanguageChanged();
			},
		);
		i18n.changeLanguage(newLang);
	});

	ipcMain.handle(IpcEvents.GetDesktopCapturerServiceSourcesMap, () => {
		const map =
			getDeskScreenGlobal().desktopCapturerSourcesService.getSourcesMap();
		const res = {};

		for (const key of map.keys()) {
			const source = map.get(key);
			// eslint-disable-next-line @typescript-eslint/ban-ts-comment
			// @ts-ignore
			res[key] = {
				source: {
					thumbnail: source?.source.thumbnail?.toDataURL(),
					appIcon: source?.source.appIcon?.toDataURL(),
					name: source?.source.name,
				},
			};
		}
		return res;
	});

	ipcMain.handle(
		IpcEvents.GetDesktopCapturerServiceSourcesByIds,
		(_, ids: string[]) => {
			const map =
				getDeskScreenGlobal().desktopCapturerSourcesService.getSourcesMap();
			const res = {};

			ids.forEach((id) => {
				const source = map.get(id);
				if (!source) return;
				// eslint-disable-next-line @typescript-eslint/ban-ts-comment
				// @ts-ignore
				res[id] = {
					source: {
						thumbnail: source?.source.thumbnail?.toDataURL(),
						appIcon: source?.source.appIcon?.toDataURL(),
						name: source?.source.name,
					},
				};
			});
			return res;
		},
	);

	/**
	 * the session a source change belongs to: the waiting one while nobody is
	 * watching, otherwise the session that is really serving the viewers. writing
	 * to a null waiting session was why picking a source while people watched did
	 * nothing at all
	 */
	function getSessionForSourcePick(): SharingSession | null {
		const { connectedDevicesService, sharingSessionService } =
			getDeskScreenGlobal();
		const waiting = sharingSessionService.waitingForConnectionSharingSession;
		if (waiting) return waiting;
		const devices = connectedDevicesService.getDevices();
		for (const device of devices) {
			const session = sharingSessionService.sharingSessions.get(
				device.sharingSessionID,
			);
			if (session) return session;
		}
		return (
			Array.from(sharingSessionService.sharingSessions.values()).find(
				Boolean,
			) ?? null
		);
	}

	ipcMain.handle(
		IpcEvents.GetWaitingForConnectionSharingSessionSourceId,
		() => {
			return getSessionForSourcePick()?.desktopCapturerSourceID ?? '';
		},
	);

	/**
	 * tells every viewer the host stopped sharing, then tears the sessions down so
	 * the freed slots also bring a fresh waiting session back
	 */
	async function endEverySharingSession(reason: string): Promise<void> {
		const { connectedDevicesService, sharingSessionService } =
			getDeskScreenGlobal();
		const sessions = new Set(
			Array.from(sharingSessionService.sharingSessions.values()).filter(
				Boolean,
			),
		);
		const waitingSession =
			sharingSessionService.waitingForConnectionSharingSession;
		if (waitingSession) sessions.add(waitingSession);

		sessions.forEach((session) => {
			session?.disconnectAllViewersByHostMachineUser();
		});
		// let the notice and the socket closes leave before the peers go away
		await new Promise((resolve) => {
			setTimeout(resolve, 300);
		});

		sessions.forEach((session) => {
			if (!session) return;
			session.destroy();
			session.setStatus(SharingSessionStatusEnum.NOT_CONNECTED);
			sharingSessionService.sharingSessions.delete(session.id);
			if (sharingSessionService.waitingForConnectionSharingSession === session) {
				sharingSessionService.waitingForConnectionSharingSession = null;
			}
		});

		connectedDevicesService.disconnectAllDevices();
		unpinSourceWindow();
		appendTrustDebugLog(
			`${reason}: ${sessions.size} session(s) ended, every viewer dropped`,
		);
		// ending every session leaves no room behind, so the address block has
		// nothing to hand out until a fresh waiting session exists
		setTimeout(() => {
			void createWaitingForConnectionSharingSession();
		}, 600);
	}

	function startSharingOnWaitingForConnectionSharingSession(payload?: {
		sessionId?: string;
		sourceId?: string;
		deviceId?: string;
	}): void {
		const deskScreenGlobal = getDeskScreenGlobal();
		const { connectedDevicesService, sharingSessionService, roomIDService } =
			deskScreenGlobal;
		const waitingSession =
			sharingSessionService.waitingForConnectionSharingSession;
		// the viewer may be attached to a session that is no longer the waiting
		// one (the waiting session gets rotated on resets), so the caller can
		// name the session the device really belongs to
		const requestedSession = payload?.sessionId
			? sharingSessionService.sharingSessions.get(payload.sessionId) ?? null
			: null;
		const sharingSession = requestedSession ?? waitingSession;

		appendTrustDebugLog(
			`start-sharing: capacity=${String(
				connectedDevicesService.hasCapacity(),
			)} watching=${connectedDevicesService.getConnectedViewerCount()} pendingId="${
				payload?.deviceId ??
				connectedDevicesService.getPendingDevices()[0]?.id ??
				''
			}" requestedSession="${payload?.sessionId ?? ''}" resolvedFrom=${
				requestedSession ? 'requested' : 'waiting'
			} sessionFound=${sharingSession !== null}`,
		);

		if (payload?.sourceId && sharingSession !== null) {
			sharingSession.setDesktopCapturerSourceID(payload.sourceId);
		}
		appendTrustDebugLog(
			`start-sharing: session sourceId="${sharingSession?.desktopCapturerSourceID ?? ''}"`,
		);
		// a covered window stops feeding the capturer, so keep it above the others
		// for as long as it is being shared
		if (sharingSession?.desktopCapturerSourceID) {
			pinSourceWindow(sharingSession.desktopCapturerSourceID);
		}

		// a session whose helper renderer is gone cannot capture or signal anything,
		// so sharing on it would leave the viewer connected to nothing
		if (sharingSession !== null && !sharingSession.isHelperRendererAlive()) {
			appendTrustDebugLog(
				`start-sharing: session "${sharingSession.id}" has no live helper, aborting and rebuilding`,
			);
			onHelperRendererLost(sharingSession);
			return;
		}

		const pendingDevice = connectedDevicesService.takePendingDevice(
			payload?.deviceId,
		);
		if (!pendingDevice.id) {
			appendTrustDebugLog('start-sharing: no pending device, aborted');
			return;
		}

		if (!connectedDevicesService.hasCapacity()) {
			sharingSession?.denyConnectionForPartner(pendingDevice.id);
			connectedDevicesService.removePendingDevice(pendingDevice.id);
			appendTrustDebugLog(
				`start-sharing: all viewer slots taken, denied device "${pendingDevice.id}"`,
			);
			return;
		}

		// the room is released once the first viewer starts watching; it stays taken
		// while others keep joining on the same link
		const isFirstViewer = connectedDevicesService.getConnectedViewerCount() === 0;
		if (sharingSession !== null && isFirstViewer) {
			roomIDService.unmarkRoomIDAsTaken(sharingSession.roomID);
		}

		try {
			connectedDevicesService.addDevice(pendingDevice);
		} catch (error) {
			console.error('failed to admit viewer', error);
			if (sharingSession !== null) {
				sharingSession.setStatus(SharingSessionStatusEnum.ERROR);
				sharingSession.denyConnectionForPartner(pendingDevice.id);
				if (sharingSession === waitingSession) {
					sharingSessionService.waitingForConnectionSharingSession = null;
				}
			}
			connectedDevicesService.removePendingDevice(pendingDevice.id);
			appendTrustDebugLog('start-sharing: failed to admit viewer');
			return;
		}

		if (sharingSession !== null) {
			// only this device is called: the other viewers already have their peer
			sharingSession.callPeer(pendingDevice.id);
			sharingSession.setStatus(SharingSessionStatusEnum.SHARING);
			if (sharingSession === waitingSession) {
				sharingSessionService.waitingForConnectionSharingSession = null;
			}
			appendTrustDebugLog(
				`start-sharing: callPeer done for device "${pendingDevice.id}" on session "${
					sharingSession.id
				}", watching=${connectedDevicesService.getConnectedViewerCount()}`,
			);
		} else {
			appendTrustDebugLog('start-sharing: no session to call, nothing called');
		}

		connectedDevicesService.removePendingDevice(pendingDevice.id);

		// viewers that were approved before a source was picked are still queued:
		// the capture only exists now, so they get their offer here instead of
		// waiting for another manual approval
		if (sharingSession !== null && sharingSession.desktopCapturerSourceID) {
			const waiting = connectedDevicesService.getPendingDevices();
			waiting.forEach((device) => {
				if (!connectedDevicesService.hasCapacity()) {
					sharingSession.denyConnectionForPartner(device.id);
					connectedDevicesService.removePendingDevice(device.id);
					appendTrustDebugLog(
						`start-sharing: dropped queued device "${device.id}", no slot left`,
					);
					return;
				}
				try {
					connectedDevicesService.addDevice(device);
				} catch (error) {
					appendTrustDebugLog(
						`start-sharing: failed to admit queued device "${
							device.id
						}": ${String(error)}`,
					);
					connectedDevicesService.removePendingDevice(device.id);
					return;
				}
				sharingSession.callPeer(device.id);
				connectedDevicesService.removePendingDevice(device.id);
				appendTrustDebugLog(
					`start-sharing: queued device "${device.id}" called after capture was ready, watching=${connectedDevicesService.getConnectedViewerCount()}`,
				);
			});
		}
	}

	ipcMain.handle(
		IpcEvents.StartSharingOnWaitingForConnectionSharingSession,
		(
			_,
			payload?: { sessionId?: string; sourceId?: string; deviceId?: string },
		) => {
			startSharingOnWaitingForConnectionSharingSession(payload);
		},
	);

	ipcMain.handle(IpcEvents.GetPendingConnectionDevice, () => {
		return getDeskScreenGlobal().connectedDevicesService.pendingConnectionDevice;
	});

	ipcMain.handle(IpcEvents.GetWaitingForConnectionSharingSessionRoomId, () => {
		const { sharingSessionService } = getDeskScreenGlobal();
		// while viewers are watching there is no waiting session, but the link on
		// screen must stay usable so that more viewers can still join
		const waitingRoomID = sharingSessionService.waitingForConnectionSharingSession
			?.roomID;
		if (waitingRoomID) return waitingRoomID;
		const activeSession = [...sharingSessionService.sharingSessions.values()].find(
			(session) => session.roomID !== '',
		);
		return activeSession?.roomID;
	});

	ipcMain.handle(
		IpcEvents.GetDesktopSharingSourceIds,
		async (_, { isEntireScreenToShareChosen }) => {
			if (isLinuxWaylandSession) {
				return [];
			}
			// ensure sources are up to date at request time
			await getDeskScreenGlobal().desktopCapturerSourcesService.refreshDesktopCapturerSources();

			if (isEntireScreenToShareChosen === true) {
				return getDeskScreenGlobal()
					.desktopCapturerSourcesService.getScreenSources()
					.map((source) => source.id);
			}
			return getDeskScreenGlobal()
				.desktopCapturerSourcesService.getAppWindowSources()
				.map((source) => source.id);
		},
	);

	ipcMain.handle(IpcEvents.SetDesktopCapturerSourceId, (_, id) => {
		const session = getSessionForSourcePick();
		const watching = getDeskScreenGlobal().connectedDevicesService.getConnectedViewerCount();
		appendTrustDebugLog(
			`set-source-id: id="${id}" session="${session?.id ?? ''}" watching=${watching}`,
		);
		// a session that is already serving viewers switches the live stream here:
		// the helper replaces the track on every open peer, so nobody has to be
		// re-approved for the new source
		session?.setDesktopCapturerSourceID(id);
		if (session && id) pinSourceWindow(id);
	});

	ipcMain.handle(IpcEvents.GetIsFirstTimeAppStart, () => {
		if (store.has(ElectronStoreKeys.IsNotFirstTimeAppStart)) {
			return false;
		}
		return true;
	});

	ipcMain.handle(IpcEvents.SetAppStartedOnce, () => {
		if (store.has(ElectronStoreKeys.IsNotFirstTimeAppStart)) {
			store.delete(ElectronStoreKeys.IsNotFirstTimeAppStart);
		}
		store.set(ElectronStoreKeys.IsNotFirstTimeAppStart, 'true');
	});

	ipcMain.handle(IpcEvents.GetAppLanguage, () => {
		if (store.has(ElectronStoreKeys.AppLanguage)) {
			return store.get(ElectronStoreKeys.AppLanguage);
		}
		return 'en';
	});

	ipcMain.handle(IpcEvents.DestroySharingSessionById, (_, id) => {
		if (
			getDeskScreenGlobal().sharingSessionService
				.waitingForConnectionSharingSession?.id === id
		) {
			getDeskScreenGlobal().sharingSessionService.waitingForConnectionSharingSession =
				null;
		}
		const sharingSession =
			getDeskScreenGlobal().sharingSessionService.sharingSessions.get(id);
		sharingSession?.setStatus(SharingSessionStatusEnum.DESTROYED);
		sharingSession?.destroy();
		unpinSourceWindow();
		getDeskScreenGlobal().sharingSessionService.sharingSessions.delete(id);
	});

	ipcMain.handle(IpcEvents.OpenExternalLink, (_, url: string) => {
		if (typeof url !== 'string') {
			return;
		}
		shell.openExternal(url);
	});

	ipcMain.handle(IpcEvents.WriteTextToClipboard, (_, text) => {
		clipboard.writeText(text);
	});

	ipcMain.handle(IpcEvents.CheckScreenRecordingPermission, () => {
		return checkScreenRecordingPermission();
	});

	ipcMain.handle(IpcEvents.RelaunchApp, () => {
		app.relaunch();
		app.exit(0);
	});

	void createWaitingForConnectionSharingSession();
};
