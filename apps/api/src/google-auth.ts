import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';

const identitySchema = z.object({
  sub: z.string().min(1).max(255),
  email: z.string().trim().toLowerCase().pipe(z.email()).optional(),
  email_verified: z.boolean().optional(),
  hd: z.string().min(1).optional(),
  name: z.string().trim().optional(),
});

export type GoogleIdentity = z.infer<typeof identitySchema>;

export function createGoogleVerifier(clientId: string) {
  const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

  return async (credential: string): Promise<GoogleIdentity> => {
    const { payload } = await jwtVerify(credential, keys, {
      algorithms: ['RS256'],
      audience: clientId,
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      requiredClaims: ['sub', 'exp'],
    });
    if (payload.aud !== clientId) throw new Error('Unexpected Google ID token audience');
    return identitySchema.parse(payload);
  };
}

export type GoogleVerifier = ReturnType<typeof createGoogleVerifier>;
