const assert = require('assert');
const { handler, sanitizeForSpeech, askGemini, loadConfig } = require('./index');

function invokeSkill(requestEnvelope) {
  return new Promise((resolve, reject) => {
    handler(requestEnvelope, {}, (err, res) => {
      if (err) reject(err);
      else resolve(res);
    });
  });
}

function buildEnvelope(request, sessionAttributes = {}) {
  return {
    version: '1.0',
    session: {
      new: true,
      sessionId: 'amzn1.echo-api.session.test',
      application: { applicationId: 'amzn1.ask.skill.test' },
      attributes: sessionAttributes,
      user: { userId: 'amzn1.ask.account.test' },
    },
    context: {
      System: {
        application: { applicationId: 'amzn1.ask.skill.test' },
        user: { userId: 'amzn1.ask.account.test' },
      },
    },
    request,
  };
}

async function runTests() {
  // 1. sanitizeForSpeech
  const dirty = '**Hola** `mundo`!\n\n- Punto 1 & <tag> [link](https://example.com)';
  const clean = sanitizeForSpeech(dirty);
  assert.strictEqual(clean.includes('*'), false, 'No debe tener asteriscos');
  assert.strictEqual(clean.includes('<'), false, 'No debe tener <');
  assert.strictEqual(clean.includes('&'), false, 'No debe tener &');
  assert.ok(clean.includes('link'), 'Debe conservar el texto del enlace');

  // 2. loadConfig con placeholder devuelve apiKey vacía
  const cfg = loadConfig();
  assert.strictEqual(cfg.apiKey, '', 'El placeholder debe tratarse como apiKey vacía');
  assert.strictEqual(cfg.model, 'gemini-3.5-flash-lite');

  // 3. askGemini sin apiKey lanza MISSING_GEMINI_API_KEY
  await assert.rejects(
    () => askGemini('hola', [], { config: { apiKey: '', model: 'gemini-3.5-flash-lite' } }),
    (err) => err.code === 'MISSING_GEMINI_API_KEY'
  );

  // 4. askGemini con cliente mockeado acumula historial y limpia respuesta
  let capturedParams = null;
  const mockAi = {
    models: {
      generateContent: async (params) => {
        capturedParams = params;
        return { text: '**El cielo** es azul por la dispersión de Rayleigh.' };
      },
    },
  };

  const result = await askGemini('por qué el cielo es azul', [], {
    config: { apiKey: 'fake-key', model: 'gemini-3.5-flash-lite' },
    ai: mockAi,
  });

  assert.strictEqual(capturedParams.model, 'gemini-3.5-flash-lite');
  assert.strictEqual(capturedParams.contents.length, 1);
  assert.strictEqual(result.reply, 'El cielo es azul por la dispersión de Rayleigh.');
  assert.strictEqual(result.updatedHistory.length, 2);

  // 5. LaunchRequest sin API key configurada responde con aviso claro
  const launchRes = await invokeSkill(buildEnvelope({ type: 'LaunchRequest', requestId: 'req-1' }));
  assert.ok(
    launchRes.response.outputSpeech.ssml.includes('config punto json'),
    'Debe avisar que falta config.json'
  );

  // 6. ClearHistoryIntent limpia historial
  const clearRes = await invokeSkill(
    buildEnvelope(
      {
        type: 'IntentRequest',
        requestId: 'req-2',
        intent: { name: 'ClearHistoryIntent', confirmationStatus: 'NONE' },
      },
      { history: [{ role: 'user', parts: [{ text: 'hola' }] }] }
    )
  );
  assert.deepStrictEqual(clearRes.sessionAttributes.history, []);
  assert.ok(clearRes.response.outputSpeech.ssml.includes('olvidé nuestra conversación'));

  console.log('Todas las pruebas pasaron correctamente.');
}

runTests().catch((err) => {
  console.error('Fallo en pruebas:', err);
  process.exit(1);
});
