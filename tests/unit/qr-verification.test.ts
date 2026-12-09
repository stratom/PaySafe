import { describe, expect, it } from 'vitest';
import { newVerifyCode, normalizeReference, normalizeVerifyCode, qrFingerprint, verificationColumns } from '../../src/features/payments/server/qr-verification.mjs';

describe('Guardián · huella y código de QR', () => {
  it('genera códigos de 6 caracteres en Base32 de Crockford sin I, L, O ni U', () => {
    const codes = new Set(Array.from({ length: 2000 }, () => newVerifyCode()));
    for (const code of codes) expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(codes.size).toBeGreaterThan(1990);
  });
  it('normaliza lo que escribe una persona y rechaza formatos inválidos', () => {
    expect(normalizeVerifyCode('4f7k-q2')).toBe('4F7KQ2');
    expect(normalizeVerifyCode(' o1lI 2z ')).toBe('01112Z');
    for (const value of ['', '12345', '1234567', 'ABCDEU', null, undefined]) expect(normalizeVerifyCode(value)).toBeNull();
    expect(normalizeReference(' cb-10063 ')).toBe('CB-10063');
    expect(normalizeReference('10063')).toBeNull();
  });
  it('la huella depende del contenido exacto, sin espacios externos', () => {
    expect(qrFingerprint('CODI-QR-1')).toBe(qrFingerprint('  CODI-QR-1\n'));
    expect(qrFingerprint('CODI-QR-1')).not.toBe(qrFingerprint('CODI-QR-2'));
    expect(qrFingerprint('x')).toMatch(/^[0-9a-f]{64}$/);
  });
  it('solo los QR con contenido reciben huella y código', () => {
    expect(verificationColumns('qr', 'CODI')).toMatchObject({ qrHash: qrFingerprint('CODI') });
    expect(verificationColumns('link', 'CODI')).toEqual({ qrHash: null, verifyCode: null });
    expect(verificationColumns('qr', null)).toEqual({ qrHash: null, verifyCode: null });
  });
});
