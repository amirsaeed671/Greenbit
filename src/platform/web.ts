import { relayOverride, type Platform } from './types';

export const platform: Platform = {
  native: false,
  relayUrl: () => relayOverride() ?? '/api/sync',
  publicOrigin: () => location.origin,
  mirror: null,
  notifications: null,
  init() {},
};
