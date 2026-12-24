import { spawn } from "node:child_process";

/**
 * Opens `url` in the person's browser: `open` on macOS, `rundll32 url.dll,FileProtocolHandler` on
 * Windows (no `cmd /c start`, whose parser would split the URL at `&`), else `xdg-open`. Whether the
 * opener started; the CLI prints the URL either way, for a machine without a browser (ssh).
 */
export function openBrowser(url: string): Promise<boolean> {
  const [cmd, args] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : ["xdg-open", [url]];
  return new Promise((resolve) => {
    try {
      const child = spawn(cmd, args as string[], { detached: true, stdio: "ignore" });
      child.once("error", () => resolve(false));
      child.once("spawn", () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}
