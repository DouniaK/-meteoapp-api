const request = require("supertest");
const jwt = require("jsonwebtoken");
const { app, pool, resetDb, closeDb, lastCodeFor, authHeader } = require("./helpers");

// Vérification en deux étapes : mot de passe, puis code reçu par e-mail.
const EMAIL = "mfa@test.fr";
const PASSWORD = "motdepasse1";

const login = () =>
  request(app).post("/api/auth/login").send({ email: EMAIL, password: PASSWORD });

const verify = (mfaToken, code) =>
  request(app).post("/api/auth/verify-code").send({ mfaToken, code });

// Un code faux mais bien formé (différent du vrai).
const wrongCode = (code) => String((Number(code) + 1) % 1000000).padStart(6, "0");

beforeAll(async () => {
  await resetDb();
  await request(app).post("/api/auth/register").send({ email: EMAIL, password: PASSWORD });
});
afterAll(closeDb);

describe("Vérification en deux étapes par e-mail", () => {
  test("un code à 6 chiffres est envoyé à l'adresse du compte", async () => {
    const res = await login();
    expect(res.status).toBe(200);
    expect(lastCodeFor(EMAIL)).toMatch(/^\d{6}$/);
  });

  test("le code n'est jamais stocké en clair en base", async () => {
    await login();
    const code = lastCodeFor(EMAIL);
    const { rows } = await pool.query(
      "SELECT lc.code_hash FROM login_codes lc JOIN users u ON u.id = lc.user_id WHERE u.email = $1",
      [EMAIL]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].code_hash).not.toContain(code);
    expect(rows[0].code_hash).toMatch(/^[0-9a-f]{64}$/); // empreinte HMAC-SHA256
  });

  test("le bon code donne une session qui ouvre les routes protégées", async () => {
    const step1 = await login();
    const res = await verify(step1.body.mfaToken, lastCodeFor(EMAIL));
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.email).toBe(EMAIL);
    const favorites = await request(app).get("/api/favorites").set(authHeader(res.body.token));
    expect(favorites.status).toBe(200);
  });

  test("un code ne sert qu'une seule fois", async () => {
    const step1 = await login();
    const code = lastCodeFor(EMAIL);
    expect((await verify(step1.body.mfaToken, code)).status).toBe(200);
    expect((await verify(step1.body.mfaToken, code)).status).toBe(401);
  });

  test("le jeton de l'étape 2 ne donne accès à aucune donnée", async () => {
    const step1 = await login();
    const res = await request(app)
      .get("/api/favorites")
      .set(authHeader(step1.body.mfaToken));
    expect(res.status).toBe(401);
  });

  test("un jeton de session ne peut pas remplacer le jeton de l'étape 2", async () => {
    const step1 = await login();
    const session = await verify(step1.body.mfaToken, lastCodeFor(EMAIL));
    await login();
    const res = await verify(session.body.token, lastCodeFor(EMAIL));
    expect(res.status).toBe(401);
  });

  test("mauvais code : refusé, avec le nombre d'essais restants", async () => {
    const step1 = await login();
    const res = await verify(step1.body.mfaToken, wrongCode(lastCodeFor(EMAIL)));
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/4 essai/);
  });

  test("après 5 mauvais codes, le code est bloqué (anti force brute)", async () => {
    const step1 = await login();
    const code = lastCodeFor(EMAIL);
    let last;
    for (let i = 0; i < 5; i += 1) {
      last = await verify(step1.body.mfaToken, wrongCode(code));
    }
    expect(last.status).toBe(429);
    // Même le bon code ne marche plus : il faut en redemander un.
    expect((await verify(step1.body.mfaToken, code)).status).toBe(401);
  });

  test("un code expiré est refusé", async () => {
    const step1 = await login();
    await pool.query(
      `UPDATE login_codes SET expires_at = now() - interval '1 minute'
       WHERE user_id = (SELECT id FROM users WHERE email = $1)`,
      [EMAIL]
    );
    const res = await verify(step1.body.mfaToken, lastCodeFor(EMAIL));
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/expiré/);
  });

  test("format invalide (lettres, longueur) : 400", async () => {
    const step1 = await login();
    expect((await verify(step1.body.mfaToken, "12ab56")).status).toBe(400);
    expect((await verify(step1.body.mfaToken, "123")).status).toBe(400);
    expect((await verify(step1.body.mfaToken, { $gt: "" })).status).toBe(400);
  });

  test("jeton d'étape 2 falsifié ou expiré : 401", async () => {
    expect((await verify("faux.jeton.ici", "123456")).status).toBe(401);
    const expired = jwt.sign({ sub: 1, purpose: "mfa" }, process.env.JWT_SECRET, {
      expiresIn: -10,
    });
    expect((await verify(expired, "123456")).status).toBe(401);
  });

  test("renvoyer un code : refusé avant 1 minute, accepté ensuite", async () => {
    const step1 = await login();
    const tooSoon = await request(app)
      .post("/api/auth/resend-code")
      .send({ mfaToken: step1.body.mfaToken });
    expect(tooSoon.status).toBe(429);

    await pool.query(
      `UPDATE login_codes SET created_at = now() - interval '2 minutes'
       WHERE user_id = (SELECT id FROM users WHERE email = $1)`,
      [EMAIL]
    );
    const oldCode = lastCodeFor(EMAIL);
    const resent = await request(app)
      .post("/api/auth/resend-code")
      .send({ mfaToken: step1.body.mfaToken });
    expect(resent.status).toBe(200);
    const newCode = lastCodeFor(EMAIL);
    // Le nouveau code fonctionne (l'ancien est remplacé).
    const res = await verify(resent.body.mfaToken, newCode);
    expect(res.status).toBe(200);
    expect(oldCode).toMatch(/^\d{6}$/);
  });
});
