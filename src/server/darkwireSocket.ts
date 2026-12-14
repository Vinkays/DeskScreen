/*
 * original JS code from darkwire.io
 * translated and adapted to typescript for DeskScreen app
 * */

/* eslint-disable no-async-promise-executor */
import _ from 'lodash';
import Io from 'socket.io';
import { getDeskScreenGlobal } from '../main/helpers/getDeskScreenGlobal';
import { appendTrustDebugLog } from '../main/helpers/trustDebugLog';
import socketsIPService from './socketsIPService';
import getStore from './store';
import socketIOServerStore from './store/socketIOServerStore';

const LOCALHOST_SOCKET_IP = '127.0.0.1';

/**
 * The room lives in a store and every mutation is read-modify-write, so two
 * events handled at the same moment could overwrite each other and drop a user
 * that is still connected. Mutations are chained per room to keep them in order.
 */
const roomMutationQueues = new Map<string, Promise<unknown>>();

function serializeRoomMutation<T>(
	roomId: string,
	task: () => Promise<T>,
): Promise<T> {
	const previous = roomMutationQueues.get(roomId) ?? Promise.resolve();
	const next = previous.then(task, task);
	roomMutationQueues.set(
		roomId,
		next.catch(() => undefined),
	);
	return next;
}

/**
 * socket.io 4 keeps its sockets in a Map, so `sockets.sockets[id]` is always
 * undefined. Every "is this socket still alive" answer was therefore "no",
 * which made live viewers look like ghosts. One accessor, one truth.
 */
function getLiveSocket(socketID: string): Io.Socket | undefined {
	return socketIOServerStore.getServer().sockets.sockets.get(socketID);
}

interface SocketOPTS {
	roomId: string;
	socket: Io.Socket;
	room: Room;
	roomIdOriginal: string;
}

function isLocalhostSocket(socket: Io.Socket) {
	const remoteAddress = (socket.request.socket.remoteAddress ?? '').replace(
		/^::ffff:/,
		'');
	// only a loopback connection belongs to this computer. The helper renderer
	// always dials 127.0.0.1, while a browser viewer opened on the same machine
	// arrives over the LAN address and is still a viewer: treating it as the owner
	// let every viewer page join as a second host, which sent the SDP answers to
	// the wrong socket and left the picture black
	return remoteAddress === LOCALHOST_SOCKET_IP || remoteAddress === '::1';
}

export default class Socket implements SocketOPTS {
	roomId: string;

	socket: Io.Socket;

	room: Room;

	roomIdOriginal: string;

	constructor(opts: SocketOPTS) {
		const { roomId, socket, room, roomIdOriginal } = opts;

		this.roomId = roomId;
		this.socket = socket;
		this.roomIdOriginal = roomIdOriginal;
		this.room = room;
		if (room.isLocked) {
			appendTrustDebugLog(
				`server: room "${roomIdOriginal}" is locked, socket joined without handlers`,
			);
			this.sendRoomLocked();
			return;
		}

		this.init();
	}

	async init(): Promise<void> {
		await this.joinRoom();
		this.handleSocket();
	}

	sendRoomLocked(): void {
		this.socket.emit('ROOM_LOCKED');
	}

	async saveRoom(room: Room): Promise<number> {
		const json = {
			...room,
			updatedAt: Date.now(),
		};
		return getStore().set('rooms', this.roomId, JSON.stringify(json));
	}

	async destroyRoom(): Promise<0 | 1> {
		return getStore().del('rooms', this.roomId);
	}

	async fetchRoom(): Promise<unknown> {
		const res = await getStore().get('rooms', this.roomId);
		if (typeof res !== 'string') {
			return {};
		}
		return JSON.parse(res);
	}

	joinRoom(): Promise<unknown> {
		return new Promise((resolve) => {
			this.socket.join(this.roomId);
			resolve(undefined);
		});
	}

