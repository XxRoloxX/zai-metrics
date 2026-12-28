import { Router } from 'express';

/** A router with exact matching below its mount point. */
export const createRouter = () => Router({ caseSensitive: true, strict: true });
