import { Button, H3, Icon, InputGroup, Text } from '@blueprintjs/core';
import type { TFunction } from 'i18next';
import { useState, type CSSProperties } from 'react';
import { Col, Row } from 'react-flexbox-grid';
import { useTranslation } from 'react-i18next';
import { DIRECT_LINK_KEY_LENGTH } from '../../../../common/DirectLinkKey';
import {
	isValidDirectLinkKeyInput,
	generateDirectLinkKey,
	sanitizeDirectLinkKeyInput,
} from '../../utils/directLinkKey';
import MyDeviceInfoCard from '../../components/MyDeviceInfoCard';
import LanguagePicker from '../../components/LanguagePicker';
import { LIGHT_UI_BACKGROUND } from '../../constants/styleConstants';

interface ConnectionPropmptsProps {
	myDeviceDetails: DeviceDetails;
	isShownTextPrompt: boolean;
	promptStep: number;
	connectionIconType: ConnectionIconType;
	isShownSpinnerIcon: boolean;
	spinnerIconType: LoadingSharingIconType;
	trustRequestStatus: TrustRequestStatusType;
	directLinkKey: string;
	onSubmitDirectLinkKey: (key: string) => void;
}

function getPromptContent(t: TFunction, step: number) {
	switch (step) {
		case 1:
			return (
				<H3>
					{
						t(
							'Waiting for user to click ALLOW button on screen sharing device...',
						) as string
					}
				</H3>
			);
		case 2:
			return <H3>{t('Connected!') as string}</H3>;
		case 3:
			return (
				<H3>
					{
						t(
							'Waiting for user to select source to share from screen sharing device...',
						) as string
					}
				</H3>
			);
		default:
			return <H3>{`${t('Error occurred')} :(`}</H3>;
	}
}

