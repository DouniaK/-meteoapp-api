const bcrypt = require("bcryptjs");
const config = require("../config");
const HttpError = require("../utils/HttpError");
const userRepository = require("../repositories/userRepository");
const historyRepository = require("../repositories/historyRepository");

// Droit à l'effacement (RGPD, article 17) : l'utilisateur supprime lui-même
// son compte et toutes ses données, dans les deux bases.
//
// Le mot de passe est redemandé : un téléphone laissé déverrouillé ou un
// jeton volé ne suffit pas pour supprimer un compte.
const deleteAccount = async (userId, password) => {
  const user = await userRepository.findByIdWithHash(userId);
  if (!user) {
    throw new HttpError(404, "Compte introuvable.");
  }
  const ok = typeof password === "string" && (await bcrypt.compare(password, user.password_hash));
  if (!ok) {
    throw new HttpError(401, "Mot de passe incorrect.");
  }

  // 1) Historique NoSQL d'abord : si MongoDB ne répond pas, on s'arrête là
  //    et le compte n'est pas supprimé (pas de données orphelines).
  if (config.mongoUri) {
    try {
      await historyRepository.clear(userId);
    } catch (err) {
      console.error("Suppression de compte : historique non effacé :", err.message);
      throw new HttpError(503, "Suppression impossible pour le moment. Réessayez plus tard.");
    }
  }

  // 2) Puis le compte dans PostgreSQL (favoris et codes supprimés en cascade,
  //    avis rendus anonymes).
  await userRepository.remove(userId);
};

module.exports = { deleteAccount };
