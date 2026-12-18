// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import type { Request, Response, NextFunction } from 'express';
import { z, ZodError, ZodTypeAny } from 'zod';

export interface RequestSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

export function formatZodError(err: ZodError): {
  error: string;
  code: string;
  details: Array<{ path: string; message: string }>;
} {
  const details = err.issues.map((issue) => ({
    path: issue.path.join('.') || 'root',
    message: issue.message,
  }));
  const first = details[0];
  return {
    error: first ? `${first.path !== 'root' ? `${first.path}: ` : ''}${first.message}` : 'Invalid request input.',
    code: 'VALIDATION_ERROR',
    details,
  };
}

/**
 * Reusable Zod request validation middleware validating body, query, and/or params.
 * Returns a consistent 400 error payload without leaking stack traces.
 */
export function validateRequest(schemas: RequestSchemas) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      if (schemas.params) {
        const parsed = schemas.params.safeParse(req.params);
        if (!parsed.success) {
          return res.status(400).json(formatZodError(parsed.error));
        }
        (req as any).validatedParams = parsed.data;
      }

      if (schemas.query) {
        const parsed = schemas.query.safeParse(req.query);
        if (!parsed.success) {
          return res.status(400).json(formatZodError(parsed.error));
        }
        (req as any).validatedQuery = parsed.data;
      }

      if (schemas.body) {
        const parsed = schemas.body.safeParse(req.body ?? {});
        if (!parsed.success) {
          return res.status(400).json(formatZodError(parsed.error));
        }
        req.body = parsed.data;
      }

      return next();
    } catch (err) {
      if (err instanceof ZodError) {
        return res.status(400).json(formatZodError(err));
      }
      return res.status(400).json({ error: 'Invalid request input.', code: 'VALIDATION_ERROR' });
    }
  };
}

// Reusable Zod schemas for core & newly added endpoints
export const barcodeStringSchema = z
  .string()
  .trim()
  .min(4, 'Barcode must be at least 4 characters.')
  .max(64, 'Barcode must be at most 64 characters.')
  .regex(/^[A-Za-z0-9._-]+$/, 'Barcode contains invalid characters.');

export const isoDateQuerySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}(T.*)?$/, 'Date must be ISO format (YYYY-MM-DD).')
  .optional();

export const dateRangeQuerySchema = z.object({
  supermarketId: z.string().trim().max(120).optional(),
  branchId: z.string().trim().max(120).optional(),
  startDate: isoDateQuerySchema,
  endDate: isoDateQuerySchema,
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Math.min(500, Math.max(1, Number(v))))
    .optional(),
});

export const priceHistoryQuerySchema = z.object({
  supermarketId: z.string().trim().max(120).optional(),
  productId: z.string().trim().max(120).optional(),
  barcode: z.string().trim().max(64).optional(),
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Math.min(500, Math.max(1, Number(v))))
    .optional(),
});

export const compareSupermarketsQuerySchema = z.object({
  barcode: barcodeStringSchema,
});

export const cartAddBodySchema = z.object({
  branchId: z.string().trim().min(1, 'branchId is required').max(120),
  barcode: z.string().trim().min(1, 'barcode is required').max(64),
  quantity: z
    .coerce
    .number()
    .int('Quantity must be a whole number between 1 and 999.')
    .min(1, 'Quantity must be a whole number between 1 and 999.')
    .max(999, 'Quantity must be a whole number between 1 and 999.')
    .default(1),
  cartId: z.string().trim().max(120).optional(),
  inputMethod: z.enum(['camera', 'manual']).optional(),
});

export const cartQuantityBodySchema = z.object({
  cartId: z.string().trim().min(1, 'cartId is required').max(120),
  itemId: z.string().trim().min(1, 'itemId is required').max(120),
  quantity: z
    .coerce
    .number()
    .int('Quantity must be a whole number up to 999.')
    .min(0, 'Quantity cannot be negative.')
    .max(999, 'Quantity must be a whole number up to 999.'),
});

export const adminOnboardSupermarketBodySchema = z.object({
  supermarketName: z.string().trim().min(2, 'Supermarket name is required').max(120),
  code: z
    .string()
    .trim()
    .min(2)
    .max(16)
    .regex(/^[A-Za-z0-9_-]+$/, 'Store code must be alphanumeric')
    .optional(),
  contactEmail: z.string().trim().email('Valid contact email is required').max(160),
  contactPhone: z.string().trim().min(7, 'Contact phone is required').max(32),
  branchName: z.string().trim().min(2, 'First branch name is required').max(120),
  branchAddress: z.string().trim().max(240).optional(),
  city: z.string().trim().min(2, 'City is required').max(80).default('Nairobi'),
  ownerName: z.string().trim().min(2, 'Store owner name is required').max(120),
  ownerEmail: z.string().trim().email('Valid store owner email is required').max(160),
  ownerPhone: z.string().trim().min(7, 'Store owner phone is required').max(32),
});
