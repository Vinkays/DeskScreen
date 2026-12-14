import React from 'react';
import { Intent, Alert, Checkbox, H4, Text } from '@blueprintjs/core';
import DeviceInfoCallout from './DeviceInfoCallout';
import { Device } from '../../../common/Device';
import { useTranslation } from 'react-i18next';

interface AllowConnectionForDeviceAlertProps {
	device: Device | null;
	isOpen: boolean;
	onCancel: () => void;
	onConfirm: () => void;
	/** shown only when the very same device also asked to be remembered */
	trustOption?: {
		isChecked: boolean;
		onChange: (checked: boolean) => void;
	};
}

const AllowConnectionForDeviceAlert: React.FC<
	AllowConnectionForDeviceAlertProps
> = (props) => {
	const { device, isOpen, onCancel, onConfirm, trustOption } = props;
	const { t } = useTranslation();
	const denyText = t('deny');
	const allowText = t('allow');

	return (
		<Alert
			className="class-allow-device-to-connect-alert rounded-pill-alert"
			cancelButtonText={denyText}
			confirmButtonText={allowText}
			icon="feed"
			intent={Intent.DANGER}
			isOpen={isOpen}
			onCancel={onCancel}
			onConfirm={onConfirm}
			transitionDuration={0}
			// portalled on purpose: rendered inline it sat inside the stepper's
			// stacking context and the "connected devices" drawer, opened earlier but
			// painted above, hid a dialog the user had to answer. AlertProps does not
			// declare the flag although it forwards it to Dialog
			// eslint-disable-next-line @typescript-eslint/ban-ts-comment
			// @ts-ignore
			usePortal
		>
			<H4>{t('someone-is-trying-to-connect-do-you-allow')}</H4>
			<DeviceInfoCallout
				deviceType={device?.deviceType}
				deviceIP={device?.deviceIP}
				deviceOS={device?.deviceOS}
				deviceBrowser={device?.deviceBrowser}
				deviceRoomId={device?.deviceRoomId}
				deviceUID={device?.deviceUID}
			/>
			{trustOption ? (
				<div style={{ marginTop: '12px' }}>
					<Checkbox
						checked={trustOption.isChecked}
						onChange={(event) =>
							trustOption.onChange(event.currentTarget.checked)
						}
					>
						{t('allow-and-remember-device')}
					</Checkbox>
					<Text className="bp3-text-muted" style={{ fontSize: '12px' }}>
						{t('trusted-device-explanation')}
					</Text>
				</div>
			) : null}
		</Alert>
	);
};

export default AllowConnectionForDeviceAlert;
