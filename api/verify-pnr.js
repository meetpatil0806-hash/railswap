export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ status: false, message: "Method not allowed" });
  }

  const pnr = String(req.query?.pnrNumber || req.body?.pnrNumber || "").trim();

  if (!/^[0-9]{10}$/.test(pnr) || /^(\d)\1{9}$/.test(pnr)) {
    return res.status(400).json({
      status: false,
      message: "Invalid PNR, please put valid PNR."
    });
  }

  const apiKey = process.env.RAPIDAPI_KEY;
  const apiHost = process.env.RAPIDAPI_HOST || "irctc1.p.rapidapi.com";

  if (!apiKey || !apiHost) {
    return res.status(500).json({
      status: false,
      message: "Missing RAPIDAPI_KEY or RAPIDAPI_HOST environment variable."
    });
  }

  try {
    const endpoint = `https://${apiHost}/api/v3/getPNRStatus?pnrNumber=${encodeURIComponent(pnr)}`;
    const apiRes = await fetch(endpoint, {
      method: "GET",
      headers: {
        "x-rapidapi-key": apiKey,
        "x-rapidapi-host": apiHost
      }
    });

    const data = await apiRes.json().catch(() => null);
    if (!data || typeof data !== "object") {
      return res.status(502).json({
        status: false,
        message: "Invalid response from PNR verification service."
      });
    }

    return res.status(apiRes.status).json(data);
  } catch (err) {
    console.error("verify-pnr error:", err);
    return res.status(502).json({
      status: false,
      message: "Unable to reach PNR verification API."
    });
  }
}