	handleSocket(): void {
		this.socket.on('GET_MY_IP', (acknowledgeFunction) => {
			acknowledgeFunction(socketsIPService.getSocketIPByID(this.socket.id));
		});

		this.socket.on('GET_IP_BY_SOCKET_ID', (socketID, acknowledgeFunction) => {
			if (!isLocalhostSocket(this.socket)) {
				return;
			}
			acknowledgeFunction(socketsIPService.getSocketIPByID(socketID));
		});

		this.socket.on('IS_ROOM_LOCKED', async (acknowledgeFunction) => {
			const room: Room = (await this.fetchRoom()) as Room;
			acknowledgeFunction(room.isLocked);
		});

		this.socket.on('PING', (acknowledgeFunction) => {
			acknowledgeFunction('PONG');
		});

		this.socket.on('MESSAGE', async (payload) => {
			payload.fromSocketID = this.socket.id;
			// with several viewers in one room a broadcast would hand the same SDP to
			// every peer, so a message that names its recipient only goes there
			const recipientUsername: string =
				payload?.payload?.toUsername || payload?.toUsername || '';
			if (recipientUsername) {
				const room = (await this.fetchRoom()) as Room;
				const recipient = (room.users || []).find(
					(user) => user.username === recipientUsername,
				);
				if (recipient) {
					const recipientSocket = getLiveSocket(recipient.socketId);
					if (recipientSocket) {
						this.socket.to(recipient.socketId).emit('MESSAGE', payload);
						return;
					}
					// a viewer that reloaded faster than its USER_ENTER was saved leaves an
					// entry whose socket is already gone; every offer addressed to it is
					// dropped, which is exactly a connected viewer with a black picture.
					// The ghost is removed here and its name is reported so the helpers
					// drop the dead link instead of keeping a peer nobody calls
					appendTrustDebugLog(
						`server: MESSAGE for "${recipientUsername}" has no live socket, ghost entry removed`,
					);
					await this.saveRoom({
						...room,
						users: (room.users || []).filter(
							(user) => user.username !== recipientUsername,
						),
					});
					this.socket.to(this.roomId).emit('USER_LEFT', {
						username: recipientUsername,
					});
					return;
				}
				appendTrustDebugLog(
					`server: MESSAGE for "${recipientUsername}" found no socket, dropped`,
				);
				return;
			}
			this.socket.to(this.roomId).emit('MESSAGE', payload);
		});

		this.socket.on('DISCONNECT_SOCKET_BY_DEVICE_IP', async (payload) => {
			const room: Room = (await this.fetchRoom()) as Room;
			const ownerUser = (room.users || []).find(
				(u) => u.socketId === this.socket.id && u.isOwner,
			);
			if (!ownerUser) return;

			// prefer the exact viewer of that sharing session; killing by IP also drops
			// a viewer that has just refreshed from the same machine
			const partnerUsername = (payload as { username?: string }).username;
			if (partnerUsername) {
				const partnerUser = (room.users || []).find(
					(u) => !u.isOwner && u.username === partnerUsername,
				);
				if (partnerUser) {
					const partnerSocket = getLiveSocket(partnerUser.socketId);
					if (partnerSocket) {
						appendTrustDebugLog(
							`server: disconnect by username "${partnerUsername}" (socket ${partnerUser.socketId})`,
						);
						void this.handleDisconnect(partnerSocket);
						return;
					}
					appendTrustDebugLog(
						`server: disconnect by username "${partnerUsername}" skipped, its socket is already gone`,
					);
				}
			}

			const socketIDToDisconnect = socketsIPService.getSocketIDByIP(payload.ip);
			if (!socketIDToDisconnect) return;
			const partnerSocket = getLiveSocket(socketIDToDisconnect);
			// an owner socket must never be force-closed by an ip match
			if (!partnerSocket) return;

			appendTrustDebugLog(
				`server: disconnect by ip "${payload.ip}" -> socket ${socketIDToDisconnect}`,
			);
			this.handleDisconnect(partnerSocket);
		});

		this.socket.on('USER_ENTER', (payload) => {
			appendTrustDebugLog(
				`server: USER_ENTER from ${this.socket.id} username="${payload?.username}" local=${isLocalhostSocket(this.socket)}`,
			);
			// read-modify-write of the room must not interleave: two joins/disconnects
			// at the same moment used to overwrite each other and a live viewer
			// disappeared from the room list
			void serializeRoomMutation(this.roomId, () => runUserEnter(payload));
		});

		const runUserEnter = async (payload: {
			username?: string;
			ip?: string;
			deviceUID?: string;
		}): Promise<void> => {
			let room: Room = (await this.fetchRoom()) as Room;
			appendTrustDebugLog(
				`server: enter-run for "${payload?.username}" (${this.socket.id}), room users=${JSON.stringify(
					(room?.users || []).map((u) => `${u.username}:${u.isOwner}`),
				)}`,
			);
			if (_.isEmpty(room)) {
				room = {
					id: this.roomId,
					users: [],
					isLocked: false,
					createdAt: Date.now(),
				};
			} else {
				const userFound = room.users.find(
					(r) => r.username === payload.username,
				);
				if (userFound) {
					// the same username with a dead socket is a leftover from a previous
					// session in this room (helpers are re-created per session), so the
					// new socket takes its place instead of being ignored
					const liveSocket = getLiveSocket(userFound.socketId);
					if (liveSocket) return;
					appendTrustDebugLog(
						`server: replacing stale entry for "${payload.username}" (socket ${userFound.socketId} is gone)`,
					);
					room = {
						...room,
						users: room.users.filter(
							(user) => user.username !== payload.username,
						),
					};
				}
			}

			const isOwnerSocket = isLocalhostSocket(this.socket);
			const server = socketIOServerStore.getServer();
			// a room list can carry entries whose socket is already gone (the viewer
			// reloaded faster than its USER_ENTER was saved, or a session rotated).
			// Every message addressed to such a ghost is dropped, so the entry is
			// cleaned here and the room is told which viewer it lost
			const ghosts = (room.users || []).filter(
				(user) => !getLiveSocket(user.socketId),
			);
			if (ghosts.length > 0) {
				appendTrustDebugLog(
					`server: dropped ${ghosts.length} ghost entry(ies): ${ghosts
						.map((g) => `${g.username}/${g.socketId}`)
						.join(', ')}`,
				);
				room = {
					...room,
					users: (room.users || []).filter(
						(user) => !ghosts.includes(user),
					),
				};
				ghosts.forEach((ghost) => {
					server.to(this.roomId).emit('USER_LEFT', {
						username: ghost.username,
					});
				});
			}

			if (!isOwnerSocket) {
				// a viewer that just refreshed may still be listed while its old socket is
				// already gone, so only live sockets count
				const staleViewers = (room.users || []).filter(
					(user) => !user.isOwner && !getLiveSocket(user.socketId),
				);
				if (staleViewers.length > 0) {
					appendTrustDebugLog(
						`server: dropped ${staleViewers.length} stale viewer entry(ies) before slot check`,
					);
					room = {
						...room,
						users: (room.users || []).filter(
							(user) => !staleViewers.includes(user),
						),
					};
				}
				const connectedViewers = (room.users || []).filter((user) => {
					return !user.isOwner;
				});
				const { connectedDevicesService } = getDeskScreenGlobal();
				const viewersAlreadyWatching =
					connectedDevicesService.getConnectedViewerCount();
				const maxViewers = connectedDevicesService.getMaxViewers();
				if (
					connectedViewers.length >= maxViewers ||
					viewersAlreadyWatching >= maxViewers
				) {
					appendTrustDebugLog(
						`server: USER_ENTER rejected, room is full (room viewers ${connectedViewers
							.map((u) => u.socketId)
							.join(',')}, watching ${viewersAlreadyWatching})`,
					);
					this.socket.emit('NOT_ALLOWED', {
						reason: 'viewer-slot-taken',
					});
					setTimeout(() => {
						this.socket.disconnect(true);
					}, 0);
					return;
				}
			}

			const newRoom: Room = {
				...room,
				users: [
					...(room.users || []),
					{
						socketId: this.socket.id,
						username: payload.username,
						isOwner: isOwnerSocket,
						ip: payload.ip ? payload.ip : '', // TODO: remove as it is not used
					},
				],
			};
			await this.saveRoom(newRoom);

			const hasHostSocket = newRoom.users.some((u) => u.isOwner);
			appendTrustDebugLog(
				`server: room "${this.roomIdOriginal}" ${
					isOwnerSocket ? 'host' : 'viewer'
				} socket ${this.socket.id} joined, users=${newRoom.users.length} host=${
					hasHostSocket ? 'present' : 'MISSING'
				}`,
			);

			socketIOServerStore
				.getServer()
				.to(this.roomId)
				.emit('USER_ENTER', {
					...newRoom,
					id: this.roomIdOriginal,
				});
		};

		this.socket.on('TOGGLE_LOCK_ROOM', async () => {
			// TODO: in here if there is somehow already more than ONE client connected, then we were spoofed! Need to add code to interrupt connection immediately.
			const room: Room = (await this.fetchRoom()) as Room;
			const user = (room.users || []).find(
				(u) => u.socketId === this.socket.id && u.isOwner,
			);

			if (!user) {
				return;
			}

			await this.saveRoom({
				...room,
				isLocked: !room.isLocked,
			});
		});

		this.socket.on('disconnect', () => {
			void serializeRoomMutation(this.roomId, () =>
				this.handleDisconnect(this.socket),
			);
		});

		this.socket.on('USER_DISCONNECT', () => {
			void serializeRoomMutation(this.roomId, () =>
				this.handleDisconnect(this.socket),
			);
		});
	}

