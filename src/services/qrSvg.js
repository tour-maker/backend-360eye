// Tiny QR codes as crisp SVG. The short link is upper-cased (hosts and digits are not
// case-sensitive) so it fits QR "alphanumeric" mode: https://360eye.in/12 becomes a
// 21 x 21 module Version-1 code, the smallest standard QR there is.
let QR = null;
try {
  const m = await import("qrcode");
  QR = m.default || m;
} catch (_e) {
  QR = null;
}

export const qrAvailable = () => Boolean(QR);

export function buildQrSvg(text, { mm = 0, ec = "L", margin = 2 } = {}) {
  if (!QR) throw new Error("qrcode package is not installed");
  const data = /^[A-Za-z0-9 $%*+\-./:]+$/.test(text) ? text.toUpperCase() : text;
  const level = ["L", "M", "Q", "H"].includes(ec) ? ec : "L";
  const qr = QR.create(data, { errorCorrectionLevel: level });
  const n = qr.modules.size;
  const bits = qr.modules.data;
  const m = Math.max(0, Math.min(8, Number(margin) || 0));
  const total = n + m * 2;
  let d = "";
  for (let y = 0; y < n; y++) {
    let x = 0;
    while (x < n) {
      if (bits[y * n + x]) {
        let w = 1;
        while (x + w < n && bits[y * n + x + w]) w++;
        d += `M${x + m} ${y + m}h${w}v1h-${w}z`;
        x += w;
      } else x++;
    }
  }
  const size = Number(mm) > 0 ? ` width="${Number(mm)}mm" height="${Number(mm)}mm"` : "";
  return {
    version: qr.version,
    modules: n,
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}"${size} shape-rendering="crispEdges">` +
      `<rect width="${total}" height="${total}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`,
  };
}
