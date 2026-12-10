import type { ParsedBffError } from "./parse-bff-error";

function isBffConfigError(error: ParsedBffError): boolean {
  const msg = error.message.toLowerCase();
  return msg.includes("invalid bff") || msg.includes("bff credentials");
}

export function loginErrorToast(error: ParsedBffError): string {
  if (isBffConfigError(error)) {
    return "Injira ntishobora guhuza na serivisi (MENYA_BFF_SHARED_SECRET cyangwa SITE_ORIGIN kuri Vercel/Render). Nyamuneka reba ibyo.";
  }
  if (error.code === "unauthorized") {
    return "Email, nimero ya telefoni cyangwa ijambo ry'ibanga si byo.";
  }
  if (error.code === "locked" || error.status === 423) {
    return "Konti ifunze by'agateganyo kubera ibigeragezo byinshi. Gerageza nyuma.";
  }
  if (error.code === "rate_limit" || error.status === 429) {
    return "Ibigeragezo byinshi. Gerageza nyuma.";
  }
  if (error.code === "unavailable" || error.code === "network" || error.code === "timeout") {
    return "Serivisi ntiboneka by'agateganyo. Gerageza nyuma.";
  }
  if (error.code === "forbidden") {
    const msg = error.message.toLowerCase();
    if (isEmailNotVerified(error)) {
      return "Banza wemeze email yawe. Reba link twakoherereje, cyangwa usabe indi.";
    }
    if (msg.includes("awaiting administrator") || msg.includes("pending")) {
      return "Konti yawe iracyategereje kwemezwa n'umuyobozi.";
    }
    if (msg.includes("rejected")) {
      return "Konti yawe yanze kwemezwa.";
    }
    if (msg.includes("suspended")) {
      return "Konti yawe ihagaritswe.";
    }
    if (msg.includes("deactivated") || msg.includes("inactive")) {
      return "Konti yawe ntikora.";
    }
    return "Konti ntishobora gukoreshwa.";
  }
  return error.message || "Igikorwa nticyashoboye.";
}

/** The backend refuses sign-in until the personal email is verified. */
export function isEmailNotVerified(error: ParsedBffError): boolean {
  return error.code === "forbidden" && error.message.toLowerCase().includes("email verification");
}
