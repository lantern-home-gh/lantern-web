// save-file.ts: saves text the app made as a file, through a link to a Blob, so no request has to reach the server.

/**
 * Saves text as a file in the browser's downloads. A link to the server's export can't carry the phone app's token,
 * and in the browser demo only fetch calls reach its server, so a plain `<a download>` saved the app's page instead
 * (#1399); text the app already has needs no request at all.
 *
 * Side effects: makes and revokes an object URL, and clicks a link that isn't in the page.
 *
 * @param name - The file's name.
 * @param text - Its contents.
 * @param type - Its media type, such as `text/markdown`.
 */
export function saveText(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // After the click has been handled: revoking at once can cancel the download in some browsers.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}
