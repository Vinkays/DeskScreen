// import SuccessStep from '../components/StepsOfStepper/SuccessStep';

import {
	Button,
	Dialog,
	H1,
	H3,
	H4,
	H5,
	Icon,
	Spinner,
} from '@blueprintjs/core';
import { createStyles, makeStyles } from '@material-ui/core/styles';
import AllowConnectionForDeviceAlert from '@renderer/components/AllowConnectionForDeviceAlert';
import AllowTrustForDeviceAlert from '@renderer/components/AllowTrustForDeviceAlert';
import LanguageSelector from '@renderer/components/LanguageSelector';
import DeviceConnectedInfoButton from '@renderer/components/StepperPanel/DeviceConnectedInfoButton';
import FlowIndicator from '@renderer/components/FlowIndicator';
import AutoShareSourcePicker, {
	AutoShareSourceKind,
} from '@renderer/components/StepsOfStepper/AutoShareSourcePicker';
import ScanQRStep from '@renderer/components/StepsOfStepper/ScanQRStep';
import { getShuffledArrayOfHello } from '@renderer/configs/i18next.config.client';
import { showMessageFromNewToaster } from '@renderer/utils/showMessageFromNewToaster';
import React, { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Col, Grid, Row } from 'react-flexbox-grid';
import { useTranslation } from 'react-i18next';
import { Device } from '../../../common/Device';
import { IpcEvents } from '../../../common/IpcEvents.enum';

/**
 * How long after answering the connection dialog a trust request from the same
 * device is still treated as part of the same interaction. The helper asks for
 * the key right after the approval, so the window only has to cover that hop.
 */
const TRUST_FOLD_WINDOW_MS = 30 * 1000;

/**
 * How long a viewer that was just allowed may reconnect (it reconnects by
 * itself after saving its key) without being asked for approval again.
 */
const RECONNECT_ALLOW_WINDOW_MS = 120 * 1000;

/**
 * Identifies the physical viewing device across sessions: the server hands out
 * a new device id on every reconnect, but the deviceUID stays the same.
 */
const approvalKeyOf = (device: Device | null | undefined): string | null =>
	device ? device.deviceUID || device.id || null : null;

const useStyles = makeStyles(() =>
	createStyles({
		stepContent: {
			display: 'flex',
			flexDirection: 'column',
			justifyContent: 'center',
			alignItems: 'center',
		},
		stepLabelContent: {
			marginTop: '10px !important',
			height: '110px',
		},
		stepperComponent: {
			paddingBottom: '0px',
		},
	}),
);

interface Props {
	activeStep: number;
	setActiveStep: React.Dispatch<React.SetStateAction<number>>;
	isAllowDeviceAlertOpen: boolean;
	setIsAllowDeviceAlertOpen: (isOpen: boolean) => void;
	isUserAllowedConnection: boolean;
	setIsUserAllowedConnection: (isAllowed: boolean) => void;
	pendingConnectionDevice: Device | null;
	setPendingConnectionDevice: (device: Device | null) => void;
	handleReset: () => void;
}

