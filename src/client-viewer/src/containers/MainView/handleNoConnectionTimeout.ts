import { DUMMY_MY_DEVICE_DETAILS } from '../../constants/appConstants';

export default (
	myDeviceDetails: DeviceDetails,
	setIsErrorDialogOpen: (_: boolean) => void,
) => {
	return () => {
		const timeout = setTimeout(() => {
			if (myDeviceDetails === DUMMY_MY_DEVICE_DETAILS) {
				setIsErrorDialogOpen(true);
			}
			// a helper window that is still starting up leaves the viewer alone in
			// the room for a moment, so give it more room than the old 10 seconds
		}, 25000);
		return () => {
			clearTimeout(timeout);
		};
	};
};
