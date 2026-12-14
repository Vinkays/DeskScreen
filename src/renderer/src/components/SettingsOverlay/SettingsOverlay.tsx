import {
	Button,
	Card,
	Classes,
	H3,
	HTMLSelect,
	Icon,
	Overlay2,
	Tab,
	Tabs,
	TabsExpander,
	Text,
} from '@blueprintjs/core';
import { createStyles, makeStyles } from '@material-ui/core/styles';
import React, { useCallback, useEffect, useState } from 'react';
import { Col, Row } from 'react-flexbox-grid';
import { useTranslation } from 'react-i18next';
import { IpcEvents } from '../../../../common/IpcEvents.enum';
import type { TrustedDeviceRecord } from '../../../../common/TrustedDevice';
import { LIGHT_UI_BACKGROUND } from '../../containers/SettingsProvider';
import CloseOverlayButton from '../CloseOverlayButton';
import LanguageSelector from '../LanguageSelector';
import SettingRowLabelAndInput from './SettingRowLabelAndInput';
import './settings-overlay.css';

interface SettingsOverlayProps {
	isSettingsOpen: boolean;
	handleClose: () => void;
}

type SettingsOverlayClassKey =
	| 'checkboxSettings'
	| 'overlayInnerRoot'
	| 'overlayInsideFade'
	| 'absoluteCloseButton'
	| 'tabNavigationRowButton'
	| 'iconInTablLeftButton';

type SettingsOverlayClassMap = Record<SettingsOverlayClassKey, string>;

const useStyles = makeStyles(() =>
	createStyles({
		checkboxSettings: { margin: '0' },
		overlayInnerRoot: { width: '90%' },
		overlayInsideFade: {
			height: '90vh',
			backgroundColor: LIGHT_UI_BACKGROUND,
		},
		absoluteCloseButton: { position: 'absolute', left: 'calc(100% - 65px)' },
		tabNavigationRowButton: {
			fontWeight: 700,
			padding: '6px 10px',
			borderRadius: '100px',
		},
		iconInTablLeftButton: { marginRight: '5px' },
	}),
);

const MAX_VIEWER_OPTIONS = [1, 2, 3, 4, 5, 6];

/**
 * Declared at module level on purpose: a component defined inside the overlay
 * gets a new identity on every parent render, so React unmounted and remounted
 * the whole panel - its effects fired again, set state, rendered again... which
 * is what made the settings window flicker and drop a freshly picked number
 */
