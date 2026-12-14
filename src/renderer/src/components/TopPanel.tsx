import React from 'react';
import { Button, H3, Icon, Position, Tooltip } from '@blueprintjs/core';
import { createStyles, makeStyles } from '@material-ui/core/styles';
import { Col, Row } from 'react-flexbox-grid';
import SettingsOverlay from './SettingsOverlay/SettingsOverlay';
import ConnectedDevicesListDrawer from './ConnectedDevicesListDrawer';
import { useTranslation } from 'react-i18next';
import { IpcEvents } from '../../../common/IpcEvents.enum';

const useStyles = makeStyles(() =>
	createStyles({
		topPanelRoot: {
			display: 'flex',
			flexDirection: 'column',
			alignItems: 'center',
			paddingTop: '15px',
			marginBottom: '20px',
			position: 'relative',
			gap: '12px',
		},
		logoWithAppName: { margin: '0 auto' },
		appNameHeader: {
			margin: '0 auto',
			paddingTop: '5px',
			fontFamily: 'Lexend Peta',
			fontSize: '20px',
			color: '#e2791b',
			cursor: 'default !important',
		},
		topPanelControlButtonsRoot: {
			display: 'flex',
			alignItems: 'center',
			gap: '12px',
		},
		topPanelControlsWrapper: {
			position: 'absolute',
			right: '15px',
			top: '15px',
			display: 'flex',
			flexDirection: 'column',
			alignItems: 'flex-end',
			gap: '6px',
		},
		topPanelControlButton: {
			width: '40px',
			height: '40px',
			borderRadius: '50px',
			cursor: 'default !important',
		},
		topPanelControlButtonMargin: {
			cursor: 'default !important',
			position: 'relative',
		},
		updateBadge: {
			borderRadius: '12px',
			cursor: 'pointer',
			boxShadow: 'none',
		},
		topPanelIconOfControlButton: {
			cursor: 'default !important',
		},
		connectedDevicesBadge: {
			position: 'absolute',
			top: '-4px',
			right: '-4px',
			backgroundColor: '#ff3b30',
			color: '#ffffff',
			borderRadius: '10px',
			minWidth: '20px',
			height: '20px',
			display: 'flex',
			alignItems: 'center',
			justifyContent: 'center',
			fontSize: '12px',
			fontWeight: 600,
			padding: '0 6px',
			boxShadow: '0 2px 4px rgba(0, 0, 0, 0.2)',
			zIndex: 10,
			lineHeight: '1',
		},
		viewerCountLine: {
			display: 'flex',
			alignItems: 'center',
			justifyContent: 'center',
			gap: '6px',
			marginTop: '6px',
			fontSize: '12px',
			color: '#5c7080',
		},
		viewerCountValue: {
			fontWeight: 700,
			color: '#2f6f4f',
		},
		viewerCountValueFull: {
			fontWeight: 700,
			color: '#c23030',
		},
	}),
);

interface Props {
	handleReset: () => void;
	/** a pending viewer is asking for approval, which must be answered first */
	isApprovalPending?: boolean;
}