function ConnectionPropmpts(props: ConnectionPropmptsProps) {
	const {
		myDeviceDetails,
		promptStep,
		connectionIconType,
		trustRequestStatus,
		directLinkKey,
		onSubmitDirectLinkKey,
	} = props;

	const { t } = useTranslation();
	const [keyInput, setKeyInput] = useState('');
	const [keyError, setKeyError] = useState('');
	const [isKeyDialogOpen, setIsKeyDialogOpen] = useState(false);

	// the pulsing circle that used to sit at the bottom, now standing in for
	// the removed logo at the top of the screen
	const circleStyle = {
		position: 'absolute',
		top: '0',
		left: '0',
		width: '84px',
		height: '84px',
		borderRadius: '100%',
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'center',
	} as const;

	// one colour per real state, so the circle tells the truth at a glance:
	// waiting for the host (blue) / the host let us in (green) / connected but
	// the host has not picked what to share yet (amber) / error (red)
	// rgb is the same colour as "R, G, B" for the pulsing rings, which are
	// box-shadows and cannot read the background colour of the circle
	const stepColors: Record<number, { main: string; halo: string; rgb: string }> = {
		0: { main: '#C23030', halo: 'rgba(194, 48, 48, 0.55)', rgb: '194, 48, 48' },
		1: { main: '#2B95D6', halo: 'rgba(43, 149, 214, 0.7)', rgb: '43, 149, 214' },
		2: { main: '#15B371', halo: 'rgba(21, 179, 113, 0.6)', rgb: '21, 179, 113' },
		3: { main: '#E8A33D', halo: 'rgba(232, 163, 61, 0.65)', rgb: '232, 163, 61' },
	};
	const stepColor = stepColors[promptStep] ?? stepColors[0];

	const stepIcon = (
		<div
			style={
				{
					position: 'relative',
					width: '84px',
					height: '84px',
					'--pulse-rgb': stepColor.rgb,
				} as CSSProperties
			}
		>
			{promptStep === 2 ? (
				<div
					id="pulsing-circle-3"
					className="pulse-3-once"
					style={{ ...circleStyle, backgroundColor: stepColor.main }}
				>
					<Icon icon={connectionIconType} size={40} color="white" />
				</div>
			) : (
				<>
					<div
						id="pulsing-circle-1"
						style={{
							...circleStyle,
							zIndex: 1,
							backgroundColor: stepColor.halo,
						}}
					/>
					<div
						id="pulsing-circle-2"
						style={{ ...circleStyle, zIndex: 2, backgroundColor: stepColor.main }}
					>
						<Icon icon={connectionIconType} size={40} color="white" />
					</div>
				</>
			)}
		</div>
	);

	const handleSubmitKey = () => {
		if (!isValidDirectLinkKeyInput(keyInput)) {
			setKeyError(t('direct-link-key-invalid') as string);
			return;
		}
		setKeyError('');
		onSubmitDirectLinkKey(keyInput);
	};

	// one line that tells the truth about this device: whether a key is stored
	// here, and whether the connection is already up
	const statusText =
		promptStep >= 2
			? t('viewer-status-connected')
			: directLinkKey
				? t('viewer-status-autolinking')
				: t('viewer-status-no-key');

	// 密钥直连 must stay clickable while the host is still deciding: it is the
	// only way to ask to be remembered, and once the connection is up this whole
	// screen is replaced by the player, so the button would never be reachable
	const renderTrustControl = () => {
		return (
			<>
				{trustRequestStatus === 'granted' ? (
					<Row center="xs" style={{ marginBottom: '8px' }}>
						<Text className="bp3-text-muted">
							<Icon icon="endorsed" style={{ marginRight: '6px' }} />
							{t('this-device-is-trusted')}
						</Text>
					</Row>
				) : null}
				<Row center="xs">
					<Button
						className="rounded-pill-button"
						intent="primary"
						icon="key"
						onClick={() => {
							setKeyError('');
							setIsKeyDialogOpen(true);
						}}
					>
						{t('connect-with-key') as string}
					</Button>
				</Row>
			</>
		);
	};

	return (
		<div
			style={{
				position: 'absolute',
				zIndex: 10,
				top: 0,
				left: 0,
				width: '100%',
				height: '100vh',
				overflowY: 'auto',
				boxShadow: '0 0 0 5px #A7B6C2',
				backgroundColor: LIGHT_UI_BACKGROUND,
			}}
		>
			<LanguagePicker />
			<Row
				middle="xs"
				style={{
					minHeight: '100%',
					width: '100%',
					marginRight: '0px',
					marginLeft: '0px',
					padding: '24px 0',
				}}
			>
				<Row
					center="xs"
					style={{ width: '100%', margin: 'auto auto' }}
				>
					<Col
						xs={12}
						style={{
							paddingBottom: '24px',
							textAlign: 'center',
							width: '100%',
						}}
					>
						<div style={{ width: '100%' }}>
							<Row
								center="xs"
								style={{ marginTop: '28px', marginBottom: '22px' }}
							>
								{stepIcon}
							</Row>
							<Row center="xs" style={{ marginTop: '26px', marginBottom: '10px' }}>
								<H3 style={{ margin: 0 }}>DeskScreen Viewer</H3>
							</Row>
							<Row center="xs" style={{ width: '100%', margin: '0 auto' }}>
								<Col md={6} xl={4}>
									<MyDeviceInfoCard deviceDetails={myDeviceDetails} />
								</Col>
							</Row>
							<div id="prompt-text" style={{ fontSize: '20px' }}>
								{getPromptContent(t, promptStep)}
							</div>
							<Row center="xs" style={{ marginTop: '12px' }}>
								<Col xs={12}>{renderTrustControl()}</Col>
							</Row>
							<Row center="xs" style={{ marginTop: '10px' }}>
								<Text
									className="bp3-text-muted"
									style={{
										fontSize: '12px',
										maxWidth: '300px',
										lineHeight: 1.5,
										padding: '0 8px',
									}}
								>
									{statusText}
								</Text>
							</Row>
						</div>
					</Col>
				</Row>
			</Row>
			{isKeyDialogOpen ? (
				<div
					style={{
						position: 'fixed',
						inset: 0,
						zIndex: 50,
						backgroundColor: 'rgba(16, 22, 26, 0.7)',
						display: 'flex',
						alignItems: 'center',
						justifyContent: 'center',
						padding: '16px',
					}}
					onClick={() => setIsKeyDialogOpen(false)}
				>
					<div
						style={{
							width: '320px',
							maxWidth: '100%',
							backgroundColor: '#ffffff',
							borderRadius: '8px',
							padding: '16px',
							boxShadow: '0 8px 24px rgba(16, 22, 26, 0.35)',
						}}
						onClick={(event) => event.stopPropagation()}
					>
						<H3 style={{ marginTop: 0, marginBottom: '8px' }}>
							{t('connect-with-key') as string}
						</H3>
						<Text className="bp3-text-muted" style={{ fontSize: '13px' }}>
							{t('enter-previous-key-hint')}
						</Text>
						{directLinkKey ? (
							<Text
								className="bp3-text-muted"
								style={{
									fontSize: '11px',
									display: 'block',
									marginTop: '4px',
								}}
							>
								{t('direct-link-key-replace-hint')}
							</Text>
						) : null}
					<InputGroup
						className="rounded-pill-input"
						value={keyInput}
						maxLength={DIRECT_LINK_KEY_LENGTH}
						placeholder={t('enter-previous-key') as string}
						autoFocus
						onChange={(event) => {
							setKeyInput(
								sanitizeDirectLinkKeyInput(event.target.value).slice(
									0,
									DIRECT_LINK_KEY_LENGTH,
								),
							);
							setKeyError('');
						}}
						style={{ marginTop: '8px' }}
					/>
					<Row
						between="xs"
						middle="xs"
						style={{ marginTop: '6px', width: '100%' }}
					>
						<Text className="bp3-text-muted" style={{ fontSize: '11px' }}>
							{t('key-format-hint')}
						</Text>
						<Button
							minimal
							small
							icon="refresh"
							onClick={() => {
								setKeyInput(generateDirectLinkKey());
								setKeyError('');
							}}
						>
							{t('generate-key') as string}
						</Button>
					</Row>
					{keyError ? (
						<Text style={{ fontSize: '12px', color: '#C23030' }}>
							{keyError}
						</Text>
					) : null}
					<Row
						end="xs"
						style={{ marginTop: '16px', width: '100%', gap: '8px' }}
					>
						<Button onClick={() => setIsKeyDialogOpen(false)}>
							{t('cancel') as string}
						</Button>
						<Button
							intent="primary"
							icon="key"
							disabled={!isValidDirectLinkKeyInput(keyInput)}
							onClick={handleSubmitKey}
						>
							{t('connect') as string}
						</Button>
					</Row>
					</div>
				</div>
			) : null}
		</div>
	);
}

export default ConnectionPropmpts;
