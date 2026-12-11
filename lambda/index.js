const Alexa = require('ask-sdk-core');
const { GoogleGenAI } = require('@google/genai');
const fs = require('fs');
const path = require('path');

const DEFAULT_MODEL = 'gemini-2.5-flash';
const API_KEY_PLACEHOLDER = 'PEGA_TU_API_KEY_AQUI';
const MAX_HISTORY_MESSAGES = 12; // 6 turnos (usuario + modelo)
const GEMINI_TIMEOUT_MS = 6500; // Alexa corta a los 8000ms

const SYSTEM_INSTRUCTION = [
  'Eres Gemini integrado en un dispositivo Alexa.',
  'Responde siempre en español natural, claro y directo, pensado para escucharse en voz alta.',
  'Sé conciso: usa máximo 2 o 3 oraciones cortas, a menos que el usuario pida explícitamente más detalle.',
  'No uses formato Markdown: nada de asteriscos, guiones de listas, almohadillas, negritas, bloques de código ni enlaces URL.',
  'Si enumeras cosas, hazlo de forma fluida con palabras como "primero", "luego" o "y".',
].join(' ');

/**
 * Lee la configuración desde variables de entorno o lambda/config.json.
 * Alexa-Hosted Skills no tiene UI de variables de entorno en la consola web,
 * por lo que config.json es la forma más sencilla de guardar la API key.
 */
function loadConfig() {
  let fileConfig = {};
  const configPath = path.join(__dirname, 'config.json');
  if (fs.existsSync(configPath)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (err) {
      console.error('Error leyendo config.json:', err.message);
    }
  }

  const apiKey = (process.env.GEMINI_API_KEY || fileConfig.geminiApiKey || '').trim();
  const model = (process.env.GEMINI_MODEL || fileConfig.model || DEFAULT_MODEL).trim();

  return {
    apiKey: apiKey === API_KEY_PLACEHOLDER ? '' : apiKey,
    model,
  };
}

/**
 * Limpia el texto de Markdown y caracteres XML/SSML que podrían romper la voz de Alexa.
 */
function sanitizeForSpeech(text) {
  if (!text) return '';
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~#>]/g, '')
    .replace(/&/g, ' y ')
    .replace(/[<>]/g, '')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Llama a la API de Gemini con historial conversacional y timeout de seguridad.
 */
async function askGemini(query, history = [], deps = {}) {
  const { apiKey, model } = deps.config || loadConfig();
  if (!apiKey) {
    const err = new Error('MISSING_GEMINI_API_KEY');
    err.code = 'MISSING_GEMINI_API_KEY';
    throw err;
  }

  const ai = deps.ai || new GoogleGenAI({ apiKey });
  const contents = [
    ...history.slice(-MAX_HISTORY_MESSAGES),
    { role: 'user', parts: [{ text: query }] },
  ];

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), deps.timeoutMs || GEMINI_TIMEOUT_MS);

  try {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        maxOutputTokens: 350,
        thinkingConfig: { thinkingBudget: 0 },
        abortSignal: controller.signal,
      },
    });

    const rawText = response && typeof response.text === 'string' ? response.text : '';
    const cleanText = sanitizeForSpeech(rawText);

    if (!cleanText) {
      return {
        reply: 'No pude generar una respuesta para eso. ¿Puedes intentarlo de otra forma?',
        updatedHistory: history,
      };
    }

    const updatedHistory = [
      ...contents,
      { role: 'model', parts: [{ text: cleanText }] },
    ].slice(-MAX_HISTORY_MESSAGES);

    return { reply: cleanText, updatedHistory };
  } finally {
    clearTimeout(timeoutId);
  }
}

const LaunchRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === 'LaunchRequest';
  },
  handle(handlerInput) {
    const { apiKey } = loadConfig();
    if (!apiKey) {
      return handlerInput.responseBuilder
        .speak(
          'Hola, soy Gemini. Todavía falta configurar tu clave de API en el archivo config punto json. Agrégala para empezar a conversar.'
        )
        .getResponse();
    }

    const speakOutput = 'Hola, soy Gemini. ¿Qué me quieres preguntar?';
    return handlerInput.responseBuilder
      .speak(speakOutput)
      .reprompt('Dime tu pregunta cuando quieras.')
      .getResponse();
  },
};

const AskGeminiIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'AskGeminiIntent'
    );
  },
  async handle(handlerInput) {
    const query = Alexa.getSlotValue(handlerInput.requestEnvelope, 'query');

    if (!query || !query.trim()) {
      return handlerInput.responseBuilder
        .speak('No alcancé a escuchar tu pregunta. ¿Me la repites?')
        .reprompt('¿Qué quieres preguntarle a Gemini?')
        .getResponse();
    }

    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    const history = Array.isArray(sessionAttributes.history) ? sessionAttributes.history : [];

    try {
      const { reply, updatedHistory } = await askGemini(query.trim(), history);
      sessionAttributes.history = updatedHistory;
      handlerInput.attributesManager.setSessionAttributes(sessionAttributes);

      return handlerInput.responseBuilder
        .speak(reply)
        .reprompt('¿Quieres preguntar algo más?')
        .getResponse();
    } catch (err) {
      console.error('Error en AskGeminiIntentHandler:', err);

      if (err.code === 'MISSING_GEMINI_API_KEY') {
        return handlerInput.responseBuilder
          .speak(
            'Todavía no has configurado tu clave de API de Gemini. Abre el archivo config punto json en la consola de Alexa y pega tu clave de Google AI Studio.'
          )
          .getResponse();
      }

      if (err.name === 'AbortError') {
        return handlerInput.responseBuilder
          .speak('Tardé demasiado en procesar esa respuesta. ¿Me preguntas algo más corto?')
          .reprompt('¿En qué más te puedo ayudar?')
          .getResponse();
      }

      return handlerInput.responseBuilder
        .speak('Hubo un problema al conectarme con Gemini. Inténtalo de nuevo en un momento.')
        .reprompt('¿Quieres intentar otra pregunta?')
        .getResponse();
    }
  },
};

const ClearHistoryIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'ClearHistoryIntent'
    );
  },
  handle(handlerInput) {
    const sessionAttributes = handlerInput.attributesManager.getSessionAttributes();
    sessionAttributes.history = [];
    handlerInput.attributesManager.setSessionAttributes(sessionAttributes);

    return handlerInput.responseBuilder
      .speak('Listo, olvidé nuestra conversación anterior. ¿De qué quieres hablar ahora?')
      .reprompt('¿Qué me quieres preguntar?')
      .getResponse();
  },
};

const HelpIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.HelpIntent'
    );
  },
  handle(handlerInput) {
    const speakOutput =
      'Puedes preguntarme cualquier cosa diciendo por ejemplo: dime por qué el cielo es azul, o explícame qué es la inteligencia artificial. También puedes decir nueva conversación para reiniciar la memoria.';

    return handlerInput.responseBuilder
      .speak(speakOutput)
      .reprompt('¿Qué te gustaría saber?')
      .getResponse();
  },
};

const CancelAndStopIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      (Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.CancelIntent' ||
        Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.StopIntent')
    );
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder.speak('Hasta luego.').getResponse();
  },
};

const FallbackIntentHandler = {
  canHandle(handlerInput) {
    return (
      Alexa.getRequestType(handlerInput.requestEnvelope) === 'IntentRequest' &&
      Alexa.getIntentName(handlerInput.requestEnvelope) === 'AMAZON.FallbackIntent'
    );
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder
      .speak(
        'No te entendí bien. Prueba empezar tu frase con dime, explícame o qué es, seguido de tu pregunta.'
      )
      .reprompt('¿Qué me quieres preguntar?')
      .getResponse();
  },
};

const SessionEndedRequestHandler = {
  canHandle(handlerInput) {
    return Alexa.getRequestType(handlerInput.requestEnvelope) === 'SessionEndedRequest';
  },
  handle(handlerInput) {
    return handlerInput.responseBuilder.getResponse();
  },
};

const ErrorHandler = {
  canHandle() {
    return true;
  },
  handle(handlerInput, error) {
    console.error('Error no manejado:', error);
    return handlerInput.responseBuilder
      .speak('Lo siento, ocurrió un error inesperado. Por favor inténtalo de nuevo.')
      .reprompt('¿Quieres intentarlo de nuevo?')
      .getResponse();
  },
};

const skill = Alexa.SkillBuilders.custom()
  .addRequestHandlers(
    LaunchRequestHandler,
    AskGeminiIntentHandler,
    ClearHistoryIntentHandler,
    HelpIntentHandler,
    CancelAndStopIntentHandler,
    FallbackIntentHandler,
    SessionEndedRequestHandler
  )
  .addErrorHandlers(ErrorHandler)
  .create();

function skillHandler(event, context, callback) {
  if (typeof callback === 'function') {
    skill.invoke(event, context).then(
      (res) => callback(null, res),
      (err) => callback(err)
    );
    return;
  }
  return skill.invoke(event, context);
}

module.exports = {
  handler: skillHandler,
  skill,
  // Exportados para pruebas unitarias locales
  sanitizeForSpeech,
  askGemini,
  loadConfig,
};
