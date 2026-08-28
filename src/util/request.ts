import axios, { AxiosRequestConfig, AxiosResponse, Method, ResponseType } from 'axios';
import { requestConfig } from '../config';
import { getOutboundCookie } from './cookie';
import { logger } from './logger';
import { summarizeValue } from './observability';

require('../util/colors');

export interface QQRequestSecurityOptions {
  credentials?: 'context' | 'omit';
  sensitive?: boolean;
}

// `withCredentials` 表示跨域请求时是否需要使用凭证
axios.defaults.withCredentials = requestConfig.withCredentials;
axios.defaults.timeout = requestConfig.timeout;
axios.defaults.headers.post['Content-Type'] = requestConfig.contentType;
axios.defaults.responseType = requestConfig.responseType as ResponseType;

function request<T = unknown>(
  url: string,
  method: string,
  options: AxiosRequestConfig = {},
  isUUrl = 'c',
  security: QQRequestSecurityOptions = {},
): Promise<AxiosResponse<T>> {
  let baseURL = '';
  switch (isUUrl) {
    case 'y':
      baseURL = requestConfig.baseURL.y + url;
      break;
    case 'u':
      baseURL = url;
      break;
    case 'c':
      baseURL = requestConfig.baseURL.c + url;
      break;
    default:
      baseURL = requestConfig.baseURL.c + url;
      break;
  }

  const axiosMethod = method.toLowerCase() as Method;
  const headers: AxiosRequestConfig['headers'] = { ...options.headers };
  if (security.credentials !== 'omit') {
    const cookie = getOutboundCookie();
    if (cookie && !headers.Cookie && !headers.cookie) {
      headers.Cookie = cookie;
    }
  }

  const requestConfigOptions: AxiosRequestConfig = {
    ...options,
    url: baseURL,
    method: axiosMethod,
    headers,
  };

  logger.debug('upstream.requesting', {
    scope: 'request',
    url: security.sensitive ? '[REDACTED]' : baseURL,
    method: axiosMethod,
    params: security.sensitive ? '[REDACTED]' : summarizeValue(options.params),
  });

  return axios(requestConfigOptions).then(
    (response: AxiosResponse<T>) => {
      if (!response) {
        throw Error('response is null');
      }
      logger.debug('upstream.succeeded', {
        scope: 'request',
        url: security.sensitive ? '[REDACTED]' : baseURL,
        method: axiosMethod,
        status: response.status,
        result: security.sensitive ? '[REDACTED]' : summarizeValue(response.data),
      });
      return response;
    },
    (error: unknown) => {
      logger.error('upstream.failed', {
        scope: 'request',
        url: security.sensitive ? '[REDACTED]' : baseURL,
        method: axiosMethod,
        error: security.sensitive ? 'Sensitive upstream request failed' : summarizeValue(error),
      });
      throw error;
    },
  );
}

export default request;
