const pool = require("../db/pool");

// Accès aux données de la table login_codes (vérification en deux étapes).
// Requêtes paramétrées uniquement (protection contre l'injection SQL).

// Enregistre un nouveau code pour l'utilisateur (remplace l'ancien s'il existe).
const save = async ({ userId, codeHash, expiresAt }) => {
  await pool.query(
    `INSERT INTO login_codes (user_id, code_hash, expires_at, attempts, created_at)
     VALUES ($1, $2, $3, 0, now())
     ON CONFLICT (user_id) DO UPDATE
       SET code_hash = EXCLUDED.code_hash,
           expires_at = EXCLUDED.expires_at,
           attempts = 0,
           created_at = now()`,
    [userId, codeHash, expiresAt]
  );
};

const findByUser = async (userId) => {
  const { rows } = await pool.query(
    `SELECT user_id, code_hash, expires_at, attempts, created_at
     FROM login_codes WHERE user_id = $1`,
    [userId]
  );
  return rows[0] || null;
};

// Ajoute un essai raté et renvoie le nouveau nombre d'essais.
const incrementAttempts = async (userId) => {
  const { rows } = await pool.query(
    `UPDATE login_codes SET attempts = attempts + 1
     WHERE user_id = $1 RETURNING attempts`,
    [userId]
  );
  return rows[0] ? rows[0].attempts : 0;
};

// Un code ne sert qu'une fois : supprimé après usage ou après trop d'essais.
const remove = async (userId) => {
  await pool.query(`DELETE FROM login_codes WHERE user_id = $1`, [userId]);
};

module.exports = { save, findByUser, incrementAttempts, remove };
