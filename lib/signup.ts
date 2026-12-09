import { z } from "zod";
import { emailField, phoneField } from "@/lib/validation";

export const SIGNUP_KEYS = [
  "contact_person",
  "email",
  "phone",
  "password",
  "confirm",
  "organisation_name",
  "funding_type",
  "address",
  "message",
  "consent",
] as const;

/** Donor self sign-up form. Shared by the form (instant feedback) and the server action. */
export const signUpSchema = z
  .object({
    contact_person: z.string().trim().min(2, "Enter your full name").max(120, "Name is too long"),
    email: emailField.refine((v) => v !== null, "Enter your work email").transform((v) => v as string),
    phone: phoneField.refine((v) => v !== null, "Enter a mobile number so we can verify you").transform((v) => v as string),
    password: z
      .string()
      .min(10, "Use at least 10 characters")
      .max(72, "Use at most 72 characters")
      .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Use letters and at least one number"),
    confirm: z.string(),
    organisation_name: z.string().trim().min(2, "Enter your organisation's name").max(160, "Name is too long"),
    funding_type: z.enum(["domestic", "foreign_fcra"], { message: "Pick the type of funds" }),
    address: z
      .string()
      .trim()
      .max(400, "Address is too long")
      .transform((v) => v || null),
    message: z
      .string()
      .trim()
      .max(1000, "Keep the note under 1,000 characters")
      .transform((v) => v || null),
    consent: z.literal("on", { message: "Please agree so we can contact you about your donation" }),
  })
  .refine((f) => f.password === f.confirm, { message: "Passwords don't match", path: ["confirm"] });
