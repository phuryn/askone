import QRCode from "qrcode";

export type JoinCodePicture = {
  /** One path, with a square for every dark module. */
  path: string;
  size: number;
  quiet: number;
  url: string;
};

/** Draw the in-page symbol from text alone, without generating a download. */
export function joinCodePicture(url: string): JoinCodePicture {
  const { modules: { size, data } } = QRCode.create(url, { errorCorrectionLevel: "M" });
  let path = "";
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (data[y * size + x]) path += `M${x} ${y}h1v1h-1z`;
    }
  }
  return { path, size, quiet: 4, url };
}