function GeneralSettingsPanel(props: {
	clientViewerPort: string;
	currentVersion: string;
}): React.ReactElement {
	const { clientViewerPort, currentVersion } = props;
	const { t } = useTranslation();

	const [trustedDevices, setTrustedDevices] = useState<TrustedDeviceRecord[]>(
		[],
	);
	const [isFailureCountersReset, setIsFailureCountersReset] =
		useState<boolean>(false);
	const [maxViewers, setMaxViewers] = useState(3);
	const [watchingNow, setWatchingNow] = useState(0);

	useEffect(() => {
		const loadViewerLimit = async (): Promise<void> => {
			const stored = await window.electron.ipcRenderer.invoke(
				IpcEvents.GetMaxConnectedViewers,
			);
			if (stored && typeof stored.value === 'number') {
				setMaxViewers(stored.value);
				setWatchingNow(stored.count ?? 0);
			}
		};
		void loadViewerLimit();
	}, []);

	const handleMaxViewersChange = useCallback(async (value: number) => {
		setMaxViewers(value);
		const applied = await window.electron.ipcRenderer.invoke(
			IpcEvents.SetMaxConnectedViewers,
			value,
		);
		if (typeof applied === 'number') setMaxViewers(applied);
	}, []);

	const loadTrustedDevices = useCallback(async (): Promise<void> => {
		const devices = await window.electron.ipcRenderer.invoke(
			IpcEvents.GetTrustedDevices,
		);
		setTrustedDevices(Array.isArray(devices) ? devices : []);
	}, []);

	const handleForgetTrustedDevice = useCallback(
		async (keyHash: string): Promise<void> => {
			const devices = await window.electron.ipcRenderer.invoke(
				IpcEvents.UntrustDevice,
				keyHash,
			);
			setTrustedDevices(Array.isArray(devices) ? devices : []);
		},
		[],
	);

	// clears both the per address and the global direct link failure counters
	const handleResetFailureCounters = useCallback(async (): Promise<void> => {
		await window.electron.ipcRenderer.invoke(IpcEvents.ResetTrustAttempts);
		setIsFailureCountersReset(true);
		window.setTimeout(() => setIsFailureCountersReset(false), 2500);
	}, []);

	useEffect(() => {
		void loadTrustedDevices();
	}, [loadTrustedDevices]);

	return (
		<div style={{ width: '100%' }}>
			<Row middle="xs">
				<H3 className="bp3-text-muted">{t('general-settings')}</H3>
			</Row>

			<div style={{ marginTop: '20px' }}>
				<SettingRowLabelAndInput
					icon="translate"
					label={t('language')}
					input={<LanguageSelector />}
				/>
			</div>

			<div style={{ marginTop: '20px' }}>
				<SettingRowLabelAndInput
					icon="people"
					label={t('max-connected-viewers')}
					input={
						<HTMLSelect
							// blueprint matches options by string, a numeric value made the
							// select silently fall back and look like a dead entry
							value={String(maxViewers)}
							onChange={(event) => {
								void handleMaxViewersChange(
									parseInt(event.currentTarget.value, 10),
								);
							}}
							options={MAX_VIEWER_OPTIONS.map((value) => ({
								label: String(value),
								value: String(value),
							}))}
						/>
					}
				/>
				<Text className="bp3-text-muted" style={{ fontSize: '12px' }}>
					{t('max-connected-viewers-hint')}
				</Text>
				{watchingNow > 0 ? (
					<Text className="bp3-text-muted" style={{ fontSize: '12px' }}>
						{t('viewers-currently-watching')}: {watchingNow}
					</Text>
				) : null}
			</div>

			<div style={{ marginTop: '22px' }}>
				<Row middle="xs">
					<H3 className="bp3-text-muted">{t('available-trusted-devices')}</H3>
				</Row>
				<Text className="bp3-text-muted">
					{t('trusted-devices-settings-hint')}
				</Text>
				<div style={{ marginTop: '12px' }}>
					{trustedDevices.length === 0 ? (
						<Text className="bp3-text-muted">
							{t('no-trusted-devices-yet')}
						</Text>
					) : (
						trustedDevices.map((device) => (
							<Card
								key={device.keyHash}
								style={{ marginBottom: '8px', padding: '10px 12px' }}
							>
								<Row between="xs" middle="xs">
									<Col xs={8}>
										<Text style={{ fontWeight: 600 }}>
											{`${device.deviceType || t('device-type')} · ${
												device.deviceOS || '-'
											}`}
										</Text>
										<Text
											className="bp3-text-muted"
											style={{ fontSize: '12px' }}
										>
											{`${device.deviceBrowser || '-'} · ${
												device.deviceIP || '-'
											} · ${new Date(
												device.lastConnectedAt,
											).toLocaleString()}`}
										</Text>
									</Col>
									<Col xs={4} style={{ textAlign: 'right' }}>
										<Button
											minimal
											intent="danger"
											icon="trash"
											onClick={() => {
												void handleForgetTrustedDevice(device.keyHash);
											}}
										>
											{t('forget-this-device')}
										</Button>
									</Col>
								</Row>
							</Card>
						))
					)}
				</div>
			</div>

			<div style={{ marginTop: '20px' }}>
				<Row middle="xs">
					<H3 className="bp3-text-muted">{t('direct-link-failures')}</H3>
				</Row>
				<Text className="bp3-text-muted">
					{t('direct-link-failures-hint')}
				</Text>
				<div style={{ marginTop: '10px' }}>
					<Button
						icon="reset"
						intent="warning"
						onClick={handleResetFailureCounters}
					>
						{t('reset-failure-counters')}
					</Button>
					{isFailureCountersReset ? (
						<Text
							className="bp3-text-muted"
							style={{ marginLeft: '10px', fontSize: '12px' }}
						>
							{t('failure-counters-reset')}
						</Text>
					) : null}
				</div>
			</div>

			<div
				className="settings-about-block"
				style={{
					marginTop: '20px',
					display: 'flex',
					flexDirection: 'column',
					alignItems: 'center',
					textAlign: 'center',
				}}
			>
				<img
					src={`http://127.0.0.1:${clientViewerPort}/logo512.png`}
					alt="logo"
				/>
				<H3 style={{ margin: '6px 0 2px' }}>{t('about-deskscreen')}</H3>
				<Text className="bp3-text-muted" style={{ fontSize: '12px' }}>
					{`${t('version')} ${currentVersion}`}
				</Text>
				<Text className="bp3-text-muted" style={{ fontSize: '12px' }}>
					{`${t('copyright')} © ${new Date().getFullYear()} DeskScreen`}
				</Text>
			</div>
		</div>
	);
}

