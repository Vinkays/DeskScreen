/** live encoder numbers of one viewer, sampled by the hidden helper renderer */
export interface ViewerStreamStats {
	deviceId: string;
	/** kbps actually produced for this viewer */
	kbps: number;
	fps: number;
	width: number;
	height: number;
	/** 'bandwidth' means this viewer is limited by the network, not the encoder */
	qualityLimit: string;
	/** when the sample was taken, used to drop stale numbers */
	sampledAt: number;
}