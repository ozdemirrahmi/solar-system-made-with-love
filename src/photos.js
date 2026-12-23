// Photos are made small in the browser before they are sent: at most this
// long an edge, with the first quality that fits MAX_LETTERS. Drawing them
// again also leaves out everything else in the file, such as where they were
// taken.
const STEPS = [[1600, 0.82], [1600, 0.7], [1280, 0.68], [1024, 0.6], [800, 0.5]];
// Base64 letters, about 450 KB; the API takes up to 900,000 (server/api.js).
const MAX_LETTERS = 600_000;
const THUMB = { edge: 240, quality: 0.72 };

// { data, thumb }, both base64 JPEGs. Throws when the file is no image.
export async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    let data;
    for (const [edge, quality] of STEPS) {
      const scale = Math.min(1, edge / Math.max(width, height));
      data = await encode(image, [0, 0, width, height], width * scale, height * scale, quality);
      if (data.length <= MAX_LETTERS) break;
    }
    // The square in the middle.
    const side = Math.min(width, height);
    const thumb = await encode(
      image, [(width - side) / 2, (height - side) / 2, side, side], THUMB.edge, THUMB.edge, THUMB.quality
    );
    return { data, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function encode(image, part, width, height, quality) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d');
  // JPEG has no transparency; without this it would turn black.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, ...part, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(',') + 1);
}
