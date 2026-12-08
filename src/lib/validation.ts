import { z } from "zod";
import { istToday } from "./rules";
export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === s;
  }, "Enter a valid date");
export const pastDate = dateSchema.refine(
  (s) => s >= "2000-01-01" && s <= istToday(),
  "Use a date from 2000 through today",
);
export const money = z.coerce
  .number()
  .int("Use whole rupees")
  .min(0)
  .max(10000000);
export const paymentSchema = z.object({
  amount: money.refine((n) => n > 0, "Enter an amount greater than zero"),
  paid_on: pastDate,
  mode: z.enum(["cash", "upi", "bank"]),
  reference: z.string().max(200).default(""),
  note: z.string().max(1000).default(""),
});
export const unitTypes = ["1BHK", "2BHK", "3BHK", "Small unit"] as const;
export const apartmentNameSchema = z.string().trim().min(1, "Enter an apartment name.").max(150, "Use at most 150 characters for the apartment name.");
export const unitSchema = z.object({
  apartment_name: apartmentNameSchema,
  flat_number: z.string().trim().min(1).max(50),
  room_type: z.string().trim().min(1).max(80).transform((value) =>
    value.replace(/^([123])\s*bhk$/i, (_, rooms: string) => `${rooms}BHK`),
  ),
  allotted_rent: z.preprocess(
    (v) => (typeof v === "string" && !v.trim() ? undefined : v),
    money,
  ),
  start_date: pastDate,
});
export const tenantImportSchema = unitSchema.extend({
  resident_name: z.string().trim().min(1, "Enter the tenant's name").max(150),
});
export const tenantSheetSchema = tenantImportSchema.extend({
  phone: z.string().trim().max(30).transform((value) => {
    const phone = value.replace(/^'(?=\+)/, "").replace(/[ ()-]/g, "");
    return /^\d{10}$/.test(phone) ? `+91${phone}` : /^91\d{10}$/.test(phone) ? `+${phone}` : phone;
  }).refine((value) => !value || /^\+[1-9]\d{7,14}$/.test(value), "Enter 10 digits or a phone number with country code"),
  email: z.string().trim().max(254).pipe(z.union([z.email(), z.literal("")])),
});
export const importSchema = unitSchema
  .extend({
    resident_count: z.preprocess(
      (v) => typeof v === "string" && !v.trim() ? NaN : v,
      z.coerce.number().int("Use a whole resident count").min(0).max(2147483647),
    ).optional(),
    resident_name: z.string().trim().max(150).default(""),
    phone: z.string().trim().max(30).default(""),
    email: z.union([z.email(), z.literal("")]).default(""),
  })
  .superRefine((v, ctx) => {
    if (v.resident_name && !/^\+?[\d\s()-]{7,30}$/.test(v.phone))
      ctx.addIssue({
        code: "custom",
        path: ["phone"],
        message: "An occupied unit needs a valid phone number",
      });
  });
export type ImportRow = z.infer<typeof importSchema>;
