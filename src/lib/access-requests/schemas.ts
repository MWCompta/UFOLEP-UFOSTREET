import { z } from "zod";

export const signUpSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(200),
});

export const accessRequestSchema = z.object({
  committeeId: z.string().uuid(),
  functionTitle: z.string().trim().min(1).max(120),
  message: z.string().trim().max(2000),
});
