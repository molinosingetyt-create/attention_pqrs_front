/**
 * Optimiza fotos en el navegador antes de subirlas.
 *
 * - Reduce la foto a FOTO_MAX_LADO_PX en su lado más largo (2560 px conserva nítidos
 *   textos pequeños como el número de lote, incluso al hacer zoom).
 * - La guarda como JPEG de alta calidad. No se usa WEBP: aunque pesa algo menos, los
 *   correos de notificación muestran las fotos dentro del mensaje y Outlook de
 *   escritorio no muestra WEBP; además todos los navegadores generan JPEG.
 * - Respeta la orientación de la cámara (EXIF) y no toca GIF (pueden ser animados).
 * - Si el resultado no es más liviano que el original, se conserva el original.
 *
 * Una foto típica de celular (3–6 MB) queda en ~0.5–1 MB.
 */
export const FOTO_MAX_LADO_PX = 2560;
export const FOTO_CALIDAD = 0.85;
/** Por debajo de este peso y tamaño, la foto ya es liviana y no se recomprime. */
const FOTO_YA_LIVIANA_BYTES = 400 * 1024;

export async function optimizarFoto(file: File): Promise<File> {
  if (file.type.toLowerCase() === 'image/gif' || /\.gif$/i.test(file.name)) return file;

  let imagen: { fuente: CanvasImageSource; ancho: number; alto: number; liberar: () => void };
  try {
    imagen = await decodificar(file);
  } catch {
    return file; // formato que el navegador no sabe leer: lo valida el backend
  }

  try {
    const escala = Math.min(1, FOTO_MAX_LADO_PX / Math.max(imagen.ancho, imagen.alto));
    if (escala === 1 && file.size <= FOTO_YA_LIVIANA_BYTES) return file;

    const ancho = Math.max(1, Math.round(imagen.ancho * escala));
    const alto = Math.max(1, Math.round(imagen.alto * escala));
    const canvas = document.createElement('canvas');
    canvas.width = ancho;
    canvas.height = alto;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#ffffff'; // fondo blanco para PNG con transparencia
    ctx.fillRect(0, 0, ancho, alto);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(imagen.fuente, 0, 0, ancho, alto);

    const blob = await aBlob(canvas, 'image/jpeg');
    canvas.width = canvas.height = 0; // libera memoria en celulares
    if (!blob || blob.size >= file.size) return file;

    const base = file.name.replace(/\.[^.]+$/, '') || 'foto';
    return new File([blob], `${base}.jpg`, { type: blob.type, lastModified: Date.now() });
  } finally {
    imagen.liberar();
  }
}

async function decodificar(
  file: File
): Promise<{ fuente: CanvasImageSource; ancho: number; alto: number; liberar: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { fuente: bmp, ancho: bmp.width, alto: bmp.height, liberar: () => bmp.close() };
    } catch {
      // continúa con <img>
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return {
      fuente: img,
      ancho: img.naturalWidth,
      alto: img.naturalHeight,
      liberar: () => URL.revokeObjectURL(url),
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

function aBlob(canvas: HTMLCanvasElement, tipo: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, tipo, FOTO_CALIDAD));
}
