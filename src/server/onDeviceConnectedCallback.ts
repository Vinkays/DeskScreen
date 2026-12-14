import { Device } from '../common/Device';
import { IpcEvents } from '../common/IpcEvents.enum';
import { deskScreenApp } from '../main';
import { getDeskScreenGlobal } from '../main/helpers/getDeskScreenGlobal';
import { appendTrustDebugLog } from '../main/helpers/trustDebugLog';

export function onDeviceConnectedCallback(device: Device): void {
	const deskScreenGlobal = getDeskScreenGlobal();
	const { connectedDevicesService, sharingSessionService } = deskScreenGlobal;
	appendTrustDebugLog(
		`connected uid="${device.deviceUID}" ip="${device.deviceIP}" ua="${
			device.deviceBrowser
		}" screen="${device.deviceScreenWidth}x${device.deviceScreenHeight}"`,
	);
	if (!connectedDevicesService.hasCapacity()) {
		appendTrustDebugLog(
			`connected: all ${connectedDevicesService.getConnectedViewerCount()} viewer slots busy, denying device uid="${
				device.deviceUID
			}" ip="${device.deviceIP}"`,
		);
		const session =
			sharingSessionService.sharingSessions.get(device.sharingSessionID) ??
			sharingSessionService.waitingForConnectionSharingSession;
		session?.denyConnectionForPartner(device.id);
		return;
	}
	connectedDevicesService.setPendingConnectionDevice(device);
	deskScreenApp.mainWindow?.webContents.send(
		IpcEvents.SetPendingConnectionDevice,
		device,
	);
}
