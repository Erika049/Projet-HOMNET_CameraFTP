import { z } from "zod";

export const AUTH_ROLES = ["super_admin", "admin", "support", "client"] as const;
export type AuthRole = (typeof AUTH_ROLES)[number];

export const AUTH_CHANNELS = ["whatsapp", "sms"] as const;
export type AuthChannel = (typeof AUTH_CHANNELS)[number];

export const AUTH_ACCESS_COOKIE = "session";
export const AUTH_REFRESH_COOKIE = "refresh";
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const OTP_CODE_LENGTH = 6;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_DELAY_SECONDS = 120;
export const OTP_TTL_SECONDS = 300;

export const passwordSchema = z
  .string()
  .min(
    PASSWORD_MIN_LENGTH,
    `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`,
  )
  .max(PASSWORD_MAX_LENGTH, "Le mot de passe est trop long.")
  .regex(/[a-z]/, "Le mot de passe doit contenir une minuscule.")
  .regex(/[A-Z]/, "Le mot de passe doit contenir une majuscule.")
  .regex(/[0-9]/, "Le mot de passe doit contenir un chiffre.")
  .regex(/[^A-Za-z0-9]/, "Le mot de passe doit contenir un symbole.");

export const loginSchema = z.object({
  login: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});

export const otpVerifySchema = z.object({
  challengeId: z.uuid(),
  code: z.string().regex(new RegExp(`^\\d{${OTP_CODE_LENGTH}}$`), "Le code OTP est invalide."),
});

export const otpResendSchema = z.object({
  challengeId: z.uuid(),
  channel: z.enum(AUTH_CHANNELS).optional(),
});

export const forgotPasswordSchema = z.object({
  login: z.string().trim().min(1).max(120),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  newPassword: passwordSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  newPassword: passwordSchema,
});

export type LoginInput = z.infer<typeof loginSchema>;
export type OtpVerifyInput = z.infer<typeof otpVerifySchema>;
export type OtpResendInput = z.infer<typeof otpResendSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export type AuthUser = {
  id: string;
  login: string;
  displayName: string;
  role: AuthRole;
  clientId: string | null;
  mustChangePassword: boolean;
};

export type AuthSession = {
  user: AuthUser;
  requiresPasswordChange: boolean;
  authenticatedAt: string;
};

export type OtpChallenge = {
  challengeId: string;
  channel: AuthChannel;
  destination: string;
  expiresAt: string;
  resendAfterSeconds: number;
  attemptsLeft: number;
  debugCode?: string;
};

export type AuthMe = {
  user: AuthUser;
  requiresPasswordChange: boolean;
};
