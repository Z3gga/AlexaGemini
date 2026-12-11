# Skill de Alexa conectada a la API de Gemini (es-MX)

Skill de Alexa (**Alexa-Hosted en Node.js**) conectada directamente a la API de Google Gemini (`@google/genai` con `gemini-2.5-flash`), optimizada para respuestas rápidas por voz en español y con memoria de conversación dentro de cada sesión.

## Estructura del proyecto

- `skill-package/interactionModels/custom/es-MX.json` — Modelo de interacción en español (México) con frases naturales para `AskGeminiIntent` y `ClearHistoryIntent`.
- `skill-package/skill.json` — Manifiesto de la Skill.
- `lambda/index.js` — Código del backend para Alexa-Hosted (Node.js) con soporte de historial, limpieza de Markdown para voz y timeout de seguridad (< 6.5 s para evitar el límite de 8 s de Alexa).
- `lambda/package.json` — Dependencias (`ask-sdk-core`, `ask-sdk-model`, `@google/genai`).
- `lambda/config.json` — Archivo donde pegas tu API Key de Gemini.
- `lambda/test-local.js` — Pruebas unitarias locales.

---

## Cómo subirla a tu Alexa (paso a paso)

### 1. Consigue tu API Key gratuita de Gemini
1. Entra a [Google AI Studio](https://aistudio.google.com/apikey).
2. Inicia sesión con tu cuenta de Google y haz clic en **Create API key**.
3. Copia la clave generada.

### 2. Crea la Skill en Amazon Developer Console
1. Entra a la [Alexa Developer Console](https://developer.amazon.com/alexa/console/ask) con la **misma cuenta de Amazon** que usa tu dispositivo Alexa.
2. Haz clic en **Create Skill**.
3. Configura:
   - **Skill name**: `Mi Gemini`
   - **Primary locale**: `Spanish (MX)`
   - **Type of experience**: `Other` → **Custom**
   - **Hosting services**: **Alexa-hosted (Node.js)**
4. Elige la plantilla **Start from Scratch** y crea la Skill (tarda ~1 minuto en aprovisionarse).

### 3. Carga el modelo de interacción (`es-MX.json`)
1. En el menú izquierdo, ve a **Build → Interaction Model → JSON Editor**.
2. Borra el contenido actual y pega todo el contenido de `skill-package/interactionModels/custom/es-MX.json`.
3. Haz clic en **Save Model** y luego en **Build Model** (arriba).

> **Tip:** El nombre de invocación por defecto es `mi gemini`. Si prefieres otro (por ejemplo `asistente` o `gemini`), cámbialo en `"invocationName"` dentro del JSON antes de compilar el modelo.

### 4. Carga el código y tu API Key
1. Ve a la pestaña **Code** en la parte superior de la consola.
2. En el árbol de archivos (`lambda/`):
   - Abre **`package.json`**, reemplázalo con el contenido de `lambda/package.json` y guarda.
   - Abre **`index.js`**, reemplázalo con el contenido de `lambda/index.js` y guarda.
   - Crea un archivo nuevo dentro de `lambda/` llamado **`config.json`** (clic derecho o botón **New File**) y pega:
     ```json
     {
       "geminiApiKey": "TU_API_KEY_DE_GEMINI_AQUI",
       "model": "gemini-2.5-flash"
     }
     ```
3. Haz clic en **Save** y luego en **Deploy** (arriba a la derecha).

### 5. Pruébala
1. Ve a la pestaña **Test** arriba.
2. Cambia el selector *Skill testing is enabled in:* de `Off` a **`Development`**.
3. Escribe o di en el simulador (o directamente en tu Echo):
   - *"Alexa, abre mi gemini"*
   - *"Dime por qué el cielo es azul"*
   - *"Explícame qué es un agujero negro"*
   - *"Nueva conversación"* (para limpiar el historial de la sesión)

> Mientras la Skill esté en modo **Development** y vinculada a tu cuenta de Amazon, funciona directamente en todos tus dispositivos Echo sin necesidad de publicarla en la tienda.
