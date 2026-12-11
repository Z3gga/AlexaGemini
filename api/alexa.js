const { skill } = require('../lambda/index');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).json({ status: 'ok', service: 'Alexa Gemini Skill' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (!body || !body.request) {
      return res.status(400).json({ error: 'Invalid Alexa request payload' });
    }

    const responseEnvelope = await skill.invoke(body);
    return res.status(200).json(responseEnvelope);
  } catch (err) {
    console.error('Error en endpoint Vercel /api/alexa:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};
