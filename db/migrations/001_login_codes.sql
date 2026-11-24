-- =====================================================================
-- Migration 001 : vérification en deux étapes par e-mail
-- À exécuter UNE fois sur la base existante (Neon > SQL Editor).
-- Sans risque : ne supprime ni ne modifie aucune donnée existante.
-- =====================================================================

-- Code à 6 chiffres envoyé par e-mail après le mot de passe.
-- On ne stocke jamais le code lui-même, seulement son empreinte (HMAC).
-- Un seul code actif par utilisateur (UNIQUE user_id) : un nouveau code
-- remplace l'ancien.
CREATE TABLE IF NOT EXISTS login_codes (
    user_id    INTEGER     PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    code_hash  VARCHAR(64) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts   SMALLINT    NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
