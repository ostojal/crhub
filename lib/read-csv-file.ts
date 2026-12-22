// Tekst iz CSV fajla, bez obzira na to kako je sačuvan. Excel na srpskom
// Windows-u CSV najčešće snima kao Windows-1250, pa bi se č, ć, š, ž i đ
// učitani kao UTF-8 pretvorili u "�". Radi samo u pretraživaču.
export async function readCsvFile(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1250").decode(bytes);
  }
}
