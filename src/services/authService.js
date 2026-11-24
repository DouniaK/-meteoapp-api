const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const config = require("../config");
const HttpError = require("../utils/HttpError");
const { isValidEmail, isValidPassword } = require("../utils/validators");
const userRepository = require("../repositories/userRepository");
const loginCodeRepository = require("../repositories/loginCodeRepository");
const mailService = require("./mailService");

// Hash factice : permet de faire le même travail de comparaison quand
// l'email n'existe pas, pour ne pas révéler par le temps de réponse
// quels emails sont inscrits.
const DUMMY_HASH = bcrypt.hashSync("mot-de-passe-factice", config.bcryptRounds);

// Jeton de session (accès aux favoris, avis, historique).
const signToken = (user) =>
  jwt.sign({ sub: user.id }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });

// Jeton "étape 2" : prouve seulement que le mot de passe était bon.
// Il ne donne accès à rien d'autre qu'à la vérification du code
// (le middleware auth refuse les jetons qui ont un "purpose").
const signMfaToken = (user) =>
  jwt.sign({ sub: user.id, purpose: "mfa" }, config.jwtSecret, {
    expiresIn: `${config.loginCodeTtlMinutes}m`,
  });

const publicUser = (user) => ({ id: user.id, email: user.email });

// d***@gmail.com : on montre à qui le code a été envoyé sans tout afficher.
const maskEmail = (email) => {
  const [name, domain] = email.split("@");
  return `${name.slice(0, 1)}***@${domain}`;
};

// Le code n'est jamais stocké en clair : seulement son empreinte HMAC.
const hashCode = (code) =>
  crypto.createHmac("sha256", config.jwtSecret).update(code).digest("hex");

// Code à 6 chiffres tiré avec un générateur cryptographique.
const generateCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, "0");

// Crée un code, l'enregistre (empreinte), l'envoie par e-mail et renvoie
// la réponse "étape 2" attendue par l'application.
const startChallenge = async (user) => {
  const code = generateCode();
  const expiresAt = new Date(Date.now() + config.loginCodeTtlMinutes * 60 * 1000);
  await loginCodeRepository.save({ userId: user.id, codeHash: hashCode(code), expiresAt });
  await mailService.sendLoginCode(user.email, code);
  return {
    mfaRequired: true,
    mfaToken: signMfaToken(user),
    email: maskEmail(user.email),
  };
};

const register = async (rawEmail, password) => {
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  if (!isValidEmail(email)) {
    throw new HttpError(400, "Adresse email invalide.");
  }
  if (!isValidPassword(password)) {
    throw new HttpError(400, "Le mot de passe doit contenir entre 8 et 72 caractères.");
  }
  if (await userRepository.findByEmail(email)) {
    throw new HttpError(409, "Un compte existe déjà avec cet email.");
  }
  const passwordHash = await bcrypt.hash(password, config.bcryptRounds);
  const user = await userRepository.create({ email, passwordHash });
  // Le code envoyé prouve aussi que l'adresse e-mail appartient bien à l'utilisateur.
  return startChallenge(user);
};

// Étape 1 : email + mot de passe. Si c'est bon, on envoie le code par e-mail.
const login = async (rawEmail, password) => {
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  const user = isValidEmail(email) ? await userRepository.findByEmail(email) : null;
  const hash = user ? user.password_hash : DUMMY_HASH;
  const ok = typeof password === "string" && (await bcrypt.compare(password, hash));
  // Même message que l'email soit inconnu ou le mot de passe faux.
  if (!user || !ok) {
    throw new HttpError(401, "Email ou mot de passe incorrect.");
  }
  return startChallenge(user);
};

// Lit et contrôle le jeton "étape 2".
const readMfaToken = (mfaToken) => {
  try {
    const payload = jwt.verify(String(mfaToken || ""), config.jwtSecret);
    if (payload.purpose !== "mfa") throw new Error("mauvais type de jeton");
    return payload.sub;
  } catch (err) {
    throw new HttpError(401, "Session de vérification expirée. Reconnectez-vous.");
  }
};

// Étape 2 : vérification du code reçu par e-mail.
const verifyCode = async (mfaToken, rawCode) => {
  const userId = readMfaToken(mfaToken);
  const code = typeof rawCode === "string" ? rawCode.trim() : "";
  if (!/^\d{6}$/.test(code)) {
    throw new HttpError(400, "Le code doit contenir 6 chiffres.");
  }

  const entry = await loginCodeRepository.findByUser(userId);
  if (!entry || new Date(entry.expires_at) <= new Date()) {
    if (entry) await loginCodeRepository.remove(userId);
    throw new HttpError(401, "Code expiré. Demandez un nouveau code.");
  }
  if (entry.attempts >= config.loginCodeMaxAttempts) {
    await loginCodeRepository.remove(userId);
    throw new HttpError(429, "Trop d'essais. Demandez un nouveau code.");
  }

  // Comparaison à temps constant (ne révèle pas combien de chiffres sont bons).
  const expected = Buffer.from(entry.code_hash, "hex");
  const given = Buffer.from(hashCode(code), "hex");
  if (!crypto.timingSafeEqual(expected, given)) {
    const attempts = await loginCodeRepository.incrementAttempts(userId);
    if (attempts >= config.loginCodeMaxAttempts) {
      await loginCodeRepository.remove(userId);
      throw new HttpError(429, "Trop d'essais. Demandez un nouveau code.");
    }
    const left = config.loginCodeMaxAttempts - attempts;
    throw new HttpError(401, `Code incorrect. Il vous reste ${left} essai(s).`);
  }

  // Le code ne sert qu'une seule fois.
  await loginCodeRepository.remove(userId);
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new HttpError(401, "Compte introuvable.");
  }
  return { token: signToken(user), user: publicUser(user) };
};

// Renvoyer un nouveau code (au plus un par minute).
const resendCode = async (mfaToken) => {
  const userId = readMfaToken(mfaToken);
  const entry = await loginCodeRepository.findByUser(userId);
  if (entry) {
    const elapsed = (Date.now() - new Date(entry.created_at).getTime()) / 1000;
    if (elapsed < config.loginCodeResendSeconds) {
      const wait = Math.ceil(config.loginCodeResendSeconds - elapsed);
      throw new HttpError(429, `Patientez ${wait} secondes avant de redemander un code.`);
    }
  }
  const user = await userRepository.findById(userId);
  if (!user) {
    throw new HttpError(401, "Compte introuvable.");
  }
  return startChallenge(user);
};

module.exports = { register, login, verifyCode, resendCode, maskEmail };
