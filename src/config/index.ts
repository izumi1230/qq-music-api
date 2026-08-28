import { configManager } from './manager';
import type { AppConfig } from './schema';

const appConfig = configManager.getConfig();

export const serverConfig = appConfig.server;
export const requestConfig = appConfig.request;
export const apiConfig = appConfig.api;
export const commonParams = appConfig.api.commonParams;
export const _guid = appConfig.api._guid;
export const options = appConfig.api.options;
export const optionsPrefix = appConfig.api.optionsPrefix;

export const userInfo: AppConfig['user'] = new Proxy({} as AppConfig['user'], {
  get(_target, prop) {
    return Reflect.get(configManager.getConfig().user, prop);
  },
});

export { appConfig, configManager };
