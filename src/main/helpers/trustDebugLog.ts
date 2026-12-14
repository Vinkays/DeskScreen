import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';

/**
 * Writes one line per device-recognition decision into
 * `<userData>/trusted-devices-debug.log`, so the "why is it asking again"
 * cases can be traced without a debugger attached.
 */
export const appendTrustDebugLog = (line: string): void => {
	try {
		appendFileSync(
			join(app.getPath('userData'), 'trusted-devices-debug.log'),
			`${new Date().toISOString()} ${line}\n`,
		);
	} catch (error) {
		console.error('failed to append trust debug log', error);
	}
};
