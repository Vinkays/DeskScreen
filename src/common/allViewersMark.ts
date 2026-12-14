/**
 * Sentinel passed to the helper instead of a device id when the host ends the
 * sharing for every viewer at once. A device id is a generated decimal string
 * and a username is a shortid, so a single asterisk can never collide.
 */
export const ALL_VIEWERS_MARK = '*';