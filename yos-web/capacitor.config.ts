import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.yafra.yos',
  appName: 'YOS',
  webDir: 'out',
  android: {
    // The office server is reached over plain HTTP on the local network.
    allowMixedContent: true,
  },
};

export default config;
