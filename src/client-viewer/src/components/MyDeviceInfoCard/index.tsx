import { Callout, Card, H3, Text, Tooltip, Position } from '@blueprintjs/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIGHT_UI_BACKGROUND } from '../../constants/styleConstants';
import { getDeviceUID } from '../../utils/deviceIdentity';

interface MyDeviceDetailsCardProps {
	deviceDetails: DeviceDetails;
}

function MyDeviceInfoCard(props: MyDeviceDetailsCardProps) {
	const { t } = useTranslation();
	// the host lists this value next to "设备 ID" in its dialogs: two viewers of
	// the same machine share ip / browser / room id, only this one differs
	const [deviceUID] = useState<string>(() => getDeviceUID());

	const { deviceDetails } = props;
	const { myIP, myOS, myDeviceType, myBrowser, myRoomId } = deviceDetails;

	// the UA parser only ever reports these three values; anything else is
	// shown as-is so an unexpected value is still visible instead of blank
	const localizedDeviceType = ['computer', 'mobile', 'tablet'].includes(
		myDeviceType,
	)
		? (t(`device-type-${myDeviceType}`) as string)
		: myDeviceType;

	return (
		<Card
			elevation={3}
			style={{
				backgroundColor: LIGHT_UI_BACKGROUND,
				marginBottom: '30px',
			}}
		>
			<H3>{`${t('My Device Info')}:`}</H3>
			<Callout>
				{/* 每行文字左对齐成一块，块本身用 inline-block 在卡片里居中 */}
				<div style={{ display: 'inline-block', textAlign: 'left' }}>
					<Text>{`${t('Device Type')}: ${localizedDeviceType}`}</Text>
				<Tooltip
					content={t(
						'Your Device IP should match with Device IP in alert popup appeared on your computer, where DeskScreen is running',
					)}
					position={Position.TOP}
				>
					<div
						style={{
							display: 'inline-block',
							fontWeight: 900,
							backgroundColor: '#00f99273',
							paddingLeft: '10px',
							paddingRight: '10px',
							borderRadius: '20px',
						}}
					>
						<Text>{`${t('Device IP')}: ${myIP}`}</Text>
					</div>
				</Tooltip>
				<Text>{`${t('Device Browser')}: ${myBrowser}`}</Text>
				<Text>{`${t('Device OS')}: ${myOS}`}</Text>
					<Text>
						{`${t('Device ID')}: `}
						<span
							style={{
								fontFamily: 'monospace',
								fontSize: '12px',
								wordBreak: 'break-all',
							}}
						>
							{deviceUID}
						</span>
					</Text>
					<Text>{`${t('My Current Connection ID')}: ${myRoomId}`}</Text>
				</div>
			</Callout>
			<Text className="bp3-text-muted">
				{t(
					'These details should match with the ones that you see in alert popup on computer screen, where DeskScreen is running',
				)}
			</Text>
		</Card>
	);
}

export default MyDeviceInfoCard;
