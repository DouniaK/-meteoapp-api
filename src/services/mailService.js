const config = require("../config");
const HttpError = require("../utils/HttpError");

// Envoi des e-mails (code de connexion) via l'API HTTPS de Brevo.
// La clé d'API est un secret : elle vient d'une variable d'environnement
// (BREVO_API_KEY), jamais du code.
//
// En test, aucun e-mail n'est envoyé : les messages sont rangés dans
// "outbox" pour que les tests automatisés puissent lire le code.
const outbox = [];

const buildMessage = (code) => ({
  subject: "Votre code de connexion MeteoAPP",
  text:
    `Bonjour,\n\nVotre code de connexion MeteoAPP est : ${code}\n\n` +
    `Il est valable ${config.loginCodeTtlMinutes} minutes et ne peut servir qu'une fois.\n` +
    "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : " +
    "sans ce code, personne ne peut se connecter à votre compte.\n\nL'équipe MeteoAPP",
  html:
    `<div style="font-family:Arial,sans-serif;color:#0A3A38">` +
    `<h2 style="color:#2FB6A3">MeteoAPP</h2>` +
    `<p>Votre code de connexion est :</p>` +
    `<p style="font-size:32px;font-weight:bold;letter-spacing:6px">${code}</p>` +
    `<p>Il est valable ${config.loginCodeTtlMinutes} minutes et ne peut servir qu'une fois.</p>` +
    `<p style="color:#555">Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail.</p>` +
    `</div>`,
});

const sendLoginCode = async (email, code) => {
  const message = buildMessage(code);

  if (process.env.NODE_ENV === "test") {
    outbox.push({ to: email, code, ...message });
    return;
  }

  if (!config.brevoApiKey || !config.mailFrom) {
    throw new HttpError(503, "Envoi d'e-mail non configuré sur le serveur.");
  }

  let response;
  try {
    response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": config.brevoApiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { email: config.mailFrom, name: "MeteoAPP" },
        to: [{ email }],
        subject: message.subject,
        textContent: message.text,
        htmlContent: message.html,
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    console.error("Erreur envoi e-mail :", err.message);
    throw new HttpError(502, "Impossible d'envoyer le code pour le moment. Réessayez.");
  }
  if (!response.ok) {
    // On journalise la réponse de Brevo (sans la clé) pour le diagnostic.
    console.error("Erreur Brevo :", response.status, await response.text());
    throw new HttpError(502, "Impossible d'envoyer le code pour le moment. Réessayez.");
  }
};

module.exports = { sendLoginCode, outbox };
