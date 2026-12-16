// A stand-in for `gh` in the scripts' end-to-end test: `pr list (--head <b> | --search "<text> in:title") ...` and
// `pr create ...`, over a JSON file named by FAKE_GH_STATE ({ prs: [...] }).
import { readFileSync, writeFileSync } from "node:fs";

const file = process.env.FAKE_GH_STATE;
const state = JSON.parse(readFileSync(file, "utf8"));
const argv = process.argv.slice(2);
const opt = (name) => argv[argv.indexOf(name) + 1];

if (argv[0] === "pr" && argv[1] === "list") {
  const search = argv.includes("--search") ? opt("--search").replace(/ in:title$/, "").replaceAll('"', "") : null;
  const match = (pr) => (search ? pr.title.includes(search) : pr.headRefName === opt("--head"));
  process.stdout.write(JSON.stringify(state.prs.filter(match)));
} else if (argv[0] === "pr" && argv[1] === "create") {
  const number = state.prs.length + 1;
  const url = `https://github.com/acme/repo/pull/${number}`;
  state.prs.push({ number, state: "OPEN", url, mergeable: "MERGEABLE", headRefName: opt("--head"), title: opt("--title"), body: readFileSync(opt("--body-file"), "utf8") });
  writeFileSync(file, JSON.stringify(state));
  process.stdout.write(`${url}\n`);
} else {
  process.stderr.write(`fake gh: unsupported ${argv.join(" ")}\n`);
  process.exit(1);
}
