// Lectura local de un QR desde una imagen: la imagen nunca sale del navegador; solo se envía el texto leído.
export type QrImageResult = { text: string } | { error: 'not-found' | 'unreadable' };
interface DetectedBarcode { rawValue: string }
interface BarcodeDetectorLike { detect(source: ImageBitmapSource): Promise<DetectedBarcode[]> }
type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

export const MAX_QR_IMAGE_BYTES = 10 * 1024 * 1024;

async function nativeDetect(bitmap: ImageBitmap): Promise<string | null> {
  const Detector = (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!Detector) return null;
  try { return (await new Detector({ formats: ['qr_code'] }).detect(bitmap)).find((item) => item.rawValue)?.rawValue ?? null; }
  catch { return null; }
}

// jsQR se carga solo al subir una imagen. Se prueba en varios tamaños: las fotos grandes
// se reducen (más rápido, menos ruido) y los QR densos de CoDi a veces se leen mejor a mayor resolución.
async function jsqrDetect(bitmap: ImageBitmap): Promise<string | null> {
  const { default: jsQR } = await import('jsqr');
  const longest = Math.max(bitmap.width, bitmap.height);
  for (const target of [1600, 1000, 2400]) {
    const scale = Math.min(1, target / longest);
    const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.fillStyle = '#fff'; context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const found = jsQR(context.getImageData(0, 0, width, height).data, width, height, { inversionAttempts: 'attemptBoth' });
    if (found?.data) return found.data;
    if (scale === 1) break;
  }
  return null;
}

export async function readQrFromImage(file: Blob): Promise<QrImageResult> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { return { error: 'unreadable' }; }
  try {
    const text = (await nativeDetect(bitmap)) ?? (await jsqrDetect(bitmap));
    return text ? { text } : { error: 'not-found' };
  } finally { bitmap.close(); }
}
