import type { Request, Response, RequestHandler } from "express";
import type { z, ZodTypeAny } from "zod";
import { withContext } from "../lib/operation-store";
import type { Context } from "../lib/operation-types";

export function endpoint<B extends ZodTypeAny, O extends ZodTypeAny>(
  body: B | null, output: O, run: (ctx: Context, input: z.infer<B>, req: Request, res: Response) => unknown | Promise<unknown>,
): RequestHandler;
export function endpoint<O extends ZodTypeAny>(
  body: null, output: O, run: (ctx: Context, input: undefined, req: Request, res: Response) => unknown | Promise<unknown>,
): RequestHandler;
export function endpoint<B extends ZodTypeAny, O extends ZodTypeAny>(
  body: B | null, output: O,
  run: (ctx: Context, input: z.infer<B> | undefined, req: Request, res: Response) => unknown | Promise<unknown>,
): RequestHandler {
  return async (req, res) => {
    const input = body ? body.parse(req.body) : undefined;
    const result = await withContext(req, res, ctx => run(ctx, input, req, res));
    res.json(output.parse(result));
  };
}
export const success = (message: string) => ({ ok: true, message });
