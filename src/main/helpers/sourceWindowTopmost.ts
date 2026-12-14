import { app } from 'electron';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appendTrustDebugLog } from './trustDebugLog';

/**
 * A window that is covered by another one keeps returning its last painted
 * surface to Chromium's window capturer, so the viewer freezes on the frame from
 * the moment it lost the foreground. Rather than cropping the screen (which would
 * also capture whatever covers the window), pin the shared window on top for as
 * long as the share lasts: nothing can occlude it, the capture stays live, and the
 * window does not need to keep the focus.
 *
 * Win32 has to be reached from outside the process: no native module is linked in.
 */
const TOPMOST_SCRIPT_NAME = 'deskScreen-window-topmost.ps1';

const TOPMOST_SCRIPT = `param([int]$Hwnd = 0, [string]$Mode = 'topmost')
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class DeskScreenWindowTopmost {
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
}
"@
$handle = [IntPtr]$Hwnd
if ($handle -eq [IntPtr]::Zero) { exit 2 }
if (-not [DeskScreenWindowTopmost]::IsWindow($handle)) { exit 3 }
$nomove = 0x0001
$nosize = 0x0002
$noactivate = 0x0010
$insertAfter = if ($Mode -eq 'restore') { [IntPtr](-2) } else { [IntPtr](-1) }
$ok = [DeskScreenWindowTopmost]::SetWindowPos($handle, $insertAfter, 0, 0, 0, 0, ($nomove -bor $nosize -bor $noactivate))
if (-not $ok) { exit 4 }
`;

let pinnedHwnd: string | null = null;

const runTopmost = (hwnd: string, mode: 'topmost' | 'restore'): void => {
	if (process.platform !== 'win32') return;
	const scriptPath = join(app.getPath('temp'), TOPMOST_SCRIPT_NAME);
	writeFileSync(scriptPath, TOPMOST_SCRIPT, 'utf8');
	const child = spawn(
		'powershell.exe',
		[
			'-NoLogo',
			'-NoProfile',
			'-NonInteractive',
			'-ExecutionPolicy',
			'Bypass',
			'-File',
			scriptPath,
			'-Hwnd',
			hwnd,
			'-Mode',
			mode,
		],
		{ windowsHide: true },
	);
	child.on('exit', (code) => {
		appendTrustDebugLog(
			`pin: ${mode} window ${hwnd} (exit=${code ?? 'null'})`,
		);
	});
	child.on('error', (error) => {
		appendTrustDebugLog(`pin: ${mode} window ${hwnd} failed: ${String(error)}`);
	});
};

const extractHwnd = (sourceId: string): string | null => {
	const [prefix, hwnd] = sourceId.split(':');
	if (prefix !== 'window' || !hwnd || !/^\d+$/.test(hwnd)) return null;
	return hwnd;
};

export const pinSourceWindow = (sourceId: string): void => {
	const hwnd = extractHwnd(sourceId);
	if (!hwnd) return;
	if (pinnedHwnd === hwnd) return;
	unpinSourceWindow();
	pinnedHwnd = hwnd;
	runTopmost(hwnd, 'topmost');
};

export function unpinSourceWindow(): void {
	if (!pinnedHwnd) return;
	runTopmost(pinnedHwnd, 'restore');
	pinnedHwnd = null;
}

app.on('before-quit', unpinSourceWindow);