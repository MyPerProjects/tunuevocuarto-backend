import type { Request } from 'express';

export interface JwtUserPayload {
  userId: number;
  id: number;
  email: string;
}

export interface AuthenticatedRequest extends Request {
  user: JwtUserPayload;
}

export interface GoogleUserPayload {
  email: string;
  firstName: string;
  lastName: string;
  picture: string;
  accessToken: string;
}

export interface GoogleAuthRequest extends Request {
  user: GoogleUserPayload;
}
