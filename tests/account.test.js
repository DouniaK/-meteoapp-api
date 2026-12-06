const request = require("supertest");
const { app, pool, resetDb, registerUser, authHeader, closeDb } = require("./helpers");
const historyRepository = require("../src/repositories/historyRepository");

// Suppression de compte (droit à l'effacement, RGPD).
// L'effacement réel de l'historique MongoDB est testé dans history.test.js ;
// ici on remplace l'appel MongoDB pour se concentrer sur PostgreSQL.
let clearSpy;

beforeAll(async () => {
  await resetDb();
  clearSpy = jest.spyOn(historyRepository, "clear").mockResolvedValue(0);
});
afterAll(async () => {
  clearSpy.mockRestore();
  await closeDb();
});

const deleteAccount = (token, password) =>
  request(app).delete("/api/account").set(authHeader(token)).send({ password });

describe("DELETE /api/account", () => {
  test("401 sans jeton", async () => {
    const res = await request(app).delete("/api/account").send({ password: "motdepasse1" });
    expect(res.status).toBe(401);
  });

  test("mauvais mot de passe : 401 et le compte reste", async () => {
    const alice = await registerUser("alice-del@test.fr");
    const res = await deleteAccount(alice.token, "mauvais-mdp");
    expect(res.status).toBe(401);
    const { rows } = await pool.query("SELECT id FROM users WHERE email = $1", ["alice-del@test.fr"]);
    expect(rows).toHaveLength(1);
  });

  test("mot de passe absent ou qui n'est pas une chaîne : 401", async () => {
    const bob = await registerUser("bob-del@test.fr");
    expect((await deleteAccount(bob.token, undefined)).status).toBe(401);
    expect((await deleteAccount(bob.token, { $ne: null })).status).toBe(401);
  });

  test("supprime le compte, ses favoris et rend ses avis anonymes", async () => {
    const carol = await registerUser("carol-del@test.fr");
    await request(app)
      .post("/api/favorites")
      .set(authHeader(carol.token))
      .send({ label: "Lyon" });
    await request(app)
      .post("/api/feedbacks")
      .set(authHeader(carol.token))
      .send({ city: "Lyon", conditionCode: "01d" });

    const res = await deleteAccount(carol.token, "motdepasse1");
    expect(res.status).toBe(204);
    expect(clearSpy).toHaveBeenCalledWith(carol.user.id);

    const users = await pool.query("SELECT id FROM users WHERE id = $1", [carol.user.id]);
    expect(users.rows).toHaveLength(0);
    const favs = await pool.query("SELECT * FROM favorites WHERE user_id = $1", [carol.user.id]);
    expect(favs.rows).toHaveLength(0);
    const feedbacks = await pool.query(
      "SELECT user_id FROM feedbacks f JOIN cities c ON c.id = f.city_id WHERE c.label = 'Lyon'"
    );
    expect(feedbacks.rows.length).toBeGreaterThan(0);
    expect(feedbacks.rows.every((r) => r.user_id === null)).toBe(true);
  });

  test("après suppression : connexion impossible et ancien jeton refusé", async () => {
    const dave = await registerUser("dave-del@test.fr");
    expect((await deleteAccount(dave.token, "motdepasse1")).status).toBe(204);

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: "dave-del@test.fr", password: "motdepasse1" });
    expect(login.status).toBe(401);

    const again = await deleteAccount(dave.token, "motdepasse1");
    expect(again.status).toBe(404);
  });

  test("si MongoDB ne répond pas, le compte n'est PAS supprimé (503)", async () => {
    const erin = await registerUser("erin-del@test.fr");
    clearSpy.mockRejectedValueOnce(new Error("MongoDB injoignable"));
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const res = await deleteAccount(erin.token, "motdepasse1");
    errorSpy.mockRestore();
    expect(res.status).toBe(503);
    const { rows } = await pool.query("SELECT id FROM users WHERE id = $1", [erin.user.id]);
    expect(rows).toHaveLength(1);
  });
});
