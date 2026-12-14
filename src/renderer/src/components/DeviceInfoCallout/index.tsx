import React from 'react';
import { Callout, Text, H4, Tooltip, Position } from '@blueprintjs/core';
import { Row, Col } from 'react-flexbox-grid';
import { useTranslation } from 'react-i18next';
import { TFunction } from 'i18next';

function getContentOfTooltip(t: TFunction) {
	return (
		<>
			<Text>
				{t(
					'this-should-match-with-device-ip-displayed-on-the-screen-of-device-that-is-trying-to-connect',
				)}
			</Text>
			<span style={{ fontWeight: 900 }}>
				<Text>{t('if-ip-addresses-dont-match-click-disconnect-button')}</Text>
			</span>
		</>
	);
}

interface DeviceInfoCalloutProps {
	deviceType: string | undefined;
	deviceIP: string | undefined;
	deviceOS: string | undefined;
	deviceBrowser: string | undefined;
	/** room number: the same value for every viewer of this host */
	deviceRoomId: string | undefined;
	/** id stored on the viewing device itself, the only stable way to tell two
	 * viewers apart when they come from the same ip / browser */
	deviceUID?: string | undefined;
}

const DeviceInfoCallout: React.FC<DeviceInfoCalloutProps> = (props) => {
	const { t } = useTranslation();
	const {
		deviceType,
		deviceIP,
		deviceOS,
		deviceRoomId,
		deviceBrowser,
		deviceUID,
	} = props;
	// the server reports the raw platform name ("computer", "mobile"), so it is
	// translated here instead of printing the English word inside a Chinese dialog
	const deviceTypeLabel = deviceType
		? (t(`device-type-${deviceType}`, {
				defaultValue: deviceType,
			}) as string)
		: '';

	return (
		<>
			<H4 style={{ margin: '0 auto', textAlign: 'center' }}>
				{t('partner-device-info')}
			</H4>
			<Callout
				id="device-info-callout"
				style={{ borderRadius: '8px', textAlign: 'left' }}
			>
				<Row start="xs">
					<Col xs={12} style={{ textAlign: 'left' }}>
						<Text>
							{t('device-type')}: <span>{deviceTypeLabel}</span>
						</Text>
						<Tooltip content={getContentOfTooltip(t)} position={Position.TOP}>
							<div
								style={{
									fontWeight: 900,
									backgroundColor: '#00f99273',
									paddingLeft: '10px',
									paddingRight: '10px',
									borderRadius: '20px',
								}}
							>
								<Text className="bp3-text-large">
									{t('device-ip')}:{' '}
									<span className="device-ip-span">{deviceIP}</span>
								</Text>
							</div>
						</Tooltip>
						<Text>
							{t('device-browser')}: <span>{deviceBrowser}</span>
						</Text>
						<Text>
							{t('device-os')}: <span>{deviceOS}</span>
						</Text>
						{deviceUID ? (
							<Text>
								{t('device-uid', { defaultValue: 'Device ID' })}:{' '}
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
						) : null}
						<Text>
							{t('device-connection-id')}: <span>{deviceRoomId}</span>
						</Text>
					</Col>
				</Row>
			</Callout>
		</>
	);
};

export default DeviceInfoCallout;
