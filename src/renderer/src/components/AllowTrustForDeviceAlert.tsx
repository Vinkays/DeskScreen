import { Alert, H4, Intent, Text } from '@blueprintjs/core';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Device } from '../../../common/Device';
import DeviceInfoCallout from './DeviceInfoCallout';

interface AllowTrustForDeviceAlertProps {
	device: Device | null;
	isOpen: boolean;
	onCancel: () => void;
	onConfirm: () => void;
}

/**
 * Shown when an already connected viewing device asks to be upgraded to a
 * "direct link" (trusted device), so it can connect next time without approval.
 */
const AllowTrustForDeviceAlert: React.FC<AllowTrustForDeviceAlertProps> = (
	props,
) => {
	const { device, isOpen, onCancel, onConfirm } = props;
	const { t } = useTranslation();

	return (
		<Alert
			className="class-allow-device-to-connect-alert rounded-pill-alert"
			cancelButtonText={t('deny')}
			confirmButtonText={t('make-trusted')}
			icon="endorsed"
			intent={Intent.PRIMARY}
			isOpen={isOpen}
			onCancel={onCancel}
			onConfirm={onConfirm}
			transitionDuration={0}
			// same reason as the allow-connection alert: it must paint above a
			// drawer or settings page that was opened before it
			// eslint-disable-next-line @typescript-eslint/ban-ts-comment
			// @ts-ignore
			usePortal
		>
			<H4>{t('a-device-wants-to-be-trusted')}</H4>
			<Text className="bp3-text-muted">{t('trusted-device-explanation')}</Text>
			<DeviceInfoCallout
				deviceType={device?.deviceType}
				deviceIP={device?.deviceIP}
				deviceOS={device?.deviceOS}
				deviceBrowser={device?.deviceBrowser}
				deviceRoomId={device?.deviceRoomId}
				deviceUID={device?.deviceUID}
			/>
		</Alert>
	);
};

export default AllowTrustForDeviceAlert;
