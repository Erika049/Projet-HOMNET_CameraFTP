/** « 230439 » devient « 230-439 », comme dans le modèle SMS de HOMNET. */
export function formatOtpForSms(code: string): string {
  return /^\d{6}$/.test(code) ? `${code.slice(0, 3)}-${code.slice(3)}` : code;
}

/** Texte du SMS OTP : modèle HOMNET pour la connexion, même forme pour la réinitialisation. */
export function otpSmsText(
  code: string,
  purpose: "login" | "password_reset",
  brand = "Camera FTP",
): string {
  const shown = formatOtpForSms(code);
  return purpose === "login"
    ? `Utilise ${shown} pour confirmer ta connexion au portail ${brand}`
    : `Utilise ${shown} pour réinitialiser ton mot de passe du portail ${brand}`;
}
