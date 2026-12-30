/**
 * Hands a picture to the phone's share sheet, or saves it where there is none.
 * "again" means the phone wants a fresh tap: drawing took longer than it
 * allows between the tap and the sheet.
 */
export async function sharePicture(file: File): Promise<"done" | "again"> {
  if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if (e instanceof DOMException && e.name === "NotAllowedError") return "again";
      // Closing the sheet is not a failure.
    }
    return "done";
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "done";
}
