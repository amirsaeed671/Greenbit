import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Greenbit for Android. The app id can't change after the first F-Droid release.
 * Build: npm run cap:sync && cd android && ./gradlew assembleRelease (see docs/android.md).
 */
const config: CapacitorConfig = {
  appId: 'me.amirali.greenbit',
  appName: 'Greenbit',
  webDir: 'dist',
  android: {
    // Served from https://localhost, so the relay's CORS allow-list has one exact origin.
    // (Capacitor's default Android scheme is already https; set explicitly because the relay depends on it.)
    // Same on every device: IndexedDB lives under this origin, so it must never change.
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  server: { androidScheme: 'https', hostname: 'localhost' },
  plugins: {
    SplashScreen: { launchShowDuration: 0, launchAutoHide: true, backgroundColor: '#F6F3EC', androidScaleType: 'CENTER_INSIDE', showSpinner: false },
    StatusBar: { overlaysWebView: false, backgroundColor: '#F6F3EC' },
  },
};

export default config;
