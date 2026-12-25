// ====================================================================
// MAUSAM — India Post PIN Code Verification Proxy (/api/pincode/verify)
// Thin Express adapter delegating to shared/pincodeVerifier.ts so local
// development and Vercel serverless production execute identical logic.
// ====================================================================

import { Router, type Request, type Response } from 'express';
import { verifyIndianPinRequest } from '../../shared/pincodeVerifier';

export const pincodeRouter = Router();

pincodeRouter.get('/verify', async (req: Request, res: Response) => {
  const result = await verifyIndianPinRequest({
    pincode: req.query.pincode,
    locality: req.query.locality,
    district: req.query.district,
    state: req.query.state,
  });

  if (result.cacheControl) {
    res.setHeader('Cache-Control', result.cacheControl);
  }
  return res.status(result.status).json(result.body);
});
