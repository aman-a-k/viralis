/** Development uploads: straight to this app's own disk storage (see localMedia.ts), with progress. */
export function uploadLocally(target: string, file: File, onProgress: (percent: number) => void): Promise<{ pathname: string }> {
  const pathname = target.replace(/([^/]+)$/, `${Date.now().toString(36)}-$1`);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/dev/media/${pathname}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status === 200 ? resolve({ pathname }) : reject(new Error('The upload failed. Try again.')));
    xhr.onerror = () => reject(new Error('Network error during the upload. Try again.'));
    xhr.send(file);
  });
}
