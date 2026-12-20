// Returns the visitor's two-letter country code, as detected by Vercel.
module.exports = (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ country: req.headers["x-vercel-ip-country"] || "" });
};
