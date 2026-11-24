const express = require("express");
const authService = require("../services/authService");

const router = express.Router();

// Connexion en deux étapes :
//  1) register / login : email + mot de passe  -> un code est envoyé par e-mail
//     réponse { mfaRequired: true, mfaToken, email: "d***@gmail.com" }
//  2) verify-code : { mfaToken, code }          -> { token, user }

// POST /api/auth/register  { email, password }  ->  201 { mfaRequired, mfaToken, email }
router.post("/register", async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    res.status(201).json(await authService.register(email, password));
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login  { email, password }  ->  200 { mfaRequired, mfaToken, email }
router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    res.json(await authService.login(email, password));
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/verify-code  { mfaToken, code }  ->  200 { token, user }
router.post("/verify-code", async (req, res, next) => {
  try {
    const { mfaToken, code } = req.body || {};
    res.json(await authService.verifyCode(mfaToken, code));
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/resend-code  { mfaToken }  ->  200 { mfaRequired, mfaToken, email }
router.post("/resend-code", async (req, res, next) => {
  try {
    const { mfaToken } = req.body || {};
    res.json(await authService.resendCode(mfaToken));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
