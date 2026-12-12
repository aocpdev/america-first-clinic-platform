export function lightness(color: string) {
  if (!/^#[a-f0-9]{6}$/i.test(color)) return NaN;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const x = parseInt(color.slice(i, i + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}
export function validPalette(primary: string, surface: string) {
  const a = lightness(primary),
    b = lightness(surface);
  return b >= 0.8 && (b + 0.05) / (a + 0.05) >= 4.5;
}