	async handleDisconnect(socket: Io.Socket): Promise<void> {
		const room: Room = (await this.fetchRoom()) as Room;
		const leavingUser = (room.users || []).find((u) => u.socketId === socket.id);
		const isOwnerUser = !!leavingUser?.isOwner;
		// the host keeps one helper per sharing session and sessions rotate, so an
		// old helper leaving must not tear down a viewer that already belongs to a
		// newer session in the same room
		const hasAnotherOwner = (room.users || []).some(
			(u) => u.socketId !== socket.id && u.isOwner,
		);

		const newRoom = {
			...room,
			// keep the owner flag as-is: remapping by index used to promote a viewer
			// to owner whenever the host socket left first
			users: (room.users || []).filter((u) => u.socketId !== socket.id),
		};

		if (isOwnerUser && !hasAnotherOwner) {
			appendTrustDebugLog(
				`server: owner socket ${socket.id} left, kicking ${newRoom.users.length} user(s)`,
			);
			this.disconnectAllUsers(newRoom);
			await this.destroyRoom();
		} else {
			appendTrustDebugLog(
				`server: socket ${socket.id} left (owner=${isOwnerUser} otherOwner=${hasAnotherOwner}), ${
					newRoom.users.length
				} user(s) kept${leavingUser ? `, user "${leavingUser.username}"` : ''}`,
			);
			await this.saveRoom(newRoom);

			// Viewer slots are released by the helper renderer, which is the only place
			// that knows which device a username belongs to. Freeing every slot from
			// here used to wipe the other viewers as well whenever the room list looked
			// empty for a moment.
		}

		// the leaving username is reported on its own: the helper drops exactly that
		// link instead of diffing a room list that may be momentarily incomplete
		if (leavingUser?.username) {
			socketIOServerStore
				.getServer()
				.to(this.roomId)
				.emit('USER_LEFT', { username: leavingUser.username });
		}

		socketIOServerStore
			.getServer()
			.to(this.roomId)
			.emit('USER_EXIT', newRoom.users);

		socket.disconnect(true);
	}

	disconnectAllUsers(room: Room): void {
		room.users.forEach((u) => {
			getLiveSocket(u.socketId)?.disconnect();
		});
	}
}
