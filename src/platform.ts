// Which system the app runs on, for the few places the UI differs (RKTTY-10):
// shortcut keys, the file manager's name, wording about the computer.

const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;

export const isMac = /Mac/.test(ua);
export const isWindows = /Windows/.test(ua);

/** "Finder" or "File Explorer". */
export const FILE_MANAGER = isMac ? "Finder" : isWindows ? "File Explorer" : "the file manager";
/** The menu item for a folder's info window. */
export const INFO_LABEL = isWindows ? "Properties" : "Get Info";
/** "macOS" or "Windows", for "Follow macOS light and dark". */
export const OS_NAME = isMac ? "macOS" : isWindows ? "Windows" : "the system";
/** "this Mac" or "this PC". */
export const THIS_COMPUTER = isMac ? "this Mac" : "this PC";
/** The terminal font used when the chosen one isn't installed. */
export const DEFAULT_FONT = isWindows ? "Cascadia Mono" : "SF Mono";
