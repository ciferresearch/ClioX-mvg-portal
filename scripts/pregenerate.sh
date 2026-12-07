#!/usr/bin/env bash

# Write out repo metadata
node ./scripts/write-repo-metadata > content/repo-metadata.json

# Apollo typings are checked in. Refresh them with npm run codegen:apollo
# when changing the legacy queries and the schema endpoint is available.

# Fetch EVM networks metadata
node ./scripts/write-networks-metadata > content/networks-metadata.json
