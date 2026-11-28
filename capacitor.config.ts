import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.rforouzanfar.rsvpreader',
  appName: 'RSVP Reader',
  // The native apps bundle the same static build as the website.
  webDir: 'dist',
  android: {
    // Keep the web view clear of the status and navigation bars on
    // Android 15+, which draws apps edge to edge.
    adjustMarginsForEdgeToEdge: 'auto',
  },
};

export default config;
