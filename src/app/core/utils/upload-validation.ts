/**
 * Validaciones de archivos alineadas con el backend.
 * Mantener sincronizado con:
 *  - MAX_UPLOAD_MB (attention_pqrs_back/.env / app/core/config.py)
 *  - IMAGE_EXTENSIONS (attention_pqrs_back/app/services/storage_service.py)
 *  - client_max_body_size (attention_pqrs_front/nginx.conf)
 */
export const MAX_UPLOAD_MB = 10;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

/** Tamaño máximo de una petición completa (todas las fotos juntas). */
export const MAX_REQUEST_MB = 100;
export const MAX_REQUEST_BYTES = MAX_REQUEST_MB * 1024 * 1024;

export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
/** Valor para el atributo `accept` de los inputs de fotos. */
export const IMAGE_ACCEPT = IMAGE_EXTENSIONS.join(',');

function extension(nombre: string): string {
  const i = nombre.lastIndexOf('.');
  return i >= 0 ? nombre.slice(i).toLowerCase() : '';
}

/** Devuelve un mensaje de error si la foto no es válida, o null si está bien. */
export function validarFotoEvidencia(file: File): string | null {
  if (!IMAGE_EXTENSIONS.includes(extension(file.name))) {
    return `"${file.name}" no es una imagen permitida. Usa JPG, JPEG, PNG, GIF o WEBP.`;
  }
  if (file.size === 0) {
    return `"${file.name}" está vacío.`;
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    const mb = (file.size / 1024 / 1024).toFixed(1);
    return `"${file.name}" pesa ${mb} MB y supera el máximo de ${MAX_UPLOAD_MB} MB.`;
  }
  return null;
}
