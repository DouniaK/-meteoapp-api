const fs = require("fs");
const path = require("path");
const request = require("supertest");
const pool = require("../src/db/pool");
const app = require("../src/app");
const { getDb, closeMongo } = require("../src/db/mongo");

// Recrée la base de test à l'identique de la production (schema + seed).
const resetDb = async () => {
  for (const file of ["schema.sql", "seed.sql"]) {
    const sql = fs.readFileSync(path.join(__dirname, "..", "db", file), "utf8");
    await pool.query(sql);
  }
};

const { outbox } = require("../src/services/mailService");

// Dernier code envoyé "par e-mail" à cette adresse (en test, rien ne part :
// les messages sont rangés dans l'outbox du service d'e-mail).
const lastCodeFor = (email) => {
  const mails = outbox.filter((m) => m.to === email.trim().toLowerCase());
  return mails.length ? mails[mails.length - 1].code : null;
};

// Crée un compte ET termine la vérification par code : renvoie un jeton
// de session utilisable sur les routes protégées.
const registerUser = async (email = "user@test.fr", password = "motdepasse1") => {
  const step1 = await request(app).post("/api/auth/register").send({ email, password });
  const res = await request(app)
    .post("/api/auth/verify-code")
    .send({ mfaToken: step1.body.mfaToken, code: lastCodeFor(email) });
  return { token: res.body.token, user: res.body.user, res, step1 };
};

const authHeader = (token) => ({ Authorization: `Bearer ${token}` });

const resetMongo = async () => {
  const db = await getDb();
  await db.collection("search_history").deleteMany({});
};

const closeDb = async () => {
  await pool.end();
  await closeMongo();
};

module.exports = {
  app,
  pool,
  resetDb,
  resetMongo,
  registerUser,
  lastCodeFor,
  authHeader,
  closeDb,
};
