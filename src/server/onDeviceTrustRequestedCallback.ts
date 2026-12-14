import { Device } from '../common/Device';
import { IpcEvents } from '../common/IpcEvents.enum';
import { deskScreenApp } from '../main';

/**
 * A connected viewing device asked to be upgraded to a "direct link"
 * (trusted device). Forward the request to the main window so the host
 * machine user can approve or deny it.
 */
export function onDeviceTrustRequestedCallback(device: Device): void {
	if (!device?.deviceUID) {
		console.warn('device trust request without deviceUID was ignored');
		return;
	}
	deskScreenApp.mainWindow?.webContents.send(
		IpcEvents.TrustRequestReceived,
		device,
	);
}