export default function SettingsOverlay(
	props: SettingsOverlayProps,
): React.ReactElement {
	const [clientViewerPort, setClientViewerPort] = useState('80'); // Default port, can be changed later

	const { handleClose, isSettingsOpen } = props;
	const [currentVersion, setCurrentVersion] = useState('');

	const { t } = useTranslation();

	const classes = useStyles() as SettingsOverlayClassMap;

	useEffect(() => {
		window.electron.ipcRenderer
			.invoke(IpcEvents.GetPort)
			.then((port) => {
				return setClientViewerPort(port);
			})
			.catch((error) => {
				console.error('Error getting port:', error);
			});

		return () => {
			window.electron.ipcRenderer.removeListener(
				'settings-overlay-close',
				handleClose,
			);
		};
	}, [handleClose]);

	useEffect(() => {
		const getCurrentVersion = async (): Promise<void> => {
			const gotCurrentVersion = await window.electron.ipcRenderer.invoke(
				'get-current-version',
			);
			if (gotCurrentVersion !== '') {
				setCurrentVersion(gotCurrentVersion);
			}
		};
		getCurrentVersion();
	}, []);

	const getTabNavGeneralSettingsButton = (): React.ReactElement => {
		return (
			<Row middle="xs" className={classes.tabNavigationRowButton}>
				<Icon icon="wrench" className={classes.iconInTablLeftButton} />
				<Text className="bp3-text-large">{t('general')}</Text>
			</Row>
		);
	};

	return (
		<Overlay2
			onClose={handleClose}
			className={`${Classes.OVERLAY_SCROLL_CONTAINER} bp3-overlay-settings`}
			autoFocus
			canEscapeKeyClose
			canOutsideClickClose
			enforceFocus
			hasBackdrop
			isOpen={isSettingsOpen}
			usePortal
			transitionDuration={0}
		>
			<div className={classes.overlayInnerRoot}>
				<div
					id="settings-overlay-inner"
					className={`${classes.overlayInsideFade} ${Classes.CARD}`}
					style={{
						borderRadius: '8px',
					}}
				>
					<CloseOverlayButton
						className={classes.absoluteCloseButton}
						onClick={handleClose}
						isDefaultStyles
					/>
					<Tabs
						animate
						id="TabsExample"
						key="vertical"
						renderActiveTabPanelOnly
						vertical
					>
						<Tab
							id="rx"
							title=""
							panel={
								<GeneralSettingsPanel
									clientViewerPort={clientViewerPort}
									currentVersion={currentVersion}
								/>
							}
							panelClassName={'tab-panel-wide-custom-style'}
						>
							{getTabNavGeneralSettingsButton()}
						</Tab>
						<TabsExpander />
					</Tabs>
				</div>
			</div>
		</Overlay2>
	);
}