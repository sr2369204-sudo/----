/**
 * Where the recitation check sends its audio.
 *
 * The address belongs to a small Cloudflare Worker kept in `server/tasmi3-worker`
 * (see its README). It holds no secret of its own: the Worker calls the speech
 * model through its own binding, so nothing that could be abused ever ships in
 * the app bundle. Leave it empty until the Worker is deployed; the tasmi3 panel
 * then keeps recording and saving takes and says plainly that the check is off.
 */
export const TASMI3_ENDPOINT = '';

/**
 * A fixed transcript that replaces the server, for working on the screen with
 * no connection and no deployment. It is never set in a published build.
 */
export const TASMI3_MOCK_TRANSCRIPT: string | null = null;

export const TASMI3_ENABLED = TASMI3_ENDPOINT.length > 0 || TASMI3_MOCK_TRANSCRIPT !== null;
