import { useEffect, useState, useCallback } from 'react';
import {
	Button,
	Text,
	Position,
	Drawer,
	Card,
	Alert,
	H4,
	DrawerSize,
} from '@blueprintjs/core';
import { Row, Col } from 'react-flexbox-grid';
import { createStyles, makeStyles } from '@material-ui/core/styles';
import CloseOverlayButton from './CloseOverlayButton';
import DeviceInfoCallout from './DeviceInfoCallout';
import SharingSourcePreviewCard from './SharingSourcePreviewCard';
import { Device } from '../../../common/Device';
import { IpcEvents } from '../../../common/IpcEvents.enum';
import type { ViewerStreamStats } from '../../../common/ViewerStreamStats';
import isProduction from '../../../common/isProduction';
import { useTranslation } from 'react-i18next';

type DeviceWithDesktopCapturerSourceId = Device & {
	desktopCapturerSourceId: string;
};

interface ConnectedDevicesListDrawerProps {
	isOpen: boolean;
	handleToggle: () => void;
	handleReset: () => void;
}

const useStyles = makeStyles(() =>
	createStyles({
		// the header (title + disconnect-all + close) must stay put: only the
		// device cards scroll. Blueprint v6 renders the children straight into
		// .bp6-drawer (no .bp6-drawer-body without a title), so the drawer itself
		// becomes the flex column and only the list row gets overflow
		drawerRoot: {
			display: 'flex',
			flexDirection: 'column',
			overflow: 'hidden',
		},
		drawerInnerTopPanel: {
			padding: '20px 10px 0px 30px',
			flex: '0 0 auto',
		},
		connectedDevicesRoot: {
			padding: '10px 20px',
			flex: '1 1 auto',
			minHeight: 0,
			overflowY: 'auto',
			overflowX: 'hidden',
		},
		topHeader: {
			marginRight: '20px',
			fontSize: '20px',
			fontWeight: 900,
		},
		zoomFullWidth: {
			width: '100%',
		},
	}),
);

