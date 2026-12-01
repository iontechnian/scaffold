#!/bin/sh
# Docker image defaults, under the SCAFFOLD_ names (docs/suite/decisions.md D18). A default is only
# filled in when neither SCAFFOLD_<NAME> nor the old TASKER_<NAME> is set, so a container started
# with an old name still gets that value (and the server prints its deprecation line).
# Used as the image's entrypoint and by the scaffold-admin wrapper, then runs its arguments.
set -eu
for pair in HOST=0.0.0.0 PORT=4317 AUTH=token DATABASE_URL=sqlite:/data/tasker.db; do
  name=${pair%%=*}
  value=${pair#*=}
  if eval "[ -z \"\${SCAFFOLD_$name+x}\" ] && [ -z \"\${TASKER_$name+x}\" ]"; then
    export "SCAFFOLD_$name=$value"
  fi
done
exec "$@"
