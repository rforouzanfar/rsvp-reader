import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.rforouzanfar.rsvpreader',
  appName: 'RSVP Reader',
  // The iOS app bundles the same static build as the website.
  webDir: 'dist',
};

export default config;
