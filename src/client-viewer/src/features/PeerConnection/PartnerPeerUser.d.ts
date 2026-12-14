interface PartnerPeerUser {
	username: string;
	/** true for the host that owns the room and sends the stream */
	isOwner?: boolean;
}
