import { z } from 'zod';
import { UserRole } from './enums';

export const seatDefinitionSchema = z.object({
  id: z.string(),
  label: z.string(),
  price: z.number().positive(),
  x: z.number(),
  y: z.number(),
});

export const rowDefinitionSchema = z.object({
  id: z.string(),
  label: z.string(),
  seats: z.array(seatDefinitionSchema),
});

export const sectionDefinitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  rows: z.array(rowDefinitionSchema),
});

export const seatMapSchema = z
  .object({
    sections: z.array(sectionDefinitionSchema),
  })
  .superRefine((val, ctx) => {
    const seen = new Set<string>();
    for (const section of val.sections) {
      for (const row of section.rows) {
        for (const seat of row.seats) {
          if (seen.has(seat.id)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Duplicate seat ID: ${seat.id}`,
              path: ['sections'],
            });
            return;
          }
          seen.add(seat.id);
        }
      }
    }
  });

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1),
});

export const updateUserRoleSchema = z.object({
  role: z.nativeEnum(UserRole),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1),
});

export const createEventSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  venue: z.string().min(1),
  datetime: z.string().datetime(),
  images: z.array(z.string().url()).optional().default([]),
});

export const updateEventSchema = createEventSchema.partial();

export const updateSeatMapSchema = z.object({
  seatMap: seatMapSchema,
});

export const holdSeatSchema = z.object({
  eventId: z.string(),
  seatId: z.string(),
});

export const checkoutSchema = z.object({
  eventId: z.string(),
  seatIds: z.array(z.string()).min(1),
});

export const initInventorySchema = z.object({
  eventId: z.string(),
  seatMap: seatMapSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type UpdateUserRoleInput = z.infer<typeof updateUserRoleSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type InitInventoryInput = z.infer<typeof initInventorySchema>;

