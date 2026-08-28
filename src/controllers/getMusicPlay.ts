import services from '../services';

const { UCommon } = services;

// songmid=003rJSwm3TechU
// songmid=001yNIo41SJjuC,001wPuVc4ZiMhj
import { Context } from 'koa';
import get from 'lodash.get';
import { _guid } from '../config';
import { getOutboundCookie, getOutboundQQUin } from '../util/qqCredentials';

export default async (ctx: Context) => {
  const rawSongmid = (ctx.query as Record<string, unknown>).songmid;
  const songmid = `${Array.isArray(rawSongmid) ? rawSongmid[0] : rawSongmid || ''}`;
  // response data only need play url value (all play)
  const justPlayUrl = ((ctx.query as Record<string, unknown>).resType || 'play') === 'play';
  const guid = _guid ? `${_guid}` : '1429839143';
  const { quality = 128, mediaId } = ctx.query;
  const fileType = {
    m4a: {
      s: 'C400',
      e: '.m4a',
    },
    128: {
      s: 'M500',
      e: '.mp3',
    },
    320: {
      s: 'M800',
      e: '.mp3',
    },
    ape: {
      s: 'A000',
      e: '.ape',
    },
    flac: {
      s: 'F000',
      e: '.flac',
    },
  };

  if (!songmid || songmid === 'undefined') {
    ctx.status = 400;
    ctx.body = {
      data: {
        message: 'no songmid',
      },
    };
    return;
  }

  const uin = getOutboundQQUin();
  if (!getOutboundCookie() || !uin) {
    ctx.status = 503;
    ctx.body = {
      data: {
        code: 503,
        message: 'QQ Music login is not configured. Set QQ_MUSIC_COOKIE on the server.',
      },
    };
    return;
  }

  const songmidList = songmid.split(',');
  const qualityKey = quality as keyof typeof fileType;
  const fileInfo = fileType[qualityKey];
  const file = songmidList.map((_) => `${fileInfo.s}${_}${mediaId || _}${fileInfo.e}`);
  const data = {
    req_0: {
      module: 'vkey.GetVkeyServer',
      method: 'CgiGetVkey',
      param: {
        filename: file,
        guid,
        songmid: songmidList,
        songtype: [0],
        uin,
        loginflag: 1,
        platform: '20',
      },
    },
    loginUin: uin,
    comm: {
      uin,
      format: 'json',
      ct: 24,
      cv: 0,
    },
  };
  const params = Object.assign({
    format: 'json',
    sign: 'zzannc1o6o9b4i971602f3554385022046ab796512b7012',
    data: JSON.stringify(data),
  });
  const props = {
    method: 'get',
    params,
    option: {},
  };

  await UCommon(props)
    .then((res: { data: any }) => {
      const response = res.data;
      const domain =
        get(response, 'req_0.data.sip', []).find((i: string) => !i.startsWith('http://ws')) ||
        get(response, 'req_0.data.sip[0]');

      const playUrl: Record<string, { url: string; error: string | boolean }> = {};
      get(response, 'req_0.data.midurlinfo', []).forEach(
        (item: { songmid: string; purl: string }) => {
          playUrl[item.songmid] = {
            url: item.purl ? `${domain}${item.purl}` : '',
            error: !item.purl && '暂无播放链接',
          };
        },
      );
      response.playUrl = playUrl;
      ctx.body = {
        data: justPlayUrl ? { playUrl } : response,
      };
    })
    .catch((error: unknown) => {
      throw error;
    });
};
