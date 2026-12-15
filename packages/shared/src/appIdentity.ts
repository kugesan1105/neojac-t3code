/**
 * Who this build of the desktop app is. This fork changes these from upstream T3 Code so that it
 * installs, keeps its data, opens its links and updates apart from a T3 Code on the same machine.
 * The name is provisional until the upstream trademark owner agrees to it; see TRADEMARK.md.
 */
export const APP_IDENTITY = {
  /** Shown to the user, and the name of the app on disk. */
  name: "neojac-t3code",
  /** Reverse-DNS id: macOS bundle id, Windows app model id, Linux app id. */
  appId: "dev.neojac.t3code",
  /** The data folder in the user's home, beside upstream's `.t3`. */
  homeDirectoryName: ".neojac-t3code",
  /** The scheme the desktop app serves its pages and receives links on. */
  scheme: "neojac-t3code",
  developmentScheme: "neojac-t3code-dev",
  /** The Linux launcher file and window class. */
  linuxDesktopEntryName: "dev.neojac.T3Code",
} as const;
