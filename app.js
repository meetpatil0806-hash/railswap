async function verifyPnrStrict(rawPnr) {
  const pnr = String(rawPnr || "").trim();

  if (!/^[0-9]{10}$/.test(pnr) || /^(\d)\1{9}$/.test(pnr)) {
    return { ok: false, message: "Invalid PNR, please put valid PNR." };
  }

  try {
    const response = await fetch(`/api/verify-pnr?pnrNumber=${encodeURIComponent(pnr)}`);
    const payload = await response.json().catch(() => null);

    // RapidAPI returns { status: true, data: { ... } } only for real/found PNRs
    const isValid =
      response.ok &&
      payload &&
      payload.status === true &&
      payload.data &&
      typeof payload.data === "object";

    if (!isValid) {
      return {
        ok: false,
        message: payload?.message || "Invalid PNR, please put valid PNR."
      };
    }

    return { ok: true, data: payload.data, pnr };
  } catch (error) {
    console.error("PNR check failed:", error);
    return {
      ok: false,
      message: "Could not verify PNR right now. Please try again."
    };
  }
}

// Example PNR form submit handler — keep step progression strictly inside the `if (result.ok)` branch
async function handlePnrGateSubmit(event, pnrInputEl, onError, onVerified) {
  event.preventDefault();

  const result = await verifyPnrStrict(pnrInputEl.value);
  if (!result.ok) {
    if (typeof onError === "function") onError(result.message);
    return false;
  }

  if (typeof onVerified === "function") {
    onVerified(result);
  }
  return true;
}
