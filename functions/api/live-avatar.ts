/**
 * GET /api/live-avatar
 *
 * Öffentlicher, cookiefreier Edge-Endpunkt für das einbettbare Live-Avatar-SDK
 * (`/live-avatar.js` und `/sdk/live-avatar.js`).
 */
import { handleLiveAvatarRequest } from '../../src/lib/live-avatar/endpoint';

export function onRequest(context: { request: Request }): Promise<Response> {
  return handleLiveAvatarRequest(context.request);
}
