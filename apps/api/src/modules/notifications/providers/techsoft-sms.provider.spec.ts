import { formatOtpForSms, otpSmsText } from "../otp-sms";
import { MessagingError, TechsoftSmsProvider, toTechsoftRecipient } from "./messaging.provider";

describe("TechsoftSmsProvider", () => {
  const provider = new TechsoftSmsProvider({
    baseUrl: "https://app.techsoft-sms.com/api/v3/",
    token: "test-token",
    sender: "HOMNET",
  });
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  function mockFetch(status: number, body: unknown) {
    const fn = jest.fn().mockResolvedValue(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    );
    global.fetch = fn as unknown as typeof fetch;
    return fn;
  }

  it("envoie le SMS au format de l'API v3 de Techsoft", async () => {
    const fn = mockFetch(200, { status: "success", data: { uid: "abc123" } });
    const result = await provider.send("+237 690 00 00 00", "Utilise 230-439 pour confirmer");

    expect(result.messageId).toBe("abc123");
    const [url, init] = fn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://app.techsoft-sms.com/api/v3/sms/send");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer test-token");
    expect(JSON.parse(init.body as string)).toEqual({
      recipient: "237690000000",
      sender_id: "HOMNET",
      type: "plain",
      message: "Utilise 230-439 pour confirmer",
    });
  });

  it("envoie un WhatsApp sur la même route avec type whatsapp et sans délai", async () => {
    const fn = mockFetch(200, { status: "success", data: { uid: "wa1" } });
    const whatsapp = new TechsoftSmsProvider({
      baseUrl: "https://app.techsoft-sms.com/api/v3",
      token: "test-token",
      sender: "237690000001",
      channel: "whatsapp",
    });
    expect(whatsapp.name).toBe("techsoft-whatsapp");
    await whatsapp.send("237690000000", "Code 230439");
    const [url, init] = fn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://app.techsoft-sms.com/api/v3/sms/send");
    expect(JSON.parse(init.body as string)).toEqual({
      recipient: "237690000000",
      sender_id: "237690000001",
      type: "whatsapp",
      message: "Code 230439",
      delay: "no",
    });
  });

  it("traite un statut « error » renvoyé avec HTTP 200 comme un échec", async () => {
    mockFetch(200, { status: "error", message: "Insufficient balance" });
    await expect(provider.send("237690000000", "x")).rejects.toThrow(MessagingError);
  });

  it("traite une erreur HTTP comme un échec", async () => {
    mockFetch(500, { status: "error", message: "An unexpected server error occurred." });
    await expect(provider.send("237690000000", "x")).rejects.toThrow(/500/);
  });

  it("transforme les erreurs réseau en MessagingError", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("ECONNRESET")) as unknown as typeof fetch;
    await expect(provider.send("237690000000", "x")).rejects.toThrow(/ECONNRESET/);
  });
});

describe("numéro et texte du SMS OTP", () => {
  it("ajoute l'indicatif du Cameroun à un numéro local", () => {
    expect(toTechsoftRecipient("690000000")).toBe("237690000000");
    expect(toTechsoftRecipient("+237690000000")).toBe("237690000000");
  });

  it("reprend le modèle SMS de HOMNET", () => {
    expect(formatOtpForSms("230439")).toBe("230-439");
    expect(otpSmsText("230439", "login")).toBe(
      "Utilise 230-439 pour confirmer ta connexion au portail Camera FTP",
    );
    expect(otpSmsText("230439", "password_reset")).toContain("230-439");
  });
});
