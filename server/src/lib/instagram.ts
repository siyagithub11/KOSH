import type { Config } from '../config.js';
import { instagramConfigured } from '../config.js';
import { HttpError } from './errors.js';

/**
 * Instagram API with Instagram Login (professional accounts only).
 * Docs: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login
 * Personal Instagram accounts have no API since the Basic Display API shut down on 4 Dec 2024.
 *
 * Status: implemented against Meta's published docs and covered by tests with a mocked HTTP layer.
 * Not yet exercised against live Meta servers: that needs a Meta app, business verification and App Review.
 */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const INSTAGRAM_SCOPES = ['instagram_business_basic'];
const AUTHORIZE_URL = 'https://www.instagram.com/oauth/authorize';
const TOKEN_URL = 'https://api.instagram.com/oauth/access_token';
const GRAPH = 'https://graph.instagram.com';

export interface IgProfile { userId: string; username: string; accountType: string | null; mediaCount: number | null }
export interface IgMedia {
  id: string; caption: string | null; mediaType: string; permalink: string | null;
  timestamp: string; likeCount: number | null; commentsCount: number | null;
}

export class InstagramClient {
  constructor(private config: Config, private fetchImpl: FetchLike) {}

  get configured(): boolean {
    return instagramConfigured(this.config);
  }

  private require() {
    if (!this.configured) {
      throw new HttpError(503, 'integration_not_configured',
        'Instagram is not set up on this server. An administrator must add Meta app credentials.');
    }
    return {
      id: this.config.INSTAGRAM_APP_ID!, secret: this.config.INSTAGRAM_APP_SECRET!, redirect: this.config.INSTAGRAM_REDIRECT_URI!,
    };
  }

  authorizeUrl(state: string): string {
    const c = this.require();
    const u = new URL(AUTHORIZE_URL);
    u.searchParams.set('client_id', c.id);
    u.searchParams.set('redirect_uri', c.redirect);
    u.searchParams.set('response_type', 'code');
    u.searchParams.set('scope', INSTAGRAM_SCOPES.join(','));
    u.searchParams.set('state', state);
    return u.toString();
  }

  private async json(res: Response, what: string): Promise<any> {
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = body?.error_message ?? body?.error?.message ?? `HTTP ${res.status}`;
      throw new HttpError(502, 'instagram_error', `Instagram ${what} failed: ${msg}`);
    }
    return body;
  }

  /** Exchanges the OAuth code for a long-lived (about 60-day) token. */
  async exchangeCode(code: string): Promise<{ accessToken: string; userId: string; expiresAt: Date | null; scopes: string[] }> {
    const c = this.require();
    const form = new URLSearchParams({
      client_id: c.id, client_secret: c.secret, grant_type: 'authorization_code', redirect_uri: c.redirect, code,
    });
    const shortBody = await this.json(
      await this.fetchImpl(TOKEN_URL, { method: 'POST', body: form, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }),
      'sign-in',
    );
    // The token endpoint has returned both a flat object and { data: [ ... ] } over time; accept either.
    const short = Array.isArray(shortBody?.data) ? shortBody.data[0] : shortBody;
    if (!short?.access_token) throw new HttpError(502, 'instagram_error', 'Instagram did not return an access token.');

    const longUrl = new URL(`${GRAPH}/access_token`);
    longUrl.searchParams.set('grant_type', 'ig_exchange_token');
    longUrl.searchParams.set('client_secret', c.secret);
    longUrl.searchParams.set('access_token', short.access_token);
    const long = await this.json(await this.fetchImpl(longUrl.toString()), 'token exchange');

    const scopes = typeof short.permissions === 'string'
      ? short.permissions.split(',').map((s: string) => s.trim()).filter(Boolean)
      : Array.isArray(short.permissions) ? short.permissions : INSTAGRAM_SCOPES;
    return {
      accessToken: long.access_token,
      userId: String(short.user_id),
      expiresAt: typeof long.expires_in === 'number' ? new Date(Date.now() + long.expires_in * 1000) : null,
      scopes,
    };
  }

  async profile(token: string): Promise<IgProfile> {
    const u = new URL(`${GRAPH}/me`);
    u.searchParams.set('fields', 'user_id,username,account_type,media_count');
    u.searchParams.set('access_token', token);
    const b = await this.json(await this.fetchImpl(u.toString()), 'profile request');
    return {
      userId: String(b.user_id ?? b.id), username: b.username,
      accountType: b.account_type ?? null, mediaCount: b.media_count ?? null,
    };
  }

  async recentMedia(token: string, limit = 25): Promise<IgMedia[]> {
    const u = new URL(`${GRAPH}/me/media`);
    u.searchParams.set('fields', 'id,caption,media_type,permalink,timestamp,like_count,comments_count');
    u.searchParams.set('limit', String(Math.min(Math.max(limit, 1), 50)));
    u.searchParams.set('access_token', token);
    const b = await this.json(await this.fetchImpl(u.toString()), 'media request');
    return (b.data ?? []).map((m: any) => ({
      id: m.id, caption: m.caption ?? null, mediaType: m.media_type, permalink: m.permalink ?? null,
      timestamp: m.timestamp, likeCount: m.like_count ?? null, commentsCount: m.comments_count ?? null,
    }));
  }
}