export default function TopPanel({
	handleReset,
	isApprovalPending = false,
}: Props): React.ReactElement {
	const { t } = useTranslation();
	const classes = useStyles();

	const [isSettingsOpen, setIsSettingsOpen] = React.useState(false);
	const [isConnectedDevicesDrawerOpen, setIsConnectedDevicesDrawerOpen] =
		React.useState(false);
	const [connectedDevicesCount, setConnectedDevicesCount] = React.useState(0);
	const [maxViewers, setMaxViewers] = React.useState(3);
	const [isViewerLimitFull, setIsViewerLimitFull] = React.useState(false);
	const [totalKbps, setTotalKbps] = React.useState(0);

	// the drawer and the settings page are portalled before the alert, so the
	// approval dialog would be painted underneath them; closing them keeps the
	// question in front of the user instead of stacking z-indexes
	React.useEffect(() => {
		if (!isApprovalPending) return;
		setIsSettingsOpen(false);
		setIsConnectedDevicesDrawerOpen(false);
	}, [isApprovalPending]);

	const handleSettingsOpen = React.useCallback(() => {
		setIsSettingsOpen(true);
	}, []);

	const handleSettingsClose = React.useCallback(() => {
		setIsSettingsOpen(false);
	}, []);

	const handleToggleConnectedDevicesListDrawer = React.useCallback(() => {
		setIsConnectedDevicesDrawerOpen(!isConnectedDevicesDrawerOpen);
	}, [isConnectedDevicesDrawerOpen]);

	React.useEffect(() => {
		const fetchConnectedDevicesCount = async (): Promise<void> => {
			try {
				const summary = await window.electron.ipcRenderer.invoke(
					IpcEvents.GetConnectedViewerCount,
				);
				const stats = await window.electron.ipcRenderer.invoke(
					IpcEvents.GetViewerStreamStats,
				);
				if (Array.isArray(stats)) {
					setTotalKbps(
						stats.reduce(
							(sum: number, stat: { kbps?: number }) =>
								sum + (stat.kbps && stat.kbps > 0 ? stat.kbps : 0),
							0,
						),
					);
				}
				if (summary && typeof summary.count === 'number') {
					setConnectedDevicesCount(summary.count);
					setMaxViewers(summary.max ?? 3);
					setIsViewerLimitFull(Boolean(summary.isFull));
					return;
				}
				// older main process without the summary shape
				const devices = await window.electron.ipcRenderer.invoke(
					IpcEvents.GetConnectedDevices,
				);
				if (Array.isArray(devices)) {
					setConnectedDevicesCount(devices.length);
				}
			} catch (e) {
				console.error(e);
			}
		};

		fetchConnectedDevicesCount();

		const connectedDevicesInterval = setInterval(
			fetchConnectedDevicesCount,
			2000,
		);

		return () => {
			clearInterval(connectedDevicesInterval);
		};
	}, []);

	const renderConnectedDevicesListButton = (
		<div className={classes.topPanelControlButtonMargin}>
			<Tooltip content={t('connected-devices')} position={Position.BOTTOM}>
				<Button
					id="top-panel-connected-devices-list-button"
					intent="primary"
					className={classes.topPanelControlButton}
					onClick={handleToggleConnectedDevicesListDrawer}
				>
					<Icon
						className={classes.topPanelIconOfControlButton}
						icon="th-list"
						size={20}
					/>
				</Button>
			</Tooltip>
			{connectedDevicesCount > 0 && (
				<span className={classes.connectedDevicesBadge}>
					{connectedDevicesCount}
				</span>
			)}
		</div>
	);

	// the old red lifesaver "fix / reset" button used to tear down the session by
	// hand; disconnecting is handled by the devices drawer and stopping a share by
	// the source picker now, so the button only ever confused people

	const renderSettingsButton = (
		<div className={classes.topPanelControlButtonMargin}>
			<Tooltip content={t('settings')} position={Position.BOTTOM}>
				<Button
					id="top-panel-settings-button"
					onClick={handleSettingsOpen}
					className={classes.topPanelControlButton}
				>
					<Icon
						className={classes.topPanelIconOfControlButton}
						icon="cog"
						size={22}
					/>
				</Button>
			</Tooltip>
		</div>
	);

	const renderLogoWithAppName = (
		<div
			id="logo-with-popover-visit-website"
			className={classes.logoWithAppName}
		>
			<H3 style={{ textAlign: 'center' }}>DeskScreen Provider</H3>
			<div className={classes.viewerCountLine}>
				<Icon icon="eye-open" size={12} />
				<span>{t('viewers-online')}</span>
				<span
					className={
						isViewerLimitFull
							? classes.viewerCountValueFull
							: classes.viewerCountValue
					}
				>
					{connectedDevicesCount}/{maxViewers}
				</span>
				{connectedDevicesCount > 0 && totalKbps > 0 ? (
					<span style={{ color: '#5c7080' }}>
						{'· '}
						{totalKbps >= 1000
							? `${(totalKbps / 1000).toFixed(1)} Mbps`
							: `${totalKbps} kbps`}
					</span>
				) : null}
			</div>
		</div>
	);

	return (
		<>
			<div className={classes.topPanelRoot}>
				<Row middle="xs" center="xs" style={{ width: '100%' }}>
					<Col>{renderLogoWithAppName}</Col>
				</Row>
				<div className={classes.topPanelControlsWrapper}>
					<div className={classes.topPanelControlButtonsRoot}>
						{renderConnectedDevicesListButton}
						{renderSettingsButton}
					</div>
				</div>
			</div>
			{isSettingsOpen ? (
				<SettingsOverlay
					isSettingsOpen={isSettingsOpen}
					handleClose={handleSettingsClose}
				/>
			) : (
				<></>
			)}
			{isConnectedDevicesDrawerOpen ? (
				<ConnectedDevicesListDrawer
					isOpen={isConnectedDevicesDrawerOpen}
					handleToggle={handleToggleConnectedDevicesListDrawer}
					handleReset={handleReset}
				/>
			) : (
				<></>
			)}
		</>
	);
}
