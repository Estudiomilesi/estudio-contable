export function getJwtSecret(): Uint8Array {
  return new TextEncoder().encode(
    process.env.JWT_SECRET || 'super-secret-key-for-development-only-12345'
  );
}
