/**
 * Where the recitation check sends its audio.
 *
 * The address belongs to a small Cloudflare Worker kept in `server/tasmi3-worker`
 * (see its README). It holds no secret of its own: the Worker calls the speech
 * model through its own binding, so nothing that could be abused ever ships in
 * the app bundle. The deployed Worker lives on the account's workers.dev
 * address; if it is ever moved, change this one line.
 */
export const TASMI3_ENDPOINT = 'https://tasmi3-worker.mohamed-saeed.workers.dev';

/**
 * A fixed transcript that replaces the server, for working on the screen with
 * no connection and no deployment. It is never set in a published build.
 */
export const TASMI3_MOCK_TRANSCRIPT: string | null = null;

export const TASMI3_ENABLED = TASMI3_ENDPOINT.length > 0 || TASMI3_MOCK_TRANSCRIPT !== null;
