import { enc, req } from "./client";
import type { ApproveCliLoginInput, CliLoginDTO } from "./types";

// `scaffold login` through the browser (PLAT-22, decisions.md D97): the signed-in person approves or
// denies a CLI's request by its code. The token goes to the CLI, never to this page.
export const cliLoginApi = {
  cliLogin: (code: string) => req<CliLoginDTO>("GET", `/api/cli-login/requests/${enc(code)}`),
  approveCliLogin: (code: string, input: ApproveCliLoginInput) => req<CliLoginDTO>("POST", `/api/cli-login/requests/${enc(code)}/approve`, input),
  denyCliLogin: (code: string) => req<CliLoginDTO>("POST", `/api/cli-login/requests/${enc(code)}/deny`),
};
