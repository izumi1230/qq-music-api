import { configManager } from '../config';

export function getOutboundCookie(): string {
  return configManager.getConfig().user.cookie?.trim() || '';
}
