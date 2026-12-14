import { Device } from '../../common/Device';
import {
	DEFAULT_MAX_CONNECTED_VIEWERS,
	sanitizeMaxConnectedViewers,
} from '../../common/viewerLimits';

/** default number of viewers; the real value comes from the app settings */
export const MAX_CONNECTED_VIEWERS = DEFAULT_MAX_CONNECTED_VIEWERS;

export const nullDevice: Device = {
	id: '',
	deviceUID: '',
	deviceKey: '',
	sharingSessionID: '',
	deviceOS: '',
	deviceType: '',
	deviceIP: '',
	deviceBrowser: '',
	deviceScreenWidth: -1,
	deviceScreenHeight: -1,
	deviceRoomId: '',
};

const CAPACITY_VIOLATION_MESSAGE = 'no free viewer slot left';

type ViewerConnectionAvailability = 'available' | 'occupied';

/**
 * Several viewers can watch the same screen at once, so this is a small set of
 * slots rather than the single one the upstream project shipped. Each slot is
 * keyed by the device id the helper renderer generated, which is also what the
 * host UI hands back when it disconnects one viewer.
 */
class ViewerSlots {
	private readonly devices = new Map<string, Device>();

	private limit: number;

	constructor(limit: number) {
		this.limit = limit;
	}

	setLimit(limit: number): void {
		this.limit = sanitizeMaxConnectedViewers(limit);
	}

	getLimit(): number {
		return this.limit;
	}

	occupy(device: Device): void {
		// the same viewer may be reported twice (one pending event per helper
		// session); refreshing it must not consume a second slot
		if (this.devices.has(device.id)) {
			this.devices.set(device.id, Object.freeze({ ...device }));
			return;
		}
		if (this.devices.size >= this.limit) {
			throw new Error(CAPACITY_VIOLATION_MESSAGE);
		}
		this.devices.set(device.id, Object.freeze({ ...device }));
	}

	releaseById(deviceIDToRemove: string): boolean {
		return this.devices.delete(deviceIDToRemove);
	}

	release(): void {
		this.devices.clear();
	}

	hasCapacity(): boolean {
		return this.devices.size < this.limit;
	}

	count(): number {
		return this.devices.size;
	}

	snapshot(): Device[] {
		return [...this.devices.values()].map((device) => ({ ...device }));
	}

	isOccupiedBy(deviceID: string): boolean {
		return this.devices.has(deviceID);
	}
}

export class ConnectedDevicesService {
	private readonly slots = new ViewerSlots(DEFAULT_MAX_CONNECTED_VIEWERS);

	pendingConnectionDevice: Device = nullDevice;

	/** pending devices are queued because several viewers can ask at once */
	private readonly pendingDevices = new Map<string, Device>();

	private readonly availabilityListeners = new Set<
		(state: ViewerConnectionAvailability) => void
	>();

	resetPendingConnectionDevice(): void {
		this.pendingConnectionDevice = nullDevice;
		this.pendingDevices.clear();
	}

	getPendingDevices(): Device[] {
		return [...this.pendingDevices.values()].map((device) => ({ ...device }));
	}

	/** the asked-for device, or the oldest one waiting when no id was given */
	takePendingDevice(deviceID?: string): Device {
		if (deviceID) {
			// never fall back to another device here: approving a viewer that already
			// closed used to silently approve someone else's queued request, so the
			// host answered one dialog and a different device got the slot
			const device = this.pendingDevices.get(deviceID);
			return device ? { ...device } : nullDevice;
		}
		const first = this.pendingDevices.values().next();
		if (first.done) return nullDevice;
		return { ...first.value };
	}

	removePendingDevice(deviceID: string): void {
		this.pendingDevices.delete(deviceID);
		if (this.pendingConnectionDevice.id === deviceID) {
			this.pendingConnectionDevice = nullDevice;
		}
	}

	getDevices(): Device[] {
		return this.slots.snapshot();
	}

	getConnectedViewerCount(): number {
		return this.slots.count();
	}

	getMaxViewers(): number {
		return this.slots.getLimit();
	}

	/** applies a new limit; viewers already watching are never kicked */
	setMaxViewers(limit: number): number {
		this.slots.setLimit(limit);
		this.notifyAvailabilityListeners();
		return this.slots.getLimit();
	}

	hasCapacity(): boolean {
		return this.slots.hasCapacity();
	}

	/** kept for older call sites: available means "one more viewer fits" */
	isSlotAvailable(): boolean {
		return this.slots.hasCapacity();
	}

	addAvailabilityListener(
		listener: (state: ViewerConnectionAvailability) => void,
	): () => void {
		this.availabilityListeners.add(listener);
		listener(this.getAvailabilityState());
		return () => {
			this.availabilityListeners.delete(listener);
		};
	}

	disconnectAllDevices(): void {
		this.slots.release();
		this.notifyAvailabilityListeners();
	}

	disconnectDevicesBySessionID(sessionID: string): void {
		let changed = false;
		this.slots.snapshot().forEach((device) => {
			if (device.sharingSessionID !== sessionID) return;
			changed = this.slots.releaseById(device.id) || changed;
		});
		if (changed) this.notifyAvailabilityListeners();
	}

	disconnectDeviceByID(deviceIDToRemove: string): Promise<undefined> {
		return new Promise<undefined>((resolve) => {
			this.slots.releaseById(deviceIDToRemove);
			this.notifyAvailabilityListeners();
			resolve(undefined);
		});
	}

	addDevice(device: Device): void {
		this.slots.occupy(device);
		this.notifyAvailabilityListeners();
	}

	setPendingConnectionDevice(device: Device): void {
		this.pendingConnectionDevice = device;
		this.pendingDevices.set(device.id, device);
	}

	private getAvailabilityState(): ViewerConnectionAvailability {
		return this.slots.hasCapacity() ? 'available' : 'occupied';
	}

	private notifyAvailabilityListeners(): void {
		const state = this.getAvailabilityState();
		this.availabilityListeners.forEach((listener) => {
			try {
				listener(state);
			} catch (error) {
				console.error('connected devices availability listener failed', error);
			}
		});
	}
}