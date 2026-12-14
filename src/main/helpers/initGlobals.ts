import { app } from 'electron';
import { store } from '../../common/deskScreen-electron-store';
import { ElectronStoreKeys } from '../../common/ElectronStoreKeys.enum';
import { sanitizeMaxConnectedViewers } from '../../common/viewerLimits';
import { ConnectedDevicesService } from '../../features/ConnectedDevicesService';
import DesktopCapturerSources from '../../features/DesktopCapturerSourcesService';
import DesktopCapturerSourcesService from '../../features/DesktopCapturerSourcesService';
import RendererWebrtcHelpersService from '../../features/PeerConnectionHelperRendererService';
import SharingSessionService from '../../features/SharingSessionService';
import { TrustedDevicesService } from '../../features/TrustedDevicesService';
import RoomIDService from '../../server/RoomIDService';

export interface DeskScreenGlobal {
	appPath: string;
	rendererWebrtcHelpersService: RendererWebrtcHelpersService;
	roomIDService: RoomIDService;
	connectedDevicesService: ConnectedDevicesService;
	sharingSessionService: SharingSessionService;
	desktopCapturerSourcesService: DesktopCapturerSourcesService;
	trustedDevicesService: TrustedDevicesService;
	currentAppVersion: string;
	cliLocalIp?: string;
}

export const initGlobals = (appPath: string, cliLocalIp?: string) => {
	const deskScreenGlobal: DeskScreenGlobal = global as unknown as DeskScreenGlobal;

	deskScreenGlobal.appPath = appPath;
	deskScreenGlobal.rendererWebrtcHelpersService =
		new RendererWebrtcHelpersService(appPath);
	deskScreenGlobal.roomIDService = new RoomIDService();
	deskScreenGlobal.connectedDevicesService = new ConnectedDevicesService();
	// the viewer limit is a user setting, so it must survive a restart
	deskScreenGlobal.connectedDevicesService.setMaxViewers(
		sanitizeMaxConnectedViewers(
			store.has(ElectronStoreKeys.MaxConnectedViewers)
				? store.get(ElectronStoreKeys.MaxConnectedViewers)
				: undefined,
		),
	);
	deskScreenGlobal.sharingSessionService = new SharingSessionService(
		deskScreenGlobal.roomIDService,
		deskScreenGlobal.connectedDevicesService,
		deskScreenGlobal.rendererWebrtcHelpersService,
	);
	deskScreenGlobal.desktopCapturerSourcesService = new DesktopCapturerSources();
	deskScreenGlobal.trustedDevicesService = new TrustedDevicesService();
	deskScreenGlobal.currentAppVersion = app.getVersion();
	deskScreenGlobal.cliLocalIp = cliLocalIp;
};
