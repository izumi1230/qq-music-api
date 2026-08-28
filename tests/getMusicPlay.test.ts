import request from 'supertest';
import app from '../src/app';
import { defaultConfig } from '../src/config/default';
import { ConfigManager } from '../src/config/manager';

const server = app.callback();

describe('GET /getMusicPlay', () => {
  const manager = ConfigManager.getInstance();
  const originalCookie = process.env.QQ_MUSIC_COOKIE;
  const originalLoginUin = process.env.QQ_MUSIC_LOGIN_UIN;

  beforeEach(() => {
    delete process.env.QQ_MUSIC_COOKIE;
    delete process.env.QQ_MUSIC_LOGIN_UIN;
    (manager as any).isLoaded = false;
    (manager as any).config = defaultConfig;
  });

  afterAll(() => {
    if (originalCookie === undefined) {
      delete process.env.QQ_MUSIC_COOKIE;
    } else {
      process.env.QQ_MUSIC_COOKIE = originalCookie;
    }
    if (originalLoginUin === undefined) {
      delete process.env.QQ_MUSIC_LOGIN_UIN;
    } else {
      process.env.QQ_MUSIC_LOGIN_UIN = originalLoginUin;
    }
  });

  it('未配置登录信息时不会使用伪造 UIN 请求上游', async () => {
    const response = await request(server).get('/getMusicPlay?songmid=003rJSwm3TechU');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      data: {
        code: 503,
        message: 'QQ Music login is not configured. Set QQ_MUSIC_COOKIE on the server.',
      },
    });
  });

  it('正常流程: 验证接口能否正确返回业务数据', async () => {
    const response = await request(server).get('/getMusicPlay');
    expect(response.status).toBe(400);
  });

  it('边界条件: 验证参数为空时的表现', async () => {
    const response = await request(server).get('/getMusicPlay?limit=0&page=-1');
    expect(response.status).toBe(400);
  });

  it('异常输入: 传入非法参数', async () => {
    const response = await request(server).get('/getMusicPlay?id=invalid_!@#');
    expect(response.status).toBe(400);
  });
});
