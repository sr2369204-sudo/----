/**
 * The Worker answers with Groq when the account has a key, and with Cloudflare's
 * model when it does not.
 *
 * The app never learns which one answered, so the two paths have to return the
 * same shape and a Groq failure must never leave the page without an answer.
 * The key itself is never in the repo: it arrives as a Worker secret.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

const worker = (await import('../server/tasmi3-worker/index.js')).default;

const health = (env) => worker.fetch(new Request('https://worker.test/health'), env);

test('health says whether the Groq key is armed, without naming it', async () => {
  const without = await (await health({})).json();
  assert.equal(without.groq, false);
  const withKey = await (await health({ GROQ_API_KEY: 'secret-value' })).json();
  assert.equal(withKey.groq, true);
  assert.ok(!JSON.stringify(withKey).includes('secret-value'), 'the key never leaves the Worker');
});

test('a Groq answer is returned in the same shape as the model answer', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ text: ' الحمد لله ' }), { status: 200 });
  try {
    const env = { GROQ_API_KEY: 'k', AI: { run: async () => ({ text: 'from cloudflare' }) } };
    const response = await worker.fetch(
      new Request('https://worker.test/', { method: 'POST', body: new Uint8Array(2048) }),
      env,
    );
    const body = await response.json();
    assert.equal(body.text, 'الحمد لله');
    assert.match(body.model, /^groq\//);
    assert.equal(typeof body.serverMs, 'number');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('when Groq fails the Cloudflare model still answers', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('network down');
  };
  try {
    const env = { GROQ_API_KEY: 'k', AI: { run: async () => ({ text: 'بسم الله الرحمن الرحيم' }) } };
    const response = await worker.fetch(
      new Request('https://worker.test/', { method: 'POST', body: new Uint8Array(2048) }),
      env,
    );
    const body = await response.json();
    assert.equal(body.text, 'بسم الله الرحمن الرحيم');
    assert.equal(body.model, '@cf/openai/whisper-large-v3-turbo');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('the invented-text guard drops filler and keeps Quran', async () => {
  const { isInvented } = await import('../server/tasmi3-worker/index.js');
  for (const filler of ['اشتركوا في القناة', 'موسيقى', 'الموسيقى', 'ترجمة نانسي قنقر', 'شكرا للمشاهدة']) {
    assert.equal(isInvented(filler), true, `filler must not reach the page: ${filler}`);
  }
  for (const ayah of [
    'بسم الله الرحمن الرحيم',
    'الحمد لله رب العالمين',
    'الرحمن الرحيم مالك يوم الدين',
    'إياك نعبد وإياك نستعين',
    'اهدنا الصراط المستقيم',
    'صراط الذين أنعمت عليهم غير المغضوب عليهم ولا الضالين',
    'قل هو الله أحد',
    'وما أرسلناك إلا رحمة للعالمين',
  ]) {
    assert.equal(isInvented(ayah), false, `a verse must never be dropped: ${ayah}`);
  }
});
