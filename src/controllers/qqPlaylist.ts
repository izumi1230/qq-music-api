import type { Context } from 'koa';
import { readQQSessionId } from '../middlewares/qqSessionCredentials';
import { QQLoginSessionError } from '../services/qqLogin/QQLoginService';
import { qqPlaylistService } from '../services/qqPlaylist/QQPlaylistService';

export async function getQQPrivatePlaylists(ctx: Context): Promise<void> {
  try {
    const playlists = await qqPlaylistService.getUserPlaylists(readQQSessionId(ctx));
    ctx.body = { source: 'qq', playlists };
  } catch (error) {
    writePlaylistError(ctx, error);
  }
}

export async function getQQPrivatePlaylistDetail(ctx: Context): Promise<void> {
  try {
    const sourceId = String((ctx.params as Record<string, unknown>).id || '');
    const playlist = await qqPlaylistService.getPlaylistDetail(readQQSessionId(ctx), sourceId);
    ctx.body = { source: 'qq', playlist };
  } catch (error) {
    writePlaylistError(ctx, error);
  }
}

export async function getQQPrivatePlaylistTracks(ctx: Context): Promise<void> {
  try {
    const sourceId = String((ctx.params as Record<string, unknown>).id || '');
    const detail = await qqPlaylistService.getPlaylistTracks(readQQSessionId(ctx), sourceId);
    ctx.body = { source: 'qq', ...detail };
  } catch (error) {
    writePlaylistError(ctx, error);
  }
}

function writePlaylistError(ctx: Context, error: unknown): void {
  if (error instanceof QQLoginSessionError) {
    ctx.status = error.statusCode;
    ctx.body = { error: error.message };
    return;
  }
  ctx.status = 502;
  ctx.body = { error: error instanceof Error ? error.message : 'QQ Music playlist request failed' };
}
