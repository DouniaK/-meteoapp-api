const express = require("express");
const auth = require("../middleware/auth");
const accountService = require("../services/accountService");

const router = express.Router();
router.use(auth);

// DELETE /api/account  { password }  ->  204
// Supprime le compte connecté et toutes ses données (droit à l'effacement).
router.delete("/", async (req, res, next) => {
  try {
    const { password } = req.body || {};
    await accountService.deleteAccount(req.user.id, password);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
