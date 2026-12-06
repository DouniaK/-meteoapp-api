const pool = require("../db/pool");

// Couche d'accès aux données : seul endroit où l'on écrit du SQL sur users.
// Les valeurs passent toujours par des paramètres ($1, $2...) et jamais par
// concaténation : c'est la protection contre l'injection SQL.
const create = async ({ email, passwordHash }) => {
  const { rows } = await pool.query(
    `INSERT INTO users (email, password_hash)
     VALUES ($1, $2)
     RETURNING id, email, created_at`,
    [email, passwordHash]
  );
  return rows[0];
};

const findByEmail = async (email) => {
  const { rows } = await pool.query(
    `SELECT id, email, password_hash, created_at FROM users WHERE email = $1`,
    [email]
  );
  return rows[0] || null;
};

const findById = async (id) => {
  const { rows } = await pool.query(
    `SELECT id, email, created_at FROM users WHERE id = $1`,
    [id]
  );
  return rows[0] || null;
};

// Avec l'empreinte du mot de passe : seulement pour le vérifier (suppression de compte).
const findByIdWithHash = async (id) => {
  const { rows } = await pool.query(
    `SELECT id, email, password_hash FROM users WHERE id = $1`,
    [id]
  );
  return rows[0] || null;
};

// Supprime le compte. Grâce aux clés étrangères, PostgreSQL supprime aussi
// ses favoris et ses codes de connexion (ON DELETE CASCADE) et rend ses avis
// anonymes (ON DELETE SET NULL).
const remove = async (id) => {
  const { rowCount } = await pool.query(`DELETE FROM users WHERE id = $1`, [id]);
  return rowCount === 1;
};

module.exports = { create, findByEmail, findById, findByIdWithHash, remove };
