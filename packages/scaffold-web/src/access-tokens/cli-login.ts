// What a person runs to sign the scaffold CLI in to this server with a CLI token they just made
// (PLAT-26, docs/suite/instance.md §4). Built in the browser from the page's origin. `--token` makes
// `scaffold login` ask for the token to paste, rather than open the browser to approve a new one
// (PLAT-22, D97 (7)); the token isn't in the command, so the secret stays out of the shell's history.

/** `scaffold login --token` for the server the web app was loaded from. */
export const scaffoldLogin = (origin: string) => `scaffold login ${origin.replace(/\/+$/, "")} --token`;
