// What a person runs to sign the scaffold CLI in to this server with a new CLI token (PLAT-26,
// docs/suite/instance.md §4). Built in the browser from the page's origin; the token isn't in it:
// `scaffold login` asks for it, so the secret stays out of the shell's history.

/** `scaffold login` for the server the web app was loaded from. */
export const scaffoldLogin = (origin: string) => `scaffold login ${origin.replace(/\/+$/, "")}`;
