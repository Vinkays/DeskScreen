export interface Device {
	/** unique id of a single connection (regenerated on every connect) */
	id: string;
	/** persistent unique id stored on the viewing device itself */
	deviceUID: string;
	/** 10 digit direct link key held by the viewing device, empty when none */
	deviceKey: string;
	/** host nonce this connection was challenged with, empty when none */
	deviceKeyNonce?: string;
	/** HMAC-SHA256(key, nonce) proving the device still holds its key */
	deviceKeyProof?: string;
	sharingSessionID: string;
	deviceOS: string;
	deviceType: string;
	deviceIP: string;
	deviceBrowser: string;
	deviceScreenWidth: number;
	deviceScreenHeight: number;
	deviceRoomId: string;
}
