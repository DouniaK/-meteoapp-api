const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const pool = require("./db/pool");
const { getDb } = require("./db/mongo");
const config = require("./config");
const errorHandler = require("./middleware/errorHandler");
const authRoutes = require("./routes/auth");
const favoritesRoutes = require("./routes/favorites");
const feedbacksRoutes = require("./routes/feedbacks");
const historyRoutes = require("./routes/history");
const accountRoutes = require("./routes/account");

const app = express();

// Derrière le proxy de l'hébergeur (Render...), l'adresse IP réelle du client
// est dans X-Forwarded-For : sans cette ligne, tous les utilisateurs partageraient
// la même limite anti force brute.
app.set("trust proxy", 1);

app.use(helmet()); // en-têtes HTTP de sécurité
app.use(cors());
app.use(express.json({ limit: "10kb" })); // limite la taille des requêtes

// Anti force brute sur la connexion : 30 essais / 15 min / adresse IP.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Trop de tentatives, réessayez plus tard." },
  skip: () => process.env.NODE_ENV === "test",
});

// Sonde de santé (utilisée par l'hébergeur / Docker) : vérifie aussi la base.
app.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
  } catch (err) {
    return res.status(503).json({ status: "database unavailable" });
  }
  // La base NoSQL ne sert qu'à l'historique : on l'indique sans faire échouer
  // la sonde si elle est absente ou en panne.
  let nosql = "not configured";
  if (config.mongoUri) {
    try {
      const db = await getDb();
      await db.command({ ping: 1 });
      nosql = "ok";
    } catch (err) {
      nosql = "unavailable";
      console.error("Erreur MongoDB :", err.message);
    }
  }
  return res.json({ status: "ok", nosql });
});

app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/favorites", favoritesRoutes);
app.use("/api/feedbacks", feedbacksRoutes);
app.use("/api/history", historyRoutes);
// Suppression de compte : le mot de passe est vérifié, donc même limite anti force brute.
app.use("/api/account", authLimiter, accountRoutes);

app.use((req, res) => res.status(404).json({ error: "Route introuvable." }));
app.use(errorHandler);

module.exports = app;