const DeskScreenStepper = ({
	setActiveStep,
	isAllowDeviceAlertOpen,
	setIsAllowDeviceAlertOpen,
	isUserAllowedConnection,
	setIsUserAllowedConnection,
	pendingConnectionDevice,
	setPendingConnectionDevice,
	handleReset,
}: Props): ReactNode => {
	const classes = useStyles();
	const { t } = useTranslation();

	const [isNoWiFiError, setisNoWiFiError] = useState(false);
	const [isSelectLanguageDialogOpen, setIsSelectLanguageDialogOpen] =
		useState(false);
	const [helloWord, setHelloWord] = useState('Hello');
	const [trustRequestDevice, setTrustRequestDevice] = useState<Device | null>(
		null,
	);
	// the same pending device can arrive several times, one per helper session
	const lastPendingKeyRef = useRef<string | null>(null);
	/** viewers waiting for their own approval dialog, handled one at a time */
	const pendingQueueRef = useRef<Device[]>([]);
	const isApprovalAlertOpenRef = useRef(false);
	const drainQueueRef = useRef<(() => Promise<void>) | null>(null);
	// source the host prepared before a viewer joined, so a trusted device can
	// start sharing without the select/confirm steps
	const [autoShareSourceId, setAutoShareSourceId] = useState<string | null>(
		null,
	);
	const [autoShareSourceKind, setAutoShareSourceKind] =
		useState<AutoShareSourceKind>('screen');
	// mirror of autoShareSourceId for callbacks registered once (ipc listeners)
	const autoShareSourceIdRef = useRef<string | null>(null);
	// true while a viewer is actually streaming: the server releases the room id
	// once sharing starts, so a second viewer opening the link is rejected
	const [isViewerConnected, setIsViewerConnected] = useState(false);
	/**
	 * viewers that really hold a slot (streaming or waiting for a source),
	 * used by the flow indicator. `isViewerConnected` above only says that no
	 * slot is free any more, which is not the same question.
	 */
	const [connectedViewerCount, setConnectedViewerCount] = useState(0);
	/**
	 * A viewer may ask to be remembered while its connection dialog is still
	 * open. Instead of stacking a second, nearly identical dialog on top, the
	 * request is folded into the one the user is already looking at.
	 */
	const [isTrustOptionVisible, setIsTrustOptionVisible] = useState(false);
	/**
	 * Defaults to off on purpose: remembering the key is exactly the kind of
	 * decision the dialog exists for, so it has to be an active click and never
	 * a value that just happened to be pre-selected.
	 */
	const [isTrustOptionChecked, setIsTrustOptionChecked] = useState(false);
	/** mirrors the prop so the once-registered ipc listener reads fresh value */
	const pendingDeviceRef = useRef<Device | null>(null);
	pendingDeviceRef.current = pendingConnectionDevice;
	/** device id -> the answer the user just gave, so a late request is not asked twice */
	const recentApprovalRef = useRef<
		Map<
			string,
			{ at: number; isAllowed: boolean; isTrusted: boolean; hasTrustAnswer: boolean }
		>
	>(new Map());

	useEffect(() => {
		let isMounted = true;
		const checkAvailability = async (): Promise<void> => {
			const isSlotAvailable: boolean = await window.electron.ipcRenderer.invoke(
				IpcEvents.GetViewerConnectionAvailability,
			);
			if (isMounted) setIsViewerConnected(!isSlotAvailable);
			const counts = (await window.electron.ipcRenderer.invoke(
				IpcEvents.GetConnectedViewerCount,
			)) as { count?: number } | undefined;
			if (isMounted) setConnectedViewerCount(counts?.count ?? 0);
		};
		void checkAvailability();
		const availabilityInterval = setInterval(() => {
			void checkAvailability();
		}, 1500);

		return () => {
			isMounted = false;
			clearInterval(availabilityInterval);
		};
	}, []);

	useEffect(() => {
		let helloInterval: NodeJS.Timeout;
		async function stepperOpenedCallback(): Promise<void> {
			const isFirstTimeStart = await window.electron.ipcRenderer.invoke(
				IpcEvents.GetIsFirstTimeAppStart,
			);
			setIsSelectLanguageDialogOpen(isFirstTimeStart);
			if (!isFirstTimeStart) return;
			const helloWords = getShuffledArrayOfHello();
			let pos = 0;
			helloInterval = setInterval(() => {
				if (pos + 1 === helloWords.length) {
					pos = 0;
				} else {
					pos += 1;
				}
				setHelloWord(helloWords[pos]);
			}, 4000);
		}
		stepperOpenedCallback();

		return () => {
			clearInterval(helloInterval);
		};
	}, []);

	useEffect(() => {
		const wifiCheckInterval = setInterval(async () => {
			const isConnected = await window.electron.ipcRenderer.invoke(
				'check-wifi-connection',
			);
			if (!isConnected) {
				setisNoWiFiError(true);
			} else {
				setisNoWiFiError(false);
			}
		}, 1000);

		return () => {
			clearInterval(wifiCheckInterval);
		};
	}, []);

	const handleCancelAlert = async (): Promise<void> => {
		const deniedDevice = pendingConnectionDevice;
		setIsAllowDeviceAlertOpen(false);
		isApprovalAlertOpenRef.current = false;
		setPendingConnectionDevice(null);
		setIsUserAllowedConnection(false);
		// a trust request that shows up right after a deny is answered with the
		// same deny instead of opening its own dialog
		if (deniedDevice?.id) {
			recentApprovalRef.current.set(deniedDevice.id, {
				at: Date.now(),
				isAllowed: false,
				isTrusted: false,
				hasTrustAnswer: false,
			});
		}
		const deniedKey = approvalKeyOf(deniedDevice);
		if (deniedKey) {
			recentApprovalRef.current.set(deniedKey, {
				at: Date.now(),
				isAllowed: false,
				isTrusted: false,
				hasTrustAnswer: false,
			});
		}
		// a folded trust request must not stay unanswered either
		if (isTrustOptionVisible && deniedDevice) {
			await window.electron.ipcRenderer.invoke(IpcEvents.RespondToTrustRequest, {
				device: deniedDevice,
				isAllowed: false,
			});
		}
		setIsTrustOptionVisible(false);
		setIsTrustOptionChecked(false);

		// someone else may already be watching: refusing this device must not
		// tear down the session that is serving them
		if (deniedDevice?.id) {
			await window.electron.ipcRenderer.invoke(
				IpcEvents.DenyPendingViewer,
				deniedDevice.id,
			);
			if (isViewerConnected) {
				void drainQueueRef.current?.();
				return;
			}
		}

		await window.electron.ipcRenderer.invoke(
			IpcEvents.ResetWaitingForConnectionSharingSession,
		);
		await window.electron.ipcRenderer.invoke(
			IpcEvents.CreateWaitingForConnectionSharingSession,
		);
		void drainQueueRef.current?.();
	};

	const logTrust = (line: string): void => {
		window.electron.ipcRenderer.send('trust-debug-log', line);
	};

	// the preset may point to a window that has been closed meanwhile, so it is
	// re-validated and falls back to the main screen
	const resolveAutoShareSourceId = useCallback(
		async (preferredId: string | null): Promise<string | null> => {
			const isStillAvailable = async (id: string): Promise<boolean> => {
				const screenIds: string[] = await window.electron.ipcRenderer.invoke(
					IpcEvents.GetDesktopSharingSourceIds,
					{ isEntireScreenToShareChosen: true },
				);
				if (screenIds.includes(id)) return true;
				const windowIds: string[] = await window.electron.ipcRenderer.invoke(
					IpcEvents.GetDesktopSharingSourceIds,
					{ isEntireScreenToShareChosen: false },
				);
				return windowIds.includes(id);
			};
			if (preferredId) {
				if (await isStillAvailable(preferredId)) {
					return preferredId;
				}
				logTrust(
					`auto-share: preset source ${preferredId} is gone, falling back to the main screen`,
				);
			}
			const fallbackIds: string[] = await window.electron.ipcRenderer.invoke(
				IpcEvents.GetDesktopSharingSourceIds,
				{ isEntireScreenToShareChosen: true },
			);
			return fallbackIds[0] ?? null;
		},
		[],
	);

	const startSharingWithSource = useCallback(
		async (
			preferredId: string | null,
			sessionId?: string,
			deviceId?: string,
		): Promise<boolean> => {
			try {
				const sourceId = await resolveAutoShareSourceId(preferredId);
				if (!sourceId) {
					logTrust('auto-share: no capturable source available, skipped');
					return false;
				}
				await window.electron.ipcRenderer.invoke(
					IpcEvents.StartSharingOnWaitingForConnectionSharingSession,
					{ sessionId, sourceId, deviceId },
				);
				logTrust(
					`auto-share: start requested (source=${sourceId}, session=${sessionId ?? 'waiting'})`,
				);
				return true;
			} catch (error) {
				logTrust(
					`auto-share: failed to start sharing, error: ${String(error)}`,
				);
				return false;
			}
		},
		[resolveAutoShareSourceId],
	);

	const handleAutoShareStarted = useCallback((): void => {
		setPendingConnectionDevice(null);
		setIsUserAllowedConnection(false);
		setActiveStep(0);
		// no reset here: resetting rebuilds the waiting session, and creating it
		// while this viewer is still watching used to kick the viewer out with
		// "you were disconnected". The waiting session comes back by itself once
		// the viewer leaves.
	}, [setActiveStep, setIsUserAllowedConnection, setPendingConnectionDevice]);

	const handleConfirmAlert = useCallback(async () => {
		const device = pendingConnectionDevice;
		setIsAllowDeviceAlertOpen(false);
		isApprovalAlertOpenRef.current = false;
		setIsUserAllowedConnection(true);
		// remember the answer for the checkbox decision: a trust request that
		// arrives right after this click is resolved with it, no second dialog.
		// hasTrustAnswer stays false when the checkbox was never shown, so the
		// untouched default is not mistaken for consent
		const approvalRecord = {
			at: Date.now(),
			isAllowed: true,
			isTrusted: isTrustOptionVisible && isTrustOptionChecked,
			hasTrustAnswer: isTrustOptionVisible,
		};
		if (device?.id) {
			recentApprovalRef.current.set(device.id, approvalRecord);
		}
		const approvedKey = approvalKeyOf(device);
		if (approvedKey) {
			recentApprovalRef.current.set(approvedKey, approvalRecord);
		}
		setIsTrustOptionVisible(false);
		setIsTrustOptionChecked(false);
		// a folded trust request is still waiting for its answer: give it the one
		// the user just chose in the checkbox
		if (isTrustOptionVisible && device) {
			logTrust(
				`confirm: answering the folded trust request, allowed=${isTrustOptionChecked}`,
			);
			await window.electron.ipcRenderer.invoke(IpcEvents.RespondToTrustRequest, {
				device,
				isAllowed: isTrustOptionChecked,
			});
		}
		await window.electron.ipcRenderer.invoke(
			IpcEvents.SetDeviceConnectedStatus,
			{ sessionId: device?.sharingSessionID, deviceId: device?.id },
		);
		// nothing to share yet: keep the device pending and wait for a source
		const presetSourceId = autoShareSourceIdRef.current;
		if (!presetSourceId) {
			logTrust('confirm: allowed without a preset source, waiting for a pick');
			void drainQueueRef.current?.();
			return;
		}
		const isStarted = await startSharingWithSource(
			presetSourceId,
			device?.sharingSessionID,
			device?.id,
		);
		if (isStarted) handleAutoShareStarted();
		// the next waiting viewer gets its own dialog now
		void drainQueueRef.current?.();
	}, [
		handleAutoShareStarted,
		isTrustOptionChecked,
		isTrustOptionVisible,
		pendingConnectionDevice,
		setIsAllowDeviceAlertOpen,
		setIsUserAllowedConnection,
		startSharingWithSource,
	]);

	const handleAutoApproveTrustedDevice = useCallback(
		async (device: Device): Promise<void> => {
			// device was already upgraded to a direct link, so the ALLOW click is skipped
			setIsAllowDeviceAlertOpen(false);
			setPendingConnectionDevice(device);
			setIsUserAllowedConnection(true);
			setActiveStep((prevActiveStep) =>
				prevActiveStep === 0 ? 1 : prevActiveStep,
			);
			logTrust('auto-approve: key proof accepted, setting connected status');
			await window.electron.ipcRenderer.invoke(
				IpcEvents.SetDeviceConnectedStatus,
				{ sessionId: device.sharingSessionID, deviceId: device.id },
			);
			logTrust('auto-approve: status invoke returned');
			// read the source from the ref: the ipc listener that calls this may be
			// an older registration that still closes over the initial null
			const presetSourceId = autoShareSourceIdRef.current;
			logTrust(
				`auto-approve: preset source resolved as "${presetSourceId ?? 'none'}"`,
			);
			if (presetSourceId) {
				const isStarted = await startSharingWithSource(
					presetSourceId,
					device.sharingSessionID,
					device.id,
				);
				if (isStarted) {
					// only the first viewer changes the step; the others just start watching
					handleAutoShareStarted();
				}
			} else {
				logTrust('auto-approve: no preset source yet, waiting for a pick');
			}
		},
		[
			handleAutoShareStarted,
			setActiveStep,
			setIsAllowDeviceAlertOpen,
			setIsUserAllowedConnection,
			setPendingConnectionDevice,
			startSharingWithSource,
		],
	);

	const handleTrustRequestCancel = useCallback(async (): Promise<void> => {
		const device = trustRequestDevice;
		setTrustRequestDevice(null);
		if (!device) return;
		await window.electron.ipcRenderer.invoke(IpcEvents.RespondToTrustRequest, {
			device,
			isAllowed: false,
		});
	}, [trustRequestDevice]);

	const handleTrustRequestConfirm = useCallback(async (): Promise<void> => {
		const device = trustRequestDevice;
		setTrustRequestDevice(null);
		if (!device) return;
		await window.electron.ipcRenderer.invoke(IpcEvents.RespondToTrustRequest, {
			device,
			isAllowed: true,
		});
		await showMessageFromNewToaster(t('device-is-now-trusted'));
	}, [t, trustRequestDevice]);

	useEffect(() => {
		window.electron.ipcRenderer.invoke(
			IpcEvents.CreateWaitingForConnectionSharingSession,
		);

		const presentPendingDevice = async (device: Device): Promise<void> => {
			// the same physical viewer opened a second socket and shows up again
			// seconds after the user answered for it: reuse that answer instead of
			// asking twice for what looks like an identical dialog
			const repeatKey = approvalKeyOf(device);
			const repeatAnswer = repeatKey
				? recentApprovalRef.current.get(repeatKey)
				: undefined;
			if (
				repeatAnswer?.isAllowed &&
				Date.now() - repeatAnswer.at < RECONNECT_ALLOW_WINDOW_MS
			) {
				logTrust('pending: same device answered moments ago, skipping the dialog');
				await handleAutoApproveTrustedDevice(device);
				return;
			}
			const isTrusted = await window.electron.ipcRenderer.invoke(
				IpcEvents.IsDeviceTrusted,
				device,
			);
			logTrust(`pending trusted=${Boolean(isTrusted)}`);
			if (isTrusted) {
				await handleAutoApproveTrustedDevice(device);
				await drainPendingQueue();
				return;
			}
			setPendingConnectionDevice(device);
			setIsTrustOptionVisible(false);
			setIsTrustOptionChecked(false);
			isApprovalAlertOpenRef.current = true;
			setIsAllowDeviceAlertOpen(true);
			// the viewer waits on its own screen while this window may sit behind
			// the browser, so pull it to the front for the approval
			await window.electron.ipcRenderer.invoke(
				IpcEvents.BringMainWindowToFront,
			);
		};

		// one dialog per viewer: the next one only opens after the previous answer
		const drainPendingQueue = async (): Promise<void> => {
			if (isApprovalAlertOpenRef.current) return;
			const next = pendingQueueRef.current.shift();
			if (!next) return;
			await presentPendingDevice(next);
		};

		const handlePendingConnectionDevice = async (
			_: unknown,
			device: Device,
		): Promise<void> => {
			logTrust(`pending uid="${device.deviceUID}" ip="${device.deviceIP}"`);
			// the same device is reported more than once (one pending event per
			// helper session), which used to open the approval alert repeatedly
			const pendingKey = `${device.deviceUID}:${device.sharingSessionID}:${device.id}`;
			if (pendingKey === lastPendingKeyRef.current) {
				logTrust('pending: duplicate ignored');
				return;
			}
			lastPendingKeyRef.current = pendingKey;
			// a viewer that just saved its key reconnects, and the server reports it
			// as a brand new device. The user answered seconds ago, so asking again
			// for the very same machine would look like a duplicate dialog
			const reconnectKey = approvalKeyOf(device);
			const recentApproval = reconnectKey
				? recentApprovalRef.current.get(reconnectKey)
				: undefined;
			if (
				recentApproval?.isAllowed &&
				Date.now() - recentApproval.at < RECONNECT_ALLOW_WINDOW_MS
			) {
				logTrust('pending: same device reconnected right after approval, skipping');
				await handleAutoApproveTrustedDevice(device);
				return;
			}
			if (isApprovalAlertOpenRef.current) {
				// the very same device opened a new socket while its dialog is still
				// open: keep the single dialog but point it at the newest session, the
				// old one is already dead and approving it would answer nobody
				const openKey = approvalKeyOf(pendingDeviceRef.current);
				const incomingKey = approvalKeyOf(device);
				if (openKey && incomingKey && openKey === incomingKey) {
					logTrust('pending: same device reconnected, dialog moved to the new session');
					pendingDeviceRef.current = device;
					pendingQueueRef.current = pendingQueueRef.current.filter(
						(queued) => approvalKeyOf(queued) !== incomingKey,
					);
					setPendingConnectionDevice(device);
					return;
				}
				pendingQueueRef.current.push(device);
				logTrust(
					`pending: queued behind the open dialog (${pendingQueueRef.current.length} waiting)`,
				);
				return;
			}
			await presentPendingDevice(device);
		};

		const handleTrustRequest = (_: unknown, device: Device): void => {
			const openDevice = pendingDeviceRef.current;
			// the same device asking while its connection dialog is still open: fold
			// the question into that dialog as a checkbox instead of stacking a
			// second, almost identical dialog on top of it
			if (
				isApprovalAlertOpenRef.current &&
				openDevice?.id &&
				device?.id &&
				openDevice.id === device.id
			) {
				logTrust('trust: folded into the open connection dialog');
				setIsTrustOptionVisible(true);
				return;
			}
			// the dialog was answered a moment ago and the checkbox was actually on
			// screen: reuse that answer instead of asking the very same thing again.
			// Without a checkbox answer there is nothing to reuse, so the request
			// falls through to its own dialog instead of being granted silently
			const trustKey = approvalKeyOf(device);
			const recent = trustKey
				? recentApprovalRef.current.get(trustKey)
				: undefined;
			if (
				recent &&
				recent.hasTrustAnswer &&
				Date.now() - recent.at < TRUST_FOLD_WINDOW_MS
			) {
				const isAllowed = recent.isAllowed && recent.isTrusted;
				logTrust(`trust: answered from the earlier approval, allowed=${isAllowed}`);
				void (async (): Promise<void> => {
					await window.electron.ipcRenderer.invoke(
						IpcEvents.RespondToTrustRequest,
						{ device, isAllowed },
					);
					if (isAllowed) {
						await showMessageFromNewToaster(t('device-is-now-trusted'));
					}
				})();
				return;
			}
			setTrustRequestDevice(device);
		};

		drainQueueRef.current = drainPendingQueue;

		window.electron.ipcRenderer.on(
			IpcEvents.SetPendingConnectionDevice,
			handlePendingConnectionDevice,
		);

		window.electron.ipcRenderer.on(
			IpcEvents.TrustRequestReceived,
			handleTrustRequest,
		);

		return () => {
			window.electron.ipcRenderer.removeListener(
				IpcEvents.SetPendingConnectionDevice,
				handlePendingConnectionDevice,
			);
			window.electron.ipcRenderer.removeListener(
				IpcEvents.TrustRequestReceived,
				handleTrustRequest,
			);
		};
	}, [
		handleAutoApproveTrustedDevice,
		setIsAllowDeviceAlertOpen,
		setPendingConnectionDevice,
		t,
	]);

	const handleUserClickedDeviceDisconnectButton =
		useCallback(async (): Promise<void> => {
			handleReset();

			await showMessageFromNewToaster(
				t(
					'device-is-successfully-disconnected-by-you-you-can-connect-a-new-device',
				),
			);
		}, [handleReset, t]);

	const handleSourcePicked = useCallback(
		async (sourceId: string, kind: AutoShareSourceKind): Promise<void> => {
			setAutoShareSourceId(sourceId);
			autoShareSourceIdRef.current = sourceId;
			setAutoShareSourceKind(kind);
			logTrust(`auto-share: preset source ${sourceId} chosen (${kind})`);
			// a device may already be waiting because no source was set yet
			if (isUserAllowedConnection && pendingConnectionDevice) {
				const isStarted = await startSharingWithSource(
					sourceId,
					pendingConnectionDevice.sharingSessionID,
				);
				if (isStarted) handleAutoShareStarted();
				return;
			}
			// an untrusted device is waiting and the approval was closed earlier:
			// picking a source is the natural moment to ask again, otherwise the
			// click looks like it did nothing
			if (!isUserAllowedConnection && pendingConnectionDevice) {
				logTrust(
					'auto-share: source picked while a device waits, reopening approval',
				);
				setIsAllowDeviceAlertOpen(true);
			}
		},
		[
			handleAutoShareStarted,
			isUserAllowedConnection,
			pendingConnectionDevice,
			startSharingWithSource,
		],
	);

	return (
		<>
			<>
				<div
					style={{
						display: 'flex',
						justifyContent: 'center',
						alignItems: 'flex-start',
						flexWrap: 'wrap',
						gap: '24px 48px',
						width: '100%',
						marginTop: '4px',
					}}
				>
					<div
						className={classes.stepContent}
						style={{ flex: '0 1 auto', maxWidth: '400px' }}
					>
								<AutoShareSourcePicker
									sourceId={autoShareSourceId}
									sourceKind={autoShareSourceKind}
									isViewerConnected={isViewerConnected}
									onPick={(sourceId: string, kind: AutoShareSourceKind) => {
										void handleSourcePicked(sourceId, kind);
									}}
									onClear={() => {
										setAutoShareSourceId(null);
										autoShareSourceIdRef.current = null;
										logTrust('auto-share: preset source cleared');
										// clearing while viewers watch has to stop the stream too,
										// otherwise the picture keeps playing from a source the
										// user just removed; main only acts when someone is watching
										void window.electron.ipcRenderer.invoke(
											IpcEvents.StopActiveSharing,
										);
									}}
								/>
							</div>
							<FlowIndicator
								hasSource={autoShareSourceId !== null}
								hasViewer={connectedViewerCount > 0 || isUserAllowedConnection}
							/>
							<div
								className={classes.stepContent}
								style={{ flex: '0 1 auto', maxWidth: '460px' }}
							>
								<H5 style={{ marginBottom: '8px' }}>
									{t('waiting-viewer-title')}
								</H5>
								<div id="waiting-for-viewer-container" style={{ width: '100%' }}>
									<ScanQRStep />
								</div>
								{isUserAllowedConnection && pendingConnectionDevice ? (
									<Row center="xs" style={{ marginTop: '10px' }}>
										<DeviceConnectedInfoButton
											device={pendingConnectionDevice}
											onDisconnect={handleUserClickedDeviceDisconnectButton}
										/>
									</Row>
								) : null}
								{isViewerConnected && !pendingConnectionDevice ? (
									<Row center="xs" style={{ marginTop: '10px' }}>
										<Button
											small
											outlined
											icon="disable"
											intent="danger"
											onClick={() => {
												void (async (): Promise<void> => {
													await window.electron.ipcRenderer.invoke(
														IpcEvents.DisconnectAllDevices,
													);
													handleReset();
												})();
											}}
										>
											{t('disconnect')}
										</Button>
									</Row>
								) : null}
							</div>
				</div>
				<AllowConnectionForDeviceAlert
					device={pendingConnectionDevice}
					isOpen={isAllowDeviceAlertOpen}
					onCancel={handleCancelAlert}
					onConfirm={handleConfirmAlert}
					trustOption={
						isTrustOptionVisible
							? {
									isChecked: isTrustOptionChecked,
									onChange: setIsTrustOptionChecked,
								}
							: undefined
					}
				/>
				<AllowTrustForDeviceAlert
					device={trustRequestDevice}
					isOpen={trustRequestDevice !== null}
					onCancel={handleTrustRequestCancel}
					onConfirm={handleTrustRequestConfirm}
				/>
			</>
			<Dialog isOpen={isNoWiFiError} autoFocus usePortal>
				<Grid>
					<div style={{ padding: '10px' }}>
						<Row center="xs" style={{ marginTop: '10px' }}>
							<Icon icon="offline" size={50} color="#8A9BA8" />
						</Row>
						<Row center="xs" style={{ marginTop: '10px' }}>
							<H3>{t('no-wifi-and-lan-connection')}</H3>
						</Row>
						<Row center="xs">
							<H5>{t('deskscreen-works-only-with-wifi-and-lan-networks')}</H5>
						</Row>
						<Row center="xs">
							<Spinner size={50} />
						</Row>
						<Row center="xs" style={{ marginTop: '10px' }}>
							<H4>{t('waiting-for-connection')}</H4>
						</Row>
					</div>
				</Grid>
			</Dialog>
			<Dialog isOpen={isSelectLanguageDialogOpen} autoFocus usePortal>
				<Grid>
					<div style={{ padding: '10px' }}>
						<Row center="xs" style={{ marginTop: '10px' }}>
							<H1>{helloWord}</H1>
						</Row>
						<Row>
							<Col xs>
								<Row center="xs" style={{ marginTop: '20px' }}>
									<Icon icon="translate" size={50} color="#8A9BA8" />
								</Row>
								<Row center="xs" style={{ marginTop: '20px' }}>
									<H5>{t('language')}</H5>
								</Row>
								<Row center="xs" style={{ marginTop: '10px' }}>
									<LanguageSelector />
								</Row>
							</Col>
							{/*<Col xs>*/}
							{/*  <Row center="xs" style={{ marginTop: '20px' }}>*/}
							{/*    <Icon icon="style" size={50} color="#8A9BA8" />*/}
							{/*  </Row>*/}
							{/*  <Row center="xs" style={{ marginTop: '20px' }}>*/}
							{/*    <H5>{t('color-theme')}</H5>*/}
							{/*  </Row>*/}
							{/*  <Row center="xs" style={{ marginTop: '10px' }}>*/}
							{/*    <ToggleThemeBtnGroup />*/}
							{/*  </Row>*/}
							{/*</Col>*/}
						</Row>
						<Row center="xs" style={{ marginTop: '20px' }}>
							<Button
								minimal
								rightIcon="chevron-right"
								onClick={() => {
									setIsSelectLanguageDialogOpen(false);
									window.electron.ipcRenderer.invoke(
										IpcEvents.SetAppStartedOnce,
									);
								}}
								style={{ borderRadius: '50px' }}
							>
								{t('continue')}
							</Button>
						</Row>
					</div>
				</Grid>
			</Dialog>
		</>
	);
};

export default DeskScreenStepper;