export default function ConnectedDevicesListDrawer(
	props: ConnectedDevicesListDrawerProps,
) {
	const classes = useStyles();
	const { t } = useTranslation();

	const [isAlertDisconectAllOpen, setIsAlertDisconectAllOpen] = useState(false);
	const [connectedDevices, setConnectedDevices] = useState<
		DeviceWithDesktopCapturerSourceId[]
	>([]);
	const [devicesDisplayed, setDevicesDisplayed] = useState(new Map());
	const [streamStats, setStreamStats] = useState<
		Record<string, ViewerStreamStats>
	>({});

	useEffect(() => {
		function getConnectedDevicesCallback() {
			window.electron.ipcRenderer
				.invoke(IpcEvents.GetConnectedDevices)
				.then(async (devices: Device[]) => {
					const devicesWithSourceIds: DeviceWithDesktopCapturerSourceId[] = [];

					for await (const device of devices) {
						const sharingSourceId = await window.electron.ipcRenderer.invoke(
							IpcEvents.GetDesktopCapturerSourceIdBySharingSessionId,
							device.sharingSessionID,
						);
						devicesWithSourceIds.push({
							...device,
							desktopCapturerSourceId: sharingSourceId,
						});
					}
					setConnectedDevices(devicesWithSourceIds);

					const map = new Map();
					devicesWithSourceIds.forEach((el) => {
						map.set(el.id, true);
					});
					setDevicesDisplayed(map);
				})

				.catch((e) => console.error(e));
		}

		function getViewerStreamStatsCallback() {
			window.electron.ipcRenderer
				.invoke(IpcEvents.GetViewerStreamStats)
				.then((stats: ViewerStreamStats[]) => {
					if (!Array.isArray(stats)) return;
					const next: Record<string, ViewerStreamStats> = {};
					stats.forEach((stat) => {
						next[stat.deviceId] = stat;
					});
					setStreamStats(next);
				})
				.catch((e) => console.error(e));
		}

		getConnectedDevicesCallback();
		getViewerStreamStatsCallback();

		const connectedDevicesInterval = setInterval(
			getConnectedDevicesCallback,
			4000,
		);
		const streamStatsInterval = setInterval(getViewerStreamStatsCallback, 2000);

		return () => {
			clearInterval(connectedDevicesInterval);
			clearInterval(streamStatsInterval);
		};
	}, []);

	const formatKbps = useCallback((kbps: number): string => {
		if (!Number.isFinite(kbps) || kbps < 0) return '-';
		if (kbps >= 1000) return `${(kbps / 1000).toFixed(1)} Mbps`;
		return `${kbps} kbps`;
	}, []);

	const handleDisconnectOneDevice = useCallback(
		async (id: string) => {
			const device = connectedDevices.find((d: Device) => d.id === id);
			if (!device) return;
			// drop this viewer only: the other viewers keep the same screen
			await window.electron.ipcRenderer.invoke(
				IpcEvents.DisconnectViewerByDeviceId,
				device.id,
			);
			setConnectedDevices(connectedDevices.filter((d: Device) => d.id !== id));
		},
		[connectedDevices, setConnectedDevices],
	);

	const handleDisconnectAll = useCallback(() => {
		// one main-process call does the whole job: every viewer is told, every
		// link is dropped, the sessions are destroyed and the slots are freed.
		// going per session left the other viewers of that session watching.
		window.electron.ipcRenderer.invoke(IpcEvents.DisconnectAllDevices);
	}, []);

	const hideOneDeviceInDevicesDisplayed = useCallback(
		(id) => {
			const newDevicesDisplayed = new Map(devicesDisplayed);
			newDevicesDisplayed.set(id, false);
			setDevicesDisplayed(newDevicesDisplayed);
			newDevicesDisplayed.delete(id);
			setDevicesDisplayed(newDevicesDisplayed);
			setConnectedDevices(
				connectedDevices.filter((device) => device.id !== id),
			);
		},
		[
			connectedDevices,
			setConnectedDevices,
			devicesDisplayed,
			setDevicesDisplayed,
		],
	);

	const hideAllDevicesInDevicesDisplayed = useCallback(() => {
		const newDevicesDisplayed = new Map(devicesDisplayed);
		[...newDevicesDisplayed.keys()].forEach((key) => {
			newDevicesDisplayed.set(key, false);
		});
		setDevicesDisplayed(newDevicesDisplayed);
	}, [devicesDisplayed, setDevicesDisplayed]);

	const handleDisconnectAndHideOneDevice = useCallback(
		(id) => {
			hideOneDeviceInDevicesDisplayed(id);
			handleDisconnectOneDevice(id);
		},
		[handleDisconnectOneDevice, hideOneDeviceInDevicesDisplayed],
	);

	const handleDisconnectAndHideAllDevices = useCallback(() => {
		hideAllDevicesInDevicesDisplayed();
		setTimeout(
			() => {
				handleDisconnectAll();
				props.handleToggle();
				props.handleReset();
			},
			isProduction() ? 1000 : 0,
		);
	}, [handleDisconnectAll, hideAllDevicesInDevicesDisplayed, props]);

	const disconnectAllCancelButtonText = t('no-cancel');
	const disconnectAllConfirmButtonText = t('yes-disconnect-all');

	return (
		<>
			<Drawer
				className={classes.drawerRoot}
				position={Position.BOTTOM}
				size={DrawerSize.LARGE}
				isOpen={props.isOpen}
				onClose={props.handleToggle}
				transitionDuration={0}
			>
				<Row between="xs" middle="xs" className={classes.drawerInnerTopPanel}>
					<Col xs={11}>
						<Row middle="xs">
							<div className={classes.topHeader}>
								<Text className="bp3-text-muted">{t('connected-devices')}</Text>
							</div>
							<Button
								intent="danger"
								disabled={connectedDevices.length === 0}
								onClick={() => {
									setIsAlertDisconectAllOpen(true);
								}}
								icon="disable"
								style={{
									borderRadius: '100px',
								}}
							>
								{t('disconnect-all-devices')}
							</Button>
						</Row>
					</Col>
					<Col xs={1}>
						<CloseOverlayButton onClick={props.handleToggle} isDefaultStyles />
					</Col>
				</Row>
				<Row className={classes.connectedDevicesRoot}>
					<Col xs={12}>
						<div className={classes.zoomFullWidth}>
							{connectedDevices.map((device) => {
								return (
									<div key={device.id}>
										<Card className="connected-device-card">
											<Row middle="xs">
												<Col xs={6}>
													<DeviceInfoCallout
														deviceType={device.deviceType}
														deviceOS={device.deviceOS}
														deviceIP={device.deviceIP}
														deviceBrowser={device.deviceBrowser}
														deviceRoomId={device.deviceRoomId}
														deviceUID={device.deviceUID}
													/>
													{(() => {
														const stat = streamStats[device.id];
														return (
															<div
																style={{
																	marginTop: '8px',
																	padding: '6px 10px',
																	borderRadius: '6px',
																	background: '#f6f7f9',
																	fontSize: '12px',
																	color: '#5c7080',
																	lineHeight: '1.6',
																}}
															>
																<div>
																	<span style={{ fontWeight: 700, color: '#2f6f4f' }}>
																		{stat
																			? formatKbps(stat.kbps)
																			: t('stream-rate-waiting')}
																	</span>
																	{stat ? ` · ${stat.fps} fps` : ''}
																</div>
																{stat ? (
																	<div>
																		{`${stat.width}×${stat.height}`}
																		{stat.qualityLimit &&
																		stat.qualityLimit !== 'none'
																			? ` · ${stat.qualityLimit}`
																			: ''}
																	</div>
																) : null}
															</div>
														);
													})()}
												</Col>
												<Col xs={6}>
													<SharingSourcePreviewCard
														sharingSourceID={device.desktopCapturerSourceId}
													/>
												</Col>
											</Row>
											<Row center="xs">
												<Button
													id={`disconnect-device-${device.deviceIP}`}
													intent="danger"
													onClick={(): void => {
														handleDisconnectAndHideOneDevice(device.id);
													}}
													icon="disable"
													style={{
														borderRadius: '100px',
													}}
												>
													{t('disconnect')}
												</Button>
											</Row>
										</Card>
									</div>
								);
							})}
						</div>
					</Col>
				</Row>
			</Drawer>
			<Alert
				isOpen={isAlertDisconectAllOpen}
				onClose={() => {
					setIsAlertDisconectAllOpen(false);
				}}
				icon="warning-sign"
				cancelButtonText={disconnectAllCancelButtonText}
				confirmButtonText={disconnectAllConfirmButtonText}
				intent="danger"
				canEscapeKeyCancel
				canOutsideClickCancel
				onCancel={() => {
					setIsAlertDisconectAllOpen(false);
				}}
				onConfirm={handleDisconnectAndHideAllDevices}
				transitionDuration={0}
			>
				<H4>
					{t(
						'are-you-sure-you-want-to-disconnect-all-connected-viewing-devices',
					)}
				</H4>
				<Text>{t('this-step-can-not-be-undone')}</Text>
				<Text>{t('you-will-have-to-connect-all-devices-manually-again')}</Text>
			</Alert>
		</>
	);
}
